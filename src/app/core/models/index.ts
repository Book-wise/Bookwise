// Modelos del sistema de agenda

// Re-export requests
export * from './requests/blocked-slots';
export * from './requests/sales';

// Re-export responses
export * from './responses/bookings';
export * from './responses/sales';
export * from './responses/reports';

// Dominio clínico (ficha médica)
export * from './clinical-record';

export interface Locality {
  id: number;
  name: string;
}

export interface Region extends Locality {
  timezone: string;
}

export interface LocationComuna extends Locality {}

export interface Location {
  id: number;
  name: string;
  address: string;
  city: string;
  region_id?: number;
  region?: Region;
  comuna_id?: number;
  comuna?: LocationComuna;
  timezone: string;
  codigo_postal?: string;
  opening_time?: string | null;
  closing_time?: string | null;
  effective_opening_time?: string;
  effective_closing_time?: string;
  working_days?: number[];
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Provider {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  active: boolean;
  location?: Location | null;
  services?: Service[];
  roles?: Role[];
  created_at?: string;
  updated_at?: string;
}

export type ServiceStatus = 'draft' | 'active' | 'inactive';

export interface Service {
  id: number;
  name: string;
  description?: string;
  duration_minutes: number;
  slot_interval_minutes?: number;
  min_duration_minutes?: number;
  max_duration_minutes?: number;
  price: string | number;
  active: boolean;
  status?: ServiceStatus;
  attribute_name?: string | null;
  image_url?: string | null;
  image_thumb_url?: string | null;
  variations?: ServiceVariation[];
  wc_product_id?: number | null;
  slot_config?: {
    interval_minutes: number;
    buffer_minutes: number;
  };
  created_at?: string;
  updated_at?: string;
}

export interface ServiceVariation {
  id?: number;
  term: string;
  total_sessions: number;
  price: string | number;
  compare_at_price?: string | number | null;
  discount_percent?: number | null;
  sku?: string | null;
  active?: boolean;
  name?: string;
}

export interface ServiceVariationInput {
  id?: number;
  term: string;
  total_sessions: number;
  price: string | number;
  compare_at_price?: string | number | null;
  sku?: string | null;
  active?: boolean;
}

export interface CreateServicePayload {
  name: string;
  description?: string;
  attribute_name?: string | null;
  duration_minutes: number;
  price: string | number;
  slot_interval_minutes?: number;
  active?: boolean;
  status?: ServiceStatus;
  variations?: ServiceVariationInput[];
}

export type UpdateServicePayload = Partial<CreateServicePayload>;

export interface ServicePack {
  id: number;
  service_id: number;
  service?: Service;
  name: string;
  total_sessions: number;
  price: string | number;
  active: boolean;
  duration_minutes?: number;
  created_at?: string;
  updated_at?: string;
}

/**
 * Per-client notification preferences — 1:1 with the backend contract.
 * Sending is handled by the backend (carlitox + cron); the frontend only reads/writes.
 *
 * `notifications_enabled` is the master switch (T3): additive on the API, falls back to
 * `Client.notifications_enabled` when absent. `email_reminder` is the 6th flag (T2): additive too,
 * defaults to `true` so existing behaviour does not change.
 */
export interface NotificationPrefs {
  email_new_booking: boolean;
  email_booking_confirmation: boolean;
  email_booking_cancellation: boolean;
  /** Email reminder 24 h and 30 min before the booking. Defaults to `true`. */
  email_reminder?: boolean;
  whatsapp_reminder: boolean;
  whatsapp_cancellation_confirmation: boolean;
  /** Master switch. When `false` nothing is sent except account security notices. */
  notifications_enabled?: boolean;
}

export interface Client {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  rut?: string | null;
  gender?: string | null;
  /** Fecha de nacimiento `YYYY-MM-DD` (contrato §2, columna `date` nullable). */
  birth_date?: string | null;
  wc_customer_id?: number | null;
  active: boolean;
  custom_attributes?: Record<string, unknown>;
  notifications_enabled?: boolean;
  notification_prefs?: NotificationPrefs;
  created_at?: string;
  updated_at?: string;
}

export interface ClientPack {
  id: number;
  client_id: number;
  client?: Client;
  service_pack_id: number;
  service_pack?: ServicePack;
  wc_order_id?: number;
  total_sessions: number;
  used_sessions: number;
  remaining_sessions: number;
  status: 'active' | 'used' | 'expired' | 'completed' | 'abandoned';
  /**
   * Sesiones del pack (`sessions[]`, bloque 2 del contrato confirmado), ordenadas
   * por `session_number`. Aditivo: el contrato anterior no las trae.
   */
  sessions?: ClientPackSession[];
  created_at?: string;
  updated_at?: string;
}

/** Una sesión del pack del cliente, tal como llega en `GET /clients/{id}/packs`. */
export interface ClientPackSession {
  id: number;
  session_number: number;
  status: 'pending' | 'scheduled' | 'attended';
  booking_id: number | null;
  attended_at: string | null;
  /**
   * Reserva de la sesión cuando ya está agendada. La API **no** expone
   * `scheduled_at`: la fecha se lee de `booking.start_time` (confirmado por el
   * backend el 2026-11-29; ver `odd/tasks/pack-sessions-agenda.md`, L4).
   */
  booking?: { start_time: string; end_time?: string } | null;
}

export interface BookingStatus {
  id: number;
  name: string;
  color?: string;          // returned by API; fallback to STATUS_COLOR_MAP
  is_cancellation: boolean;
}

export interface PackSession {
  session_number: number;
  total_sessions: number;
  client_pack_id: number;
  service_pack_id: number;
  status: string;
}

export * from './requests/blocked-slots';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface Payment {
  id?: number;
  booking_id?: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: PaymentStatus;
  created_at?: string;
  updated_at?: string;
}

export interface Booking {
  id: number;
  // IDs (used when sending to API)
  client_id?: number;
  service_id?: number;
  provider_id?: number;
  location_id?: number;
  status_id: number;
  // Nested objects (returned by API)
  client?: Client;
  service?: Service;
  provider?: Provider;
  location?: Location;
  status?: BookingStatus;
  // Timing
  start_time: string;
  end_time: string;
  effective_duration_minutes?: number;
  custom_duration_minutes?: number | null;
  // Financials
  price: string | number;
  payment_status?: PaymentStatus | null;
  payment?: Payment | Record<string, never>;   // {} when no payment
  pack_session?: PackSession | null;
  // Meta
  notes?: string | null;
  internal_notes?: string | null;
  wc_order_id?: number | null;
  created_via?: 'admin_calendar' | 'agent' | 'online_webhook' | null;
  /** Id de la conversación del agente que creó la reserva (aditivo, contrato v1). */
  conversation_id?: string | null;
  /** Integración de origen cuando la reserva la tomó un agente, p. ej. 'converxia' (aditivo). */
  agent_integration?: string | null;
  last_modified_via?: 'admin_calendar' | 'agent' | null;
  created_at?: string;
  updated_at?: string;
}

// Sale interface is defined in responses/sales.ts and re-exported via the barrel

export interface AvailableSlot {
  start: string;
  end: string;
  duration_minutes: number;
  provider_id: number;
}

/** `meta` de `GET /available_slots` (consulta de un día puntual). */
export interface AvailableSlotsMeta {
  date: string;
  location_id: number;
  service_id: number | null;
  duration_minutes: number | null;
  slot_interval: number | null;
  is_working_day: boolean;
  is_holiday: boolean;
  holiday_name: string | null;
  total_slots: number;
}

export interface AvailableSlotsResponse {
  data: AvailableSlot[];
  meta: AvailableSlotsMeta;
}

/** Feriado nacional (`GET /holidays`). `date` en formato `YYYY-MM-DD`. */
export interface Holiday {
  date: string;
  name: string;
}

/** Configuración global del tenant (`GET`/`PATCH /tenant/settings`). */
export interface TenantSettings {
  business_name?: string;
  business_rut?: string;
  business_logo_url?: string | null;
  /** Default `true` en el backend; puede faltar hasta que se despliegue. */
  block_bookings_on_holidays?: boolean;
}

export interface ProviderAvailability {
  id: number;
  provider_id: number;
  location_id: number;
  day_of_week: number; // 0-6 (domingo-sábado)
  start_time: string;
  end_time: string;
  is_active: boolean;
}

// Auth
export type UserRole = 'admin' | 'provider';

export interface User {
  id: number;
  email: string;
  name: string;
  phone?: string;
  avatar_url?: string | null;
  role: UserRole;
  provider_id?: number | null;
  tenant_id?: number | null;
  email_verified_at?: string | null;
  onboarding_complete?: boolean;
  business?: Business | null;
  location_ids?: number[];
}

export interface AuthResponse {
  token: string;
  user: User;
  /** Top-level abilities granted by the backend (A1) — outside `user`. */
  abilities?: string[];
  /** Effective permission keys of the active tenant (editable matrix). */
  permissions?: string[];
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterData {
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
  phone: string;
  role?: UserRole;
}

/** POST /auth/register → 201 { message, user } (sin token: el login queda bloqueado hasta verificar email) */
export interface RegisterResponse {
  message: string;
  user: User;
}

/** POST /auth/password (Bearer) → 200 { message } — cambio de contraseña del usuario autenticado. */
export interface ChangePasswordData {
  current_password: string;
  password: string;
  password_confirmation: string;
}

/** POST /auth/reset-password (público) { token, password, password_confirmation }
 *  → 200 { message } | 400 { error: 'invalid_token' | 'token_expired' | 'token_already_used' } | 422 { message, errors }. */
export interface ResetPasswordData {
  token: string;
  password: string;
  password_confirmation: string;
}

// Business onboarding / profile / roles
/** Plan de negocio. El contrato confirma valores tipo 'starter' | 'professional' | 'enterprise'. */
export type BusinessPlan = string;

export interface Business {
  id: number;
  name: string;
  rut: string;
  email: string;
  address: string;
  phone?: string | null;
  /** Estado de verificación del número (clave de ruteo del agente conversacional). */
  phone_verified?: boolean;
  phone_verified_at?: string | null;
  plan: BusinessPlan;
  /** Cantidad de profesionales que atienden (onboarding). */
  professional_count?: number | null;
  /** Slug del tipo de negocio (catálogo: centro-estetica, spa, ..., yoga-studio, other). */
  business_type?: string | null;
  /** Texto libre cuando business_type === 'other'. */
  business_type_other?: string | null;
  logo_url?: string | null;
  /** Bloqueo global de feriados del tenant (expuesto por BusinessResource en /auth/me). */
  block_bookings_on_holidays?: boolean;
  /** `true` cuando el cambio de plan pausó el negocio (403 tenant_paused en
   *  escrituras; los datos se conservan y se reactiva al subir de plan). */
  is_paused?: boolean;
  created_at?: string;
  updated_at?: string;
}

// ── Perfil fiscal de la cuenta (Datos de facturación) ────────────────────────
/** Tipo de contribuyente (`accounts.taxpayer_type`). Los valores viajan en
 *  inglés; las etiquetas en español viven en i18n. */
export type TaxpayerType = 'company' | 'individual';

/** Actividad económica del SII (`GET /v1/sii-activities`): el "giro" fiscal. */
export interface SiiActivity {
  id: number;
  /** Código oficial SII de 6 dígitos (ej. `960200`). */
  code: string;
  description: string;
}

/** Bloque fiscal de una cuenta. Todos los campos son nullable: toda cuenta nace
 *  sin perfil fiscal, así que el formulario debe tratarlo como "incompleto". */
export interface AccountBillingData {
  rut: string | null;
  taxpayer_type: TaxpayerType | null;
  legal_name: string | null;
  /** Giro ya desnormalizado por el backend (evita un lookup en el select). */
  sii_activity: SiiActivity | null;
  billing_email: string | null;
  /** E.164 tal cual lo emite `bw-phone-input` (ej. `+56987524346`). */
  billing_phone: string | null;
  billing_address: string | null;
  billing_region_id: number | null;
  billing_comuna_id: number | null;
}

/** Rol de CUENTA del usuario, distinto de los roles de negocio `is_admin_*`. */
export type AccountRole = 'owner' | 'admin' | 'billing';

/** Negocio dentro del summary de cuenta. */
export interface AccountTenantSummary {
  id: number;
  uuid?: string;
  /** `business_name` del tenant. */
  name: string;
  /** Rol principal del usuario en ese negocio (`admin_general`, …). */
  role: string | null;
  membership_status: 'active' | 'inactive' | null;
  provisioning_status?: string | null;
}

/** Summary de cuenta: shape compartido por `GET /v1/accounts`, `user.accounts[]`
 *  de `/auth/me` y el `data` del `PATCH /v1/accounts/{id}`. */
export interface AccountSummary extends AccountBillingData {
  id: number;
  uuid?: string;
  /** Referencia pública corta (BW-XXXXXX), no secuencial. */
  reference: string;
  /** Nombre display de la cuenta; **distinto** de `legal_name` (razón social). */
  name: string;
  role: AccountRole;
  membership_status: 'active' | 'inactive';
  subscription?: Subscription | null;
  tenants?: AccountTenantSummary[];
}

/** Payload de `PATCH /v1/accounts/{id}`. Update parcial: se manda solo lo que
 *  cambia; un campo ausente no se toca y un `null` lo limpia.
 *  Usa `sii_activity_id` (id del catálogo), nunca el objeto desnormalizado. */
export interface UpdateAccountBillingData {
  rut?: string | null;
  taxpayer_type?: TaxpayerType | null;
  legal_name?: string | null;
  sii_activity_id?: number | null;
  billing_email?: string | null;
  billing_phone?: string | null;
  billing_address?: string | null;
  billing_region_id?: number | null;
  billing_comuna_id?: number | null;
}

/** GET /auth/me (Bearer) → { user: AuthMeData }. El email del negocio no es editable. */
export interface AuthMeData {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  avatar_url?: string | null;
  role: UserRole;
  /** Provider id when the authenticated user is provider-scoped; null otherwise. */
  provider_id?: number | null;
  tenant_id: number | null;
  /** Cuenta activa: la resuelve el backend, el front solo la lee. */
  current_account_id?: number | null;
  /** Cuentas del usuario, cada una con su bloque fiscal (mismo shape que
   *  `GET /v1/accounts`). */
  accounts?: AccountSummary[];
  email_verified_at: string | null;
  onboarding_complete: boolean;
  business: Business | null;
  /** Negocios a los que puede alternar (multi-tenant; admin_general ve todos). */
  businesses?: Business[];
  /** Roles de NEGOCIO (distintos del rol técnico `role`). */
  is_admin_general?: boolean;
  is_admin_local?: boolean;
  is_admin_location?: boolean;
}

export interface AuthMeResponse {
  user: AuthMeData;
  /** Top-level abilities on /auth/me (A1) — outside `user`. */
  abilities?: string[];
  /** Effective permission keys of the active tenant (editable matrix), fail-closed. */
  permissions?: string[];
}

/** POST /auth/switch-tenant | /auth/switch-account (Bearer) → { token, user, abilities }.
 *  The backend ROTATES the token on every switch and revokes the previous one,
 *  so callers MUST adopt `token`. `abilities` and `permissions` are TOP-LEVEL,
 *  never inside `user`. */
export interface AuthSwitchResponse {
  token: string;
  user: AuthMeData;
  abilities: string[];
  permissions: string[];
}

/**
 * Business role (a layer separate from `UserRole`). `slug` is the identity used
 * by every consumer: admin_general | admin_local | recepcionista |
 * recepcionista_readonly | staff | staff_readonly. `name` is display-only and
 * acts as the fallback label when no i18n key exists for the slug.
 */
export interface Role {
  id: number;
  slug: string;
  name: string;
  permissions: string[];
}

/** Single entry of the tenantless permission catalog (GET /v1/roles/permissions). */
export interface PermissionItem {
  key: string;
  label: string;
}

/** Grouped permission catalog entry. */
export interface PermissionGroup {
  group: string;
  items: PermissionItem[];
}

/** PATCH /v1/roles/{id}/permissions response body. */
export interface RolePermissionsResponse {
  message?: string;
  data: {
    role_id: number;
    slug: string;
    permissions: string[];
  };
}

/** POST /businesses (Bearer) → cuerpo que SIEMPRE se valida en el front. */
export interface CreateBusinessData {
  name: string;
  rut: string;
  email: string;
  address: string;
  phone: string;
  plan: BusinessPlan;
  /** Logo opcional del negocio (aparece en recibos/email). */
  logo?: File | null;
  /** Cantidad de profesionales que atienden (onboarding). */
  professional_count?: number | null;
  /** Slug del tipo de negocio (catálogo: centro-estetica, spa, ..., yoga-studio, other). */
  business_type?: string | null;
  /** Texto libre cuando business_type === 'other'. */
  business_type_other?: string | null;
}

/** POST /businesses → 200 (completa el tenant pending) o 201 (crea tenant nuevo)
 *  { data: Business, message?, warnings? }. `data` ES el Business (plano); la
 *  respuesta ya NO incluye `user`. */
export interface CreateBusinessResponse {
  data: Business;
  message?: string;
  warnings?: string[];
}

// Paginación
export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    current_page: number;
    from: number;
    last_page: number;
    per_page: number;
    to: number;
    total: number;
  };
}

// Client-paginated response (flat structure from /clients/{id}/bookings, etc.)
export type { ClientPaginatedResponse } from './responses/client-paginated-response';

export interface ApiError {
  message: string;
  errors?: Record<string, string[]>;
}

// ── Subscription usage (GET /subscription/usage) ──────────────────────────────
/** Cuota plana del plan: `limit` es el máximo permitido y `current` el consumo actual. */
export interface Quota {
  limit: number;
  current: number;
}

/** Uso por negocio. NO trae `name` — el front mapea `tenant_id` → nombre desde
 *  `AuthService.me().businesses`. */
export interface BusinessUsage {
  tenant_id: number;
  professionals: Quota;
  locations: Quota;
}

/** Desglose por negocio del consumo de confirmaciones (bucket compartido de la cuenta). */
export interface ConfirmationUsageByTenant {
  tenant_id: number;
  name: string;
  consumed: number;
}

/** Consumo de confirmaciones de un canal. `consumed` es el TOTAL de la cuenta
 *  (bucket compartido); `by_tenant` es el desglose por negocio.
 *  `remaining = limit - consumed`. */
export interface ConfirmationUsage {
  limit: number;
  consumed: number;
  remaining: number;
  period_start: string;
  period_end: string;
  pack_credit: number;
  by_tenant: ConfirmationUsageByTenant[];
}

/** Payload de `GET /subscription/usage` (dentro del envoltorio `data`). */
export interface UsageData {
  account_id: number;
  /** Referencia pública corta de la cuenta (BW-XXXXXX), no secuencial. */
  account_reference?: string;
  plan: {
    slug: string;
    billing_interval: string;
  };
  tenants: Quota;
  users: Quota;
  businesses: BusinessUsage[];
  confirmations: {
    email: ConfirmationUsage;
    whatsapp: ConfirmationUsage;
  };
}

/** Respuesta completa de `GET /subscription/usage`. */
export interface UsageResponse {
  data: UsageData;
}

// ── Consumo histórico (GET /subscription/usage/history?months=N) ─────────────
/** Un bucket mensual de la serie. `month` es ISO year-month (`2026-05`); el API
 *  entrega siempre `months` buckets ascendentes y rellena con `0` los meses sin
 *  envíos. `email`/`whatsapp` son envíos COBRADOS (filas del ledger): un envío
 *  bloqueado por cupo no deja fila, así que la serie mide confirmaciones
 *  facturadas, no intentos. El bucket es el mes calendario de `created_at` en
 *  America/Santiago y lo resuelve el API: el front solo lee `YYYY-MM`. */
export interface UsageHistoryPoint {
  month: string;
  email: number;
  whatsapp: number;
}

/** Payload de `GET /subscription/usage/history` (dentro del envoltorio `data`). */
export interface UsageHistoryData {
  account_id: number;
  /** Ventana pedida (1..12, default 6): la serie trae exactamente ese largo. */
  months: number;
  /**
   * Límite efectivo VIGENTE por canal (plan + packs), para la línea de referencia
   * del gráfico. NO es un valor histórico por bucket.
   */
  limit?: { email: number; whatsapp: number };
  /**
   * Primer mes CON MEDICIÓN ("YYYY-MM") = MAX(arranque del ledger, mes de creación de
   * la cuenta). Antes de eso no hay dato: los meses previos vuelven en 0 por falta de
   * medición, no porque el consumo haya sido cero, así que se dibujan como hueco.
   * Desde ese mes en adelante un 0 SÍ es cero envíos cobrados.
   */
  coverage_start?: string;
  series: UsageHistoryPoint[];
}

/** Respuesta de `GET /subscription/usage/history?months=N`. */
export interface UsageHistoryResponse {
  data: UsageHistoryData;
}

// ── Plan catalog & subscription (GET /v1/plans · GET /v1/subscription) ────────
/** Límites de entitlement de un plan (eje-b). `null` = cupo sin definir aún. */
export interface PlanLimits {
  max_tenants: number;
  max_profesionales: number;
  max_locations: number | null;
  max_users: number | null;
  email_monthly_limit: number | null;
  whatsapp_monthly_limit: number | null;
}

/** Fila completa de un plan (PlanResource) — tal como la expone el backend. */
export interface Plan extends PlanLimits {
  id: number;
  slug: string;
  name: string;
  billing_interval: 'month' | 'year';
  /** Precio bruto (contractual): lo que se cobra. */
  price_clp: number;
  /** Neto del plan (aditivo, `PlanResource.net_clp`). */
  net_clp?: number;
  /** IVA del plan (aditivo, `PlanResource.tax_clp`). */
  tax_clp?: number;
  /** Tasa de IVA vigente (aditivo, `PlanResource.tax_rate`; ej. `0.19`). */
  tax_rate?: number;
}

/** Intervalo de un plan dentro del catálogo agrupado (GET /v1/plans). */
export interface PlanCatalogEntry extends PlanLimits {
  billing_interval: 'month' | 'year';
  price_clp: number;
}

/** Grupo del catálogo público: un slug con sus intervalos month/year. */
export interface PlanCatalogGroup {
  slug: string;
  name: string;
  display_order: number;
  plans: PlanCatalogEntry[];
}

/** Respuesta de `GET /v1/plans` (catálogo público, sin auth). */
export interface PlansCatalogResponse {
  data: PlanCatalogGroup[];
}

/** Add-on (pack de confirmaciones) contratado por la cuenta. */
export interface SubscriptionAddon {
  type: 'email' | 'whatsapp';
  quantity: number;
  credits_per_pack: number;
  /** Costo del add-on para el período (unitario × quantity), bruto. */
  price_clp: number;
  /** Neto del add-on (aditivo). */
  net_clp?: number;
  /** IVA del add-on (aditivo). */
  tax_clp?: number;
}

/** Pack de confirmaciones ofrecido (catálogo de add-ons). */
export interface AddonCatalogItem {
  type: 'email' | 'whatsapp';
  credits_per_pack: number;
  price_clp: number;
}

// ── Feature add-ons: capacidades fuera del plan (GET /v1/subscription) ──────

/** De dónde sale la capacidad: del plan, de un add-on contratado, o de ninguno. */
export type FeatureAddonSource = 'included' | 'addon' | 'none';

/**
 * Override de soporte sobre la capacidad. El contrato manda `null` cuando no
 * hay gestión; cuando la hay, la UI sólo lee su PRESENCIA (`true` u objeto),
 * nunca su forma interna.
 */
export type FeatureAddonOverride = boolean | Record<string, unknown> | null;

/** Add-on contratable que expone una capacidad (`addon` de `feature_addons[]`). */
export interface FeatureAddonOffer {
  key: string;
  name: string;
  /** Precio mensual del add-on. Es la ÚNICA fuente de precio del FE. */
  price_clp: number;
  status: string;
  /** True sólo en los planes donde el add-on se puede contratar. */
  purchasable: boolean;
  /** Motivo legible de no elegibilidad (`null` si es contratable). */
  reason: string | null;
  /**
   * Inicio del add-on activo (ISO 8601). Sólo viene con `source === 'addon'`.
   * Aditivo: si falta o es `null`, la tarjeta no muestra fecha.
   */
  contracted_at?: string | null;
  /**
   * Baja programada (ISO 8601): cuando el add-on se apaga en una fecha futura
   * (p. ej. al subir a un plan que ya incluye la capacidad). `null` si no hay.
   */
  cancel_at?: string | null;
}

/**
 * Un ítem de `feature_addons[]` en `GET /v1/subscription` (bloque aditivo, S1).
 * `features` (`{ "<key>": bool }`) NO cambia: este bloque agrega elegibilidad y
 * precio, que el FE nunca deduce del slug del plan.
 */
export interface FeatureAddon {
  feature_key: string;
  source: FeatureAddonSource;
  enabled: boolean;
  override: FeatureAddonOverride;
  addon: FeatureAddonOffer | null;
}

/** Fuente del día de cobro configurada por el cliente (contrato del API). */
export type BillingDayMode = 'activation' | 'last_of_month' | 'fixed';

/**
 * Día de cobro de la suscripción (`billing_day` del recurso).
 *
 * `mode` es la AUTORIDAD (qué configuró el cliente) y `resolved` es el día del
 * cobro que YA usa ese modo, clampeado: la UI pinta el selector con `mode` y el
 * texto con `resolved`, sin calcular nada.
 */
export interface BillingDay {
  mode: BillingDayMode;
  /** Sólo con `mode = 'fixed'`. */
  day: number | null;
  /** Día del cobro de `effective_from`, clampeado a fin de mes. */
  resolved: number;
  /** Primer cobro que usa este modo (ISO 8601). */
  effective_from: string;
}

/** Suscripción de la cuenta activa (GET /v1/subscription). */
export interface Subscription {
  id: number;
  status: string;
  plan: Plan | null;
  scheduled_plan: Plan | null;
  cancel_at_period_end: boolean;
  current_period_start: string | null;
  current_period_end: string | null;
  next_billing_at: string | null;
  /** Día de cobro configurado (aditivo). Ausente hasta que el API lo exponga. */
  billing_day?: BillingDay | null;
  /**
   * Fecha límite del período de gracia (7 días desde el cobro rechazado), si el
   * API la expone. El front NO la calcula: la política de cobro es del backend.
   */
  grace_until?: string | null;
  activated_at: string | null;
  paused_at: string | null;
  cancelled_at: string | null;
  /** Fin de la prueba de 7 días (plan `free-trial` → status `trialing`). */
  trial_ends_at?: string | null;
  trial_used_at?: string | null;
  /**
   * Capacidades efectivas de la cuenta (aditivo, contrato v1 del agente
   * conversacional): `{ "conversational_agent": true }`. Se derivan del plan
   * más los overrides de cuenta; el FE no las deduce del slug del plan.
   */
  features?: Record<string, boolean>;
  /** Packs de confirmaciones contratados (aditivo). */
  addons?: SubscriptionAddon[];
  /** Costo total de los add-ons del período (bruto). */
  addons_total_clp?: number;
  /** Neto total de los add-ons del período (aditivo). */
  addons_total_net_clp?: number;
  /** IVA total de los add-ons del período (aditivo). */
  addons_total_tax_clp?: number;
  /** Precio del plan + add-ons del período (bruto). */
  total_price_clp?: number;
  /** Neto del plan + add-ons del período (aditivo). */
  total_net_clp?: number;
  /** IVA del plan + add-ons del período (aditivo). */
  total_tax_clp?: number;
  /** Catálogo de packs disponibles para contratar (aditivo). */
  addon_catalog?: AddonCatalogItem[];
  /**
   * Capacidades fuera del plan (aditivo): origen, elegibilidad y precio de cada
   * add-on de capacidad. Ausente hasta que el API lo despliegue → la UI no
   * pinta la tarjeta en vez de inventar precio o elegibilidad.
   */
  feature_addons?: FeatureAddon[];
}

/**
 * Último cargo de la suscripción (`last_payment` en `GET /v1/subscription`).
 * Es el registro de plataforma del cobro del período: trae el `failure_code`
 * del proveedor cuando falló, sin exponer token/PAN.
 */
export interface LastPayment {
  id: number;
  /** `recurring` | `manual` | `refund` | `adjustment`. */
  kind: string;
  /** `pending` | `succeeded` | `failed` | `refunded` | `requires_action`. */
  status: string;
  /** Código del proveedor cuando el cobro falló; null si no falló. */
  failure_code: string | null;
  /** Null cuando el cargo no se pagó (failed/pending). */
  paid_at: string | null;
  amount_clp: number;
}

/** Respuesta de `GET /v1/subscription` (dentro del envoltorio `data`). */
export interface SubscriptionResponse {
  data: Subscription | null;
  /**
   * Último intento de cobro, hermano de `data`.
   * - `null` con la suscripción `pending` → todavía no se intentó cobrar.
   * - `status: 'failed'` → el cobro fue rechazado (`failure_code` trae el motivo).
   * - `status: 'succeeded'` → el cobro se acreditó.
   */
  last_payment?: LastPayment | null;
}

// ── Cambio de plan con desactivación (POST /v1/subscription/plan) ───────────
/**
 * Destino de un cambio de plan: el slug del catálogo y la modalidad de pago.
 * `POST /v1/subscription/plan` (owner|billing) recibe esto solo en el paso 1.
 */
export interface PlanChangeTarget {
  slug: string;
  billing_interval: 'month' | 'year';
}

/**
 * Usuario de gestión que el plan nuevo NO admite si se cambia sin desactivar a
 * nadie (`candidates` del eje `users` en el 409).
 */
export interface PlanDeactivationCandidateUser {
  user_id: number;
  name: string;
  email: string;
  roles: string[];
  /** El API nunca lo manda como candidato; el diálogo lo filtra igual. */
  is_owner: boolean;
  active: boolean;
  /** Hoy siempre `null`: no se muestra como fecha. */
  last_activity: string | null;
}

/** Negocio que excede `max_tenants` del plan nuevo y se puede PAUSAR (no borrar). */
export interface PlanDeactivationCandidateTenant {
  tenant_id: number;
  name: string;
  /** El negocio principal no se pausa: el diálogo lo muestra bloqueado. */
  is_primary: boolean;
  locations?: number;
  professionals?: number;
  clients?: number;
  active?: boolean;
}

/**
 * Profesional que excede el cupo del plan nuevo. `tenant_name` es obligatorio en
 * la UI: el mismo nombre puede existir en dos negocios de la cuenta.
 */
export interface PlanDeactivationCandidateProfessional {
  professional_id: number;
  tenant_id: number;
  tenant_name: string;
  name: string;
  active: boolean;
  /** Reservas futuras que se MANTIENEN (la desactivación es blanda). */
  upcoming_bookings: number;
}

/** Un eje de cupo que excede el plan nuevo: límite, uso actual y candidatos. */
export interface PlanAxisRequirement<TCandidate> {
  limit: number;
  current: number;
  /** Cuántos hay que desactivar como mínimo: `current - limit`. */
  excess: number;
  candidates: TCandidate[];
}

/** Selección del paso 2: a quién se mantiene inactivo tras el cambio. */
export interface PlanDeactivationSelection {
  user_ids: number[];
  professional_ids: number[];
  /** Negocios a pausar (solo cuando el 409 trae el eje `tenants`). */
  tenant_ids?: number[];
}

/** Cuerpo de `POST /v1/subscription/plan`: paso 1 sin `deactivate`, paso 2 con él. */
export interface PlanChangeBody extends PlanChangeTarget {
  deactivate?: PlanDeactivationSelection;
}

/**
 * Cuerpo del `409 plan_change_requires_deactivation`: el cambio NO se aplicó
 * (no escribe nada) y describe qué ejes exceden el plan destino y a los
 * candidatos desactivables.
 */
export interface PlanChangeRequiresDeactivation {
  error: 'plan_change_requires_deactivation';
  detail: string;
  target: PlanChangeTarget;
  requires: {
    users: PlanAxisRequirement<PlanDeactivationCandidateUser>;
    professionals: PlanAxisRequirement<PlanDeactivationCandidateProfessional>;
    /** Tercer eje: negocios que exceden `max_tenants` (pausables). Opcional
     *  mientras el API no lo envíe: el diálogo sigue con los dos ejes de siempre. */
    tenants?: PlanAxisRequirement<PlanDeactivationCandidateTenant>;
  };
}

/** Resultado de las desactivaciones aplicadas por el cambio de plan (200). */
export interface PlanDeactivationResult {
  /** Ids de lo desactivado (el API manda ids, no candidatos). */
  users: number[];
  professionals: number[];
  /** Ids de los negocios pausados (eje `tenants`). */
  tenants?: number[];
}

/** Suscripción devuelta por `POST /v1/subscription/plan`, con lo desactivado. */
export interface PlanChangeSubscription extends Subscription {
  deactivated?: PlanDeactivationResult;
}

/** Respuesta de `POST /v1/subscription/plan` (envoltorio `data`, como addons). */
export interface PlanChangeResponse {
  message?: string;
  data: PlanChangeSubscription;
}

// ── Payment methods (P1 Transbank Oneclick Mall) ─────────────────────────────
/**
 * Medio de pago inscripto de la cuenta (GET /v1/payment-methods).
 * El recurso NO expone datos de tarjeta (spec "No full card data stored"):
 * sin PAN, CVV, últimos 4 dígitos ni tipo de tarjeta — solo referencia, estado y flags.
 */
export interface PaymentMethodInfo {
  id: number;
  provider: string;
  is_default: boolean;
  /** `active` (inscripta y cobrable) | `disabled` (eliminada/baja) | `pending_confirmation` (inscripción en curso). */
  status: string;
  created_at: string;
}

/** Respuesta de `GET /v1/payment-methods` (envoltorio `data`). */
export interface PaymentMethodsResponse {
  data: PaymentMethodInfo[];
}

/** Respuesta de `POST /v1/payment-methods/enroll`: URL del formulario del proveedor. */
export interface EnrollmentStartResponse {
  message?: string;
  data: { redirect_url: string };
}

// ── Historial de billing (GET /v1/payments) ──────────────────────────────────
/**
 * Cargo de plataforma de la cuenta activa (`GET /v1/payments`).
 * Es un dominio distinto del `Payment` de reservas (unpaid/partial/paid):
 * acá el estado es el del cobro en el proveedor.
 */
export interface BillingPayment {
  id: number;
  /** `recurring` | `manual` | `refund` | `adjustment`. */
  kind: string;
  provider: string;
  /** Correlato del proveedor (dato de facturación del cliente); nunca token/PAN. */
  provider_transaction_id: string | null;
  amount_clp: number;
  currency: string;
  /** `pending` | `succeeded` | `failed` | `refunded` | `requires_action`. */
  status: string;
  /** Código del proveedor cuando el cargo falló; null si no falló. */
  failure_code: string | null;
  /** Null cuando el cargo no se pagó (failed/pending). */
  paid_at: string | null;
  created_at: string;
}

/** Meta del paginator de Laravel (25 por página). */
export interface PaginatorMeta {
  current_page: number;
  from: number | null;
  last_page: number;
  per_page: number;
  to: number | null;
  total: number;
}

/** Respuesta paginada de `GET /v1/payments`. */
export interface BillingPaymentsResponse {
  data: BillingPayment[];
  meta: PaginatorMeta;
}

/** Filtros opcionales del historial de cargos. */
export interface BillingPaymentsQuery {
  page?: number;
  status?: string;
  from?: string;
  to?: string;
}

/**
 * Resultado de la inscripción (GET /v1/payment-methods/enrollment-result?n=, P2).
 * Verdad única desde el redirect: el `?status=` de la query es solo hint de UX.
 * Nonce de un solo uso: gastado/expirado/inexistente/otra cuenta → 410 Gone.
 */
export interface EnrollmentResultResponse {
  /** `ok` (inscripción asentada) | `failure` (inscripción fallida) | `processing` (en vuelo). */
  status: 'ok' | 'failure' | 'processing';
  /** Motivo normalizado del BE en `failure`; null en el resto. */
  reason: string | null;
  /** Presente solo en `ok`. Sin datos de tarjeta (sin PAN/CVV/últimos 4). */
  payment_method: { id: number; status: string; is_default: boolean } | null;
}
