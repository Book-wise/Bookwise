import {
  signalStore,
  withState,
  withComputed,
  withMethods,
  patchState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { inject, computed } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { EMPTY, catchError, mergeMap, of, pipe, tap } from 'rxjs';
import { SubscriptionApiService } from '@services/api/subscription-api.service';
import { LastPayment, PlanCatalogGroup, Subscription, UsageData, UsageHistoryData } from '@models';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type EntityName = 'plans' | 'subscription' | 'usage' | 'usageHistory';

interface SubscriptionState {
  /** Catálogo público de planes (GET /v1/plans), estático por sesión. */
  plans: PlanCatalogGroup[];
  /** Suscripción de la cuenta activa (GET /v1/subscription). */
  subscription: Subscription | null;
  /** Último intento de cobro (`last_payment` de GET /subscription), hermano de `data`. */
  lastPayment: LastPayment | null;
  /** Uso vs límite de la cuenta activa (GET /v1/subscription/usage). */
  usage: UsageData | null;
  /** Serie mensual de confirmaciones cobradas (GET /v1/subscription/usage/history).
   *  `null` mientras no se haya cargado; `{ series: [] }` si el API respondió sin puntos. */
  usageHistory: UsageHistoryData | null;
  // Meta-state por entidad
  loading: Record<EntityName, boolean>;
  loaded: Record<EntityName, boolean>;
  /** Último error de red por entidad (para que el componente decida el toast). */
  error: Record<EntityName, HttpErrorResponse | null>;
}

const initialLoading: Record<EntityName, boolean> = {
  plans: false,
  subscription: false,
  usage: false,
  usageHistory: false,
};
const initialLoaded: Record<EntityName, boolean> = {
  plans: false,
  subscription: false,
  usage: false,
  usageHistory: false,
};
const initialError: Record<EntityName, HttpErrorResponse | null> = {
  plans: null,
  subscription: null,
  usage: null,
  usageHistory: null,
};

const initialState: SubscriptionState = {
  plans: [],
  subscription: null,
  lastPayment: null,
  usage: null,
  usageHistory: null,
  loading: initialLoading,
  loaded: initialLoaded,
  error: initialError,
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/**
 * Caché de la cuenta para planes/suscripción/uso.
 *
 * El catálogo `plans` es público y estable → se cachea para toda la sesión
 * (`loaded` no-op). `subscription` y `usage` son de la CUENTA activa; se
 * cachean y solo se re-consultan al invalidarlos explícitamente (p. ej. tras
 * un cambio de plan o reactivación). Así `billing`, `/admin/planes` y la
 * pantalla de negocios comparten UN solo round-trip por entidad en vez de
 * repetir llamadas en cada navegación.
 */
export const SubscriptionStore = signalStore(
  { providedIn: 'root' },

  withState(initialState),

  withComputed((store) => ({
    anyLoading: computed(() => Object.values(store.loading()).some(Boolean)),

    /**
     * Capacidades efectivas (`features` de GET /v1/subscription).
     *
     * `null` mientras la suscripción no cargó: quien consume decide qué hacer
     * con la ausencia, en vez de asumir que la capacidad está apagada.
     */
    features: computed<Record<string, boolean> | null>(
      () => store.subscription()?.features ?? null,
    ),
  })),

  withMethods((store, subscriptionApi = inject(SubscriptionApiService)) => {
    /** GET /v1/plans — lazy, cacheado de por vida (catálogo público). */
    const loadPlans = rxMethod<void>(
      pipe(
        // `mergeMap` (no `switchMap`), igual que en `usageHistory`: el layout y la
        // pantalla piden la misma entidad al navegar, y con `switchMap` el segundo
        // disparo cancelaba el HTTP en vuelo mientras el nuevo inner caía en el
        // guard `loading` devolviendo EMPTY. Resultado: `loading` quedaba `true`
        // para toda la sesión y la vista mostraba su esqueleto para siempre.
        mergeMap(() => {
          if (store.loaded().plans || store.loading().plans) return EMPTY;
          patchState(store, {
            loading: { ...store.loading(), plans: true },
            error: { ...store.error(), plans: null },
          });
          return subscriptionApi.getPlans().pipe(
            tap({
              next: (res) =>
                patchState(store, {
                  plans: res.data ?? [],
                  loading: { ...store.loading(), plans: false },
                  loaded: { ...store.loaded(), plans: true },
                }),
              error: (err: HttpErrorResponse) =>
                patchState(store, {
                  loading: { ...store.loading(), plans: false },
                  error: { ...store.error(), plans: err },
                }),
            }),
            catchError(() => of(undefined)),
          );
        }),
      ),
    );

    /** GET /v1/subscription — lazy, cacheado hasta invalidación. */
    const loadSubscription = rxMethod<void>(
      pipe(
        // `mergeMap` (no `switchMap`), igual que en `usageHistory`: el layout y la
        // pantalla piden la misma entidad al navegar, y con `switchMap` el segundo
        // disparo cancelaba el HTTP en vuelo mientras el nuevo inner caía en el
        // guard `loading` devolviendo EMPTY. Resultado: `loading` quedaba `true`
        // para toda la sesión y la vista mostraba su esqueleto para siempre.
        mergeMap(() => {
          if (store.loaded().subscription || store.loading().subscription) return EMPTY;
          patchState(store, {
            loading: { ...store.loading(), subscription: true },
            error: { ...store.error(), subscription: null },
          });
          return subscriptionApi.getSubscription().pipe(
            tap({
              next: (res) =>
                patchState(store, {
                  subscription: res.data ?? null,
                  lastPayment: res.last_payment ?? null,
                  loading: { ...store.loading(), subscription: false },
                  loaded: { ...store.loaded(), subscription: true },
                }),
              error: (err: HttpErrorResponse) =>
                patchState(store, {
                  subscription: null,
                  lastPayment: null,
                  loading: { ...store.loading(), subscription: false },
                  loaded: { ...store.loaded(), subscription: true },
                  error: { ...store.error(), subscription: err },
                }),
            }),
            catchError(() => of(undefined)),
          );
        }),
      ),
    );

    /** GET /v1/subscription/usage — lazy, cacheado hasta invalidación. */
    const loadUsage = rxMethod<void>(
      pipe(
        // `mergeMap` (no `switchMap`), igual que en `usageHistory`: el layout y la
        // pantalla piden la misma entidad al navegar, y con `switchMap` el segundo
        // disparo cancelaba el HTTP en vuelo mientras el nuevo inner caía en el
        // guard `loading` devolviendo EMPTY. Resultado: `loading` quedaba `true`
        // para toda la sesión y la vista mostraba su esqueleto para siempre.
        mergeMap(() => {
          if (store.loaded().usage || store.loading().usage) return EMPTY;
          patchState(store, {
            loading: { ...store.loading(), usage: true },
            error: { ...store.error(), usage: null },
          });
          return subscriptionApi.getUsage().pipe(
            tap({
              next: (res) =>
                patchState(store, {
                  usage: res.data ?? null,
                  loading: { ...store.loading(), usage: false },
                  loaded: { ...store.loaded(), usage: true },
                }),
              error: (err: HttpErrorResponse) =>
                patchState(store, {
                  usage: null,
                  loading: { ...store.loading(), usage: false },
                  loaded: { ...store.loaded(), usage: true },
                  error: { ...store.error(), usage: err },
                }),
            }),
            catchError(() => of(undefined)),
          );
        }),
      ),
    );

    /** GET /v1/subscription/usage/history — lazy, cacheado hasta invalidación.
     *
     *  El backend devuelve SIEMPRE `months` puntos ascendentes y rellena con `0`
     *  los meses sin envíos cobrados: el front no sintetiza ni completa nada. Si el
     *  endpoint no está disponible (404/503) la serie queda `null` y
     *  `error().usageHistory` guarda la causa para que la vista degrade a su
     *  estado vacío explícito en vez de inventar datos.
     *
     *  `mergeMap` (no `switchMap`) es deliberado: el router recrea billing y su
     *  `ngOnInit` vuelve a pedir la serie mientras la primera petición sigue en
     *  vuelo. Con `switchMap` ese segundo disparo cancelaba el HTTP, y el nuevo
     *  inner caía en el guard `loading` devolviendo EMPTY → `loading` quedaba
     *  `true` para toda la sesión. Con `mergeMap` el guard es un no-op y la
     *  petición en vuelo termina normalmente.
     *
     *  El camino de error NO marca `loaded`: un fallo no es una carga exitosa,
     *  así que un montaje posterior reintenta (el 404 de hoy no envenena la
     *  caché cuando el endpoint se despliegue).
     */
    const loadUsageHistoryRequest = rxMethod<number>(
      pipe(
        mergeMap((months) => {
          if (store.loaded().usageHistory || store.loading().usageHistory) return EMPTY;
          patchState(store, {
            loading: { ...store.loading(), usageHistory: true },
            error: { ...store.error(), usageHistory: null },
          });
          return subscriptionApi.getUsageHistory(months).pipe(
            tap({
              next: (res) =>
                patchState(store, {
                  usageHistory: res.data ?? null,
                  loading: { ...store.loading(), usageHistory: false },
                  loaded: { ...store.loaded(), usageHistory: true },
                }),
              error: (err: HttpErrorResponse) =>
                patchState(store, {
                  usageHistory: null,
                  loading: { ...store.loading(), usageHistory: false },
                  error: { ...store.error(), usageHistory: err },
                }),
            }),
            catchError(() => of(undefined)),
          );
        }),
      ),
    );

    return {
      loadPlans,
      loadSubscription,
      loadUsage,

      /** GET /v1/subscription/usage/history — cacheado hasta invalidación.
       *  `months` solo aplica a la primera carga (1..12, default 6). */
      loadUsageHistory(months = 6): void {
        loadUsageHistoryRequest(months);
      },

      /**
       * PUT /subscription/addons — upsert de la cantidad de packs de un canal.
       * Parchea la suscripción con la respuesta canónica del servidor (trae
       * addons, addons_total_clp, total_price_clp y addon_catalog actualizados)
       * y re-throw del error para que el componente decida el toast.
       */
      setAddon(type: 'email' | 'whatsapp', quantity: number) {
        return subscriptionApi.updateAddons(type, quantity).pipe(
          tap((res) =>
            patchState(store, {
              subscription: res.data,
              loaded: { ...store.loaded(), subscription: true },
              error: { ...store.error(), subscription: null },
            }),
          ),
        );
      },

      /**
       * POST /subscription/checkout — cobro de la primera mensualidad (S15).
       *
       * No parchea el cuerpo de la respuesta: relee `GET /subscription`, que es
       * la verdad canónica (`status` + `last_payment`). Así el banner de reintento
       * desaparece por sí solo al pasar a `active` y, si el cobro se rechaza,
       * `last_payment.status === 'failed'` trae el motivo real.
       * Re-throw del error (402/404/403/503) para que el componente elija el copy.
       */
      checkout() {
        const reload = () => {
          patchState(store, { loaded: { ...store.loaded(), subscription: false } });
          loadSubscription();
        };
        return subscriptionApi.checkout().pipe(tap({ next: reload, error: reload }));
      },

      /** Fuerza la re-consulta de la suscripción (p. ej. tras cambiar de plan). */
      invalidateSubscription(): void {
        patchState(store, { loaded: { ...store.loaded(), subscription: false } });
        loadSubscription();
      },

      /** Fuerza la re-consulta del uso (p. ej. tras consumir cupo). */
      invalidateUsage(): void {
        patchState(store, { loaded: { ...store.loaded(), usage: false } });
        loadUsage();
      },

      /** Re-consulta suscripción + uso + serie histórica (p. ej. tras cambiar de cuenta activa). */
      invalidateAccountData(): void {
        patchState(store, {
          loaded: { ...store.loaded(), subscription: false, usage: false, usageHistory: false },
        });
        loadSubscription();
        loadUsage();
        loadUsageHistoryRequest(6);
      },
    };
  }),
);
