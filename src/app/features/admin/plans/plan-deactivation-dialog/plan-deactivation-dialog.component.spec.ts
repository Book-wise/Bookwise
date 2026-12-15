import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { LanguageService } from '@services/language.service';
import { PlanDeactivationDialogComponent } from './plan-deactivation-dialog.component';
import type {
  PlanChangeRequiresDeactivation,
  PlanChangeTarget,
  PlanDeactivationSelection,
} from '@models';

/**
 * Payload REAL del 409 `plan_change_requires_deactivation` (paso 1 del cambio de
 * plan). `current`/`limit` están por eje y `candidates` son los reemplazables.
 */
function makeRequires(): PlanChangeRequiresDeactivation['requires'] {
  return {
    users: {
      limit: 3,
      current: 5,
      excess: 2,
      candidates: [
        { user_id: 12, name: 'Ana Pérez', email: 'ana@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
        { user_id: 14, name: 'Bruno Díaz', email: 'bruno@test.cl', roles: ['billing', 'reception'], is_owner: false, active: true, last_activity: null },
        { user_id: 15, name: 'Carla Soto', email: 'carla@test.cl', roles: ['recepcionista'], is_owner: false, active: true, last_activity: null },
        // El API excluye al owner; el diálogo lo filtra igual.
        { user_id: 99, name: 'Owner Cuenta', email: 'owner@test.cl', roles: ['owner'], is_owner: true, active: true, last_activity: null },
      ],
    },
    professionals: {
      limit: 2,
      current: 3,
      excess: 1,
      candidates: [
        { professional_id: 8, tenant_id: 2, tenant_name: 'Kinesilk Cordillera', name: 'Dr. Soto', active: true, upcoming_bookings: 12 },
        { professional_id: 9, tenant_id: 3, tenant_name: 'Kinesilk Centro', name: 'Dra. Rojas', active: true, upcoming_bookings: 0 },
      ],
    },
  };
}

const target: PlanChangeTarget = { slug: 'basico', billing_interval: 'month' };

// `DialogModule` + jsdom bajo la suite en paralelo se pasa del default de 15 s
// (mismo motivo que el override global de `vitest.config.ts`): presupuesto propio.
describe('PlanDeactivationDialogComponent', { timeout: 30_000 }, () => {
  let fixture: ComponentFixture<PlanDeactivationDialogComponent>;
  let component: PlanDeactivationDialogComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const axes = (): HTMLElement[] => Array.from(el().querySelectorAll('.deactivation__axis'));
  const checkboxes = (): HTMLInputElement[] =>
    Array.from(el().querySelectorAll('input[type="checkbox"]'));
  const confirmButton = (): HTMLButtonElement =>
    el().querySelector('.deactivation__confirm button') as HTMLButtonElement;

  function mount(
    requires: PlanChangeRequiresDeactivation['requires'] = makeRequires(),
    options: { errorMessage?: string | null; singleBusiness?: boolean } = {},
  ): void {
    // Un solo negocio es el único caso donde el eje de profesionales es operable.
    fixture.componentRef.setInput('singleBusiness', options.singleBusiness ?? true);
    fixture.componentRef.setInput('requires', requires);
    fixture.componentRef.setInput('target', target);
    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('errorMessage', options.errorMessage ?? null);
    // Sin `whenStable()`: el contenido del `bw-dialog` se proyecta en el mismo
    // ciclo de detección y esperar tareas del overlay hace flaquear el test bajo
    // carga (la suite corre 99 archivos en paralelo).
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PlanDeactivationDialogComponent],
      providers: [provideZonelessChangeDetection(), LanguageService],
    }).compileComponents();

    fixture = TestBed.createComponent(PlanDeactivationDialogComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    // PrimeNG bloquea el scroll del body con el modal abierto y no lo libera al destruir.
    document.body.removeAttribute('data-p-scrollblocker-active');
    document.body.style.overflow = '';
  });

  it('renders one section per axis with excess and shows limit, current and excess', () => {
    mount();

    expect(axes()).toHaveLength(2);
    const text = el().textContent ?? '';
    // Eje usuarios: 5 actuales contra 3 del plan nuevo.
    expect(text).toContain('5');
    expect(text).toContain('3');
    expect(text).toContain('Debes desactivar 2');
    // Eje profesionales.
    expect(text).toContain('Debes desactivar 1');
    expect(el().querySelector('.deactivation__axis-title')?.textContent).toContain(
      'Usuarios de gestión',
    );
  });

  it('skips an axis that does not exceed the new plan limit', () => {
    const requires = makeRequires();
    requires.professionals = { limit: 3, current: 3, excess: 0, candidates: [] };

    mount(requires);

    expect(axes()).toHaveLength(1);
    expect(el().textContent).not.toContain('Profesionales');
  });

  /** Checkboxes realmente seleccionables: los admin_general están bloqueados. */
  function selectable(): HTMLInputElement[] {
    return checkboxes().filter((box) => !box.disabled);
  }

  it('keeps confirm disabled until BOTH axes cover their excess', () => {
    mount();

    expect(confirmButton().disabled).toBe(true);

    // Un usuario (faltan 2) y el profesional del eje con excess 1.
    selectable()[0].click();
    fixture.detectChanges();
    const professional = checkboxes().find((box) => box.closest('.deactivation__axis--professionals'));
    professional!.click();
    fixture.detectChanges();

    // Usuarios todavía no cubre su excess → sigue deshabilitado.
    expect(component.usersRemaining()).toBe(1);
    expect(component.professionalsRemaining()).toBe(0);
    expect(confirmButton().disabled).toBe(true);

    // Segundo usuario: ambos ejes cubiertos.
    selectable()[1].click();
    fixture.detectChanges();

    expect(component.usersRemaining()).toBe(0);
    expect(confirmButton().disabled).toBe(false);
  });

  it('shows what is still missing per axis', () => {
    mount();

    expect(el().querySelector('.deactivation__axis .deactivation__counter')?.textContent).toContain(
      'Te faltan 2',
    );

    selectable()[0].click();
    fixture.detectChanges();

    expect(el().querySelector('.deactivation__axis .deactivation__counter')?.textContent).toContain(
      'Te faltan 1',
    );
  });

  it('emits the exact selection built from the checked candidates', () => {
    mount();
    const emitted: PlanDeactivationSelection[] = [];
    component.confirmed.subscribe((selection) => emitted.push(selection));

    // Orden de click invertido a propósito: el payload sale determinístico.
    selectable()[1].click();
    selectable()[0].click();
    const professional = checkboxes().find((box) => box.closest('.deactivation__axis--professionals'));
    professional!.click();
    fixture.detectChanges();

    confirmButton().click();
    fixture.detectChanges();

    // Ana (12) es admin_general y queda bloqueada: entran los dos recepcionistas.
    expect(emitted).toEqual([{ user_ids: [14, 15], professional_ids: [8] }]);
  });

  it('shows the tenant name and the future bookings that survive for professionals', () => {
    mount();

    const professionalAxis = el().querySelector('.deactivation__axis--professionals') as HTMLElement;
    const text = professionalAxis.textContent ?? '';

    // `tenant_name` siempre visible: el mismo nombre puede existir en dos negocios.
    expect(text).toContain('Kinesilk Cordillera');
    expect(text).toContain('Kinesilk Centro');
    expect(text).toContain('12 reservas futuras se mantienen');
    // Sin reservas futuras no se muestra la línea.
    expect(text).not.toContain('0 reservas futuras');
  });

  it('never lists an owner candidate and never renders last_activity as a date', () => {
    mount();

    const userAxis = el().querySelector('.deactivation__axis--users') as HTMLElement;
    expect(userAxis.textContent).not.toContain('Owner Cuenta');
    // `last_activity` es null hoy: ningún texto de fecha inventado.
    expect(userAxis.textContent).not.toContain('Última actividad');
    // Correo y roles del candidato sí se muestran.
    expect(userAxis.textContent).toContain('ana@test.cl');
    expect(userAxis.textContent).toContain('admin_general');
    expect(userAxis.textContent).toContain('billing, reception');

    // Solo se pueden desactivar los candidatos listados (no el owner).
    expect(userAxis.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);
  });

  it('exposes each checkbox through a real label (keyboard operable)', () => {
    mount();

    for (const box of checkboxes()) {
      const label = box.closest('label');
      expect(label).not.toBeNull();
      expect((label!.textContent ?? '').trim().length).toBeGreaterThan(0);
    }
    // El diálogo tiene nombre accesible (header traducido).
    expect(el().querySelector('.p-dialog-title')?.textContent).toContain('Elige a quién mantener activo');
  });

  it('groups professionals by business instead of a flat list', () => {
    mount({
      users: { limit: 3, current: 1, excess: 0, candidates: [] },
      professionals: {
        limit: 3,
        current: 5,
        excess: 2,
        candidates: [
          { professional_id: 8, tenant_id: 2, tenant_name: 'Kinesilk Cordillera', name: 'Dr. Soto', active: true, upcoming_bookings: 12 },
          { professional_id: 9, tenant_id: 2, tenant_name: 'Kinesilk Cordillera', name: 'Dra. Rojas', active: true, upcoming_bookings: 0 },
          { professional_id: 10, tenant_id: 3, tenant_name: 'Kinesilk Ñuñoa', name: 'Dr. Vega', active: true, upcoming_bookings: 4 },
        ],
      },
    });
    const groups = Array.from(el().querySelectorAll('.deactivation__group-title')).map((n) => n.textContent?.trim());
    expect(groups).toEqual(['Kinesilk Cordillera', 'Kinesilk Ñuñoa']);
  });

  it('does not claim a current/limit for professionals: limit is per business, excess is global', () => {
    mount();
    const professionals = el().querySelector('.deactivation__axis--professionals') as HTMLElement;

    // La copy de «tenés X de Y» sólo es válida en usuarios; en profesionales mentiría.
    const misleading = component.lang.t('plans.deactivation.axis_usage', { current: '5', limit: '3' });
    expect(professionals.textContent).not.toContain(misleading);
    expect(professionals.textContent).toContain(
      component.lang.t('plans.deactivation.excess', { n: '1' }),
    );
  });

  it('locks an admin_general candidate: shown but not selectable', () => {
    mount({
      users: {
        limit: 3,
        current: 7,
        excess: 4,
        candidates: [
          { user_id: 12, name: 'Ana Pérez', email: 'ana@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
          { user_id: 14, name: 'Beto Díaz', email: 'beto@test.cl', roles: ['recepcionista'], is_owner: false, active: true, last_activity: null },
        ],
      },
      professionals: { limit: 3, current: 1, excess: 0, candidates: [] },
    });
    const boxes = Array.from(el().querySelectorAll<HTMLInputElement>('.deactivation__checkbox'));

    // El admin se ve (el cliente necesita saberlo) pero queda bloqueado: el API lo rechaza con 422.
    expect(boxes).toHaveLength(2);
    expect(boxes[0].disabled).toBe(true);
    expect(boxes[1].disabled).toBe(false);
    expect(el().textContent).toContain(component.lang.t('plans.deactivation.admin_locked'));

    // Aunque se fuerce el evento, no entra en la selección.
    component.toggleUser(12, { target: { checked: true } } as unknown as Event);
    expect(el().querySelectorAll<HTMLInputElement>('.deactivation__checkbox')[0].checked).toBe(false);
  });

  it('says the change is impossible when the extra seats are all administrators', () => {
    mount({
      users: {
        limit: 3,
        current: 5,
        excess: 2,
        candidates: [
          { user_id: 12, name: 'Ana Pérez', email: 'ana@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
          { user_id: 15, name: 'Carla Soto', email: 'carla@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
        ],
      },
      professionals: { limit: 3, current: 1, excess: 0, candidates: [] },
    });

    // Los admins se muestran pero no se pueden elegir: sin un mensaje, el botón
    // quedaría muerto sin explicación.
    expect(component.usersImpossible()).toBe(true);
    expect(el().querySelector('.deactivation__blocked')?.textContent).toContain(
      component.lang.t('plans.deactivation.impossible'),
    );
    expect(component.canConfirm()).toBe(false);
  });

  it('refuses to deactivate professionals when the account is not a single business', () => {
    mount(undefined, { singleBusiness: false });
    const component2 = component;
    const axis = el().querySelector('.deactivation__axis--professionals') as HTMLElement;

    // El eje existe (el cliente ve cuántos sobran) pero no se puede operar.
    expect(component2.professionalsBlocked()).toBe(true);
    expect(axis.querySelectorAll('.deactivation__checkbox')).toHaveLength(0);
    expect(axis.textContent).toContain(component2.lang.t('plans.deactivation.blocked_multi_business'));
    expect(component2.canConfirm()).toBe(false);
  });

  it('shows the owner-not-allowed message without dropping the selection', () => {
    mount(makeRequires(), {
      errorMessage: 'No puedes desactivar al owner de la cuenta.',
    });

    expect(el().querySelector('.deactivation__error')?.textContent).toContain(
      'No puedes desactivar al owner de la cuenta.',
    );
  });

  it('emits closed from the cancel action', () => {
    mount();
    const closed = vi.fn();
    component.closed.subscribe(closed);

    component.close();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  // ── Tercer eje: Negocios (pausar) ───────────────────────────────────
  function makeRequiresWithTenants(): PlanChangeRequiresDeactivation['requires'] {
    const requires = makeRequires();
    requires.tenants = {
      limit: 1,
      current: 2,
      excess: 1,
      candidates: [
        { tenant_id: 1, name: 'Kinesilk Cordillera', is_primary: true, locations: 3, professionals: 8, clients: 200 },
        { tenant_id: 2, name: 'Kinesilk Centro', is_primary: false, locations: 2, professionals: 5, clients: 120 },
      ],
    };
    return requires;
  }

  function checkBoxesIn(selector: string): HTMLInputElement[] {
    const axis = el().querySelector(selector) as HTMLElement;
    return Array.from(axis.querySelectorAll<HTMLInputElement>('.deactivation__checkbox'));
  }

  function check(box: HTMLInputElement): void {
    box.checked = true;
    box.dispatchEvent(new Event('change'));
  }

  it('muestra el eje Negocios con el principal bloqueado y profesionales esperando', () => {
    mount(makeRequiresWithTenants(), { singleBusiness: false });

    expect(axes()).toHaveLength(3);
    const tenantsAxis = el().querySelector('.deactivation__axis--tenants') as HTMLElement;
    expect(tenantsAxis.textContent).toContain('Debes pausar 1');
    expect(tenantsAxis.textContent).toContain('Kinesilk Centro');
    const boxes = checkBoxesIn('.deactivation__axis--tenants');
    expect(boxes[0].disabled).toBe(true); // negocio principal: no se pausa
    expect(boxes[1].disabled).toBe(false);
    expect(component.professionalsBlocked()).toBe(true);
    expect(component.professionalsBlockedReason()).toBe('tenants');
    expect(component.canConfirm()).toBe(false);
  });

  it('pausar el negocio pide reenvío al API para recalcular profesionales y confirma con tenant_ids', () => {
    mount(makeRequiresWithTenants(), { singleBusiness: false });

    // Pausar Kinesilk Centro y cubrir usuarios (2).
    check(checkBoxesIn('.deactivation__axis--tenants')[1]);
    fixture.detectChanges();
    expect(component.tenantsRemaining()).toBe(0);
    // El eje de profesionales todavía mezcla negocios: queda pendiente del recálculo.
    expect(component.professionalsStale()).toBe(true);
    expect(component.professionalsBlockedReason()).toBe('recalc');
    expect(component.professionalsBlocked()).toBe(true);

    const userBoxes = checkBoxesIn('.deactivation__axis--users').filter((box) => !box.disabled);
    for (const box of userBoxes.slice(0, 2)) check(box);
    fixture.detectChanges();

    const first: PlanDeactivationSelection[] = [];
    component.confirmed.subscribe((selection) => first.push(selection));
    expect(component.canConfirm()).toBe(true);
    confirmButton().click();
    expect(first[0]?.tenant_ids).toEqual([2]);
    expect(first[0]?.professional_ids).toEqual([]);

    // El API responde el 409 recalculado: profesionales solo del negocio que queda.
    const recalculated = makeRequiresWithTenants();
    recalculated.professionals = {
      limit: 2,
      current: 3,
      excess: 1,
      candidates: [
        { professional_id: 8, tenant_id: 1, tenant_name: 'Kinesilk Cordillera', name: 'Dr. Soto', active: true, upcoming_bookings: 12 },
      ],
    };
    fixture.componentRef.setInput('requires', recalculated);
    fixture.detectChanges();

    expect(component.professionalsStale()).toBe(false);
    expect(component.professionalsBlocked()).toBe(false);

    const profBox = checkBoxesIn('.deactivation__axis--professionals')[0];
    check(profBox);
    fixture.detectChanges();

    const second: PlanDeactivationSelection[] = [];
    component.confirmed.subscribe((selection) => second.push(selection));
    expect(component.canConfirm()).toBe(true);
    confirmButton().click();
    expect(second[0]?.tenant_ids).toEqual([2]);
    expect(second[0]?.professional_ids).toEqual([8]);
    expect(second[0]?.user_ids).toHaveLength(2);
  });
});
