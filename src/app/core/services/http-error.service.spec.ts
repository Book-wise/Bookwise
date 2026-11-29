import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MessageService } from 'primeng/api';
import { isOnboardingRequired, isCapacityLimitError, HttpErrorService } from './http-error.service';
import { LanguageService } from './language.service';

/** Builds an HttpErrorResponse with the given status and body. */
function apiError(status: number, error: unknown = null): HttpErrorResponse {
  return new HttpErrorResponse({ status, error });
}

describe('isOnboardingRequired', () => {
  it('is true for 409 with an onboarding_required body', () => {
    expect(isOnboardingRequired(apiError(409, { error: 'onboarding_required' }))).toBe(true);
  });

  it('is false for 409 with a different business error', () => {
    expect(isOnboardingRequired(apiError(409, { error: 'conflict' }))).toBe(false);
  });

  it('is false for 409 with an empty body', () => {
    expect(isOnboardingRequired(apiError(409, null))).toBe(false);
  });

  it('is false when the same body arrives with a non-409 status', () => {
    expect(isOnboardingRequired(apiError(422, { error: 'onboarding_required' }))).toBe(false);
  });

  it('is false for a network error (status 0)', () => {
    expect(isOnboardingRequired(apiError(0, { error: 'onboarding_required' }))).toBe(false);
  });

  it('is false for a 500 with no business error', () => {
    expect(isOnboardingRequired(apiError(500, { message: 'Server Error' }))).toBe(false);
  });
});

describe('isCapacityLimitError', () => {
  it('is true for 403 account_tenant_limit_reached', () => {
    expect(isCapacityLimitError(apiError(403, { error: 'account_tenant_limit_reached', limit: 3, current: 3 }))).toBe(true);
  });

  it('is true for 403 tenant_professional_limit_reached', () => {
    expect(isCapacityLimitError(apiError(403, { error: 'tenant_professional_limit_reached', limit: 5, current: 5 }))).toBe(true);
  });

  it('is true for 403 tenant_location_limit_reached', () => {
    // Crear sucursal devuelve este código; sin cubrirlo, el CTA de upgrade de
    // `location-dialog` era código muerto y el 403 caía como toast genérico.
    expect(isCapacityLimitError(apiError(403, { error: 'tenant_location_limit_reached', limit: 2, current: 2 }))).toBe(true);
  });

  it('is false for 403 with a different business error', () => {
    expect(isCapacityLimitError(apiError(403, { error: 'forbidden' }))).toBe(false);
  });

  it('is false when the same body arrives with a non-403 status', () => {
    expect(isCapacityLimitError(apiError(422, { error: 'account_tenant_limit_reached' }))).toBe(false);
  });
});

/**
 * 2.10 — errores de pack al crear la reserva. El contrato confirmado los devuelve
 * como 422 `{ error: '<código>' }`; `bizConfig` resuelve `biz.<código>` desde i18n,
 * así que basta con que las claves existan para que el usuario lea el motivo real.
 */
describe('HttpErrorService — errores de pack al crear la reserva', () => {
  let service: HttpErrorService;
  let lang: LanguageService;

  const PACK_CODES = [
    'pack_not_active',
    'pack_not_paid',
    'no_sessions_remaining',
    'pack_session_unavailable',
    'pack_session_out_of_order',
    'pack_client_mismatch',
  ] as const;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), MessageService],
    });
    service = TestBed.inject(HttpErrorService);
    lang = TestBed.inject(LanguageService);
    lang.setLang('es');
  });

  it.each(PACK_CODES)('traduce %s en vez de caer al título genérico', (code) => {
    const config = service.toToastConfig(apiError(422, { error: code }), 'guardar reserva');

    expect(config.summary).toContain(lang.t(`biz.${code}`));
    expect(config.detail).toBe(lang.t(`biz.${code}.detail`));
  });

  it('un código no documentado sigue cayendo al fallback (no inventa copy)', () => {
    const generico = service.toToastConfig(apiError(422, { error: 'pack_code_inventado' }), 'guardar reserva');
    const otro = service.toToastConfig(apiError(422, { error: 'otro_inventado' }), 'guardar reserva');

    // Sin clave `biz.<código>` los dos caen al mismo título de status: la copy
    // propia aparece solo para los códigos que el contrato documenta.
    expect(generico.summary).toBe(otro.summary);
    expect(generico.summary).not.toContain('pack_code_inventado');
  });
});
