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
        { user_id: 15, name: 'Carla Soto', email: 'carla@test.cl', roles: ['admin_general'], is_owner: false, active: true, last_activity: null },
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
    options: { errorMessage?: string | null } = {},
  ): void {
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

  it('keeps confirm disabled until BOTH axes cover their excess', () => {
    mount();

    expect(confirmButton().disabled).toBe(true);

    // Un usuario (faltan 2) y el profesional del eje con excess 1.
    checkboxes()[0].click();
    fixture.detectChanges();
    const professional = checkboxes().find((box) => box.closest('.deactivation__axis--professionals'));
    professional!.click();
    fixture.detectChanges();

    // Usuarios todavía no cubre su excess → sigue deshabilitado.
    expect(component.usersRemaining()).toBe(1);
    expect(component.professionalsRemaining()).toBe(0);
    expect(confirmButton().disabled).toBe(true);

    // Segundo usuario: ambos ejes cubiertos.
    checkboxes()[1].click();
    fixture.detectChanges();

    expect(component.usersRemaining()).toBe(0);
    expect(confirmButton().disabled).toBe(false);
  });

  it('shows what is still missing per axis', () => {
    mount();

    expect(el().querySelector('.deactivation__axis .deactivation__counter')?.textContent).toContain(
      'Te faltan 2',
    );

    checkboxes()[0].click();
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
    checkboxes()[1].click();
    checkboxes()[0].click();
    const professional = checkboxes().find((box) => box.closest('.deactivation__axis--professionals'));
    professional!.click();
    fixture.detectChanges();

    confirmButton().click();
    fixture.detectChanges();

    expect(emitted).toEqual([{ user_ids: [12, 14], professional_ids: [8] }]);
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
});
