import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ProfileComponent } from './profile.component';
import { ImageCropDialogComponent } from '@shared/components/image-crop-dialog/image-crop-dialog.component';
import { AuthService } from '@services/auth.service';
import { AuthApiService } from '@services/api/auth-api.service';
import { TenantSwitchService } from '@services/tenant-switch.service';
import { ReferenceStore } from '@core/stores/reference.store';
import { MessageService } from 'primeng/api';
import type { AuthMeData, Business, User, UserRole } from '@models';

const business: Business = {
  id: 1,
  name: 'Kinesilk Centro',
  rut: '11111111-1',
  email: 'negocio@test.com',
  address: 'Av. Providencia 123',
  phone: '+56912345678',
  plan: 'starter',
};

function makeMe(biz: Business | null): AuthMeData {
  return {
    id: 7,
    name: 'Admin',
    email: 'admin@test.com',
    phone: '+56912345678',
    role: 'admin',
    tenant_id: 1,
    email_verified_at: '2026-09-01T16:00:00Z',
    onboarding_complete: biz !== null,
    business: biz,
  };
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 7,
    email: 'admin@test.com',
    name: 'Admin',
    role: 'admin',
    ...overrides,
  };
}

describe('ProfileComponent', () => {
  let auth: {
    me: ReturnType<typeof signal<AuthMeData | null>>;
    meLoaded: ReturnType<typeof signal<boolean>>;
    user: ReturnType<typeof signal<User | null>>;
    userRole: () => UserRole | null;
    isAdmin: () => boolean;
    isAdminGeneral: () => boolean;
    isAdminLocal: () => boolean;
    isAdminLocation: () => boolean;
    loadMe: ReturnType<typeof vi.fn>;
  };
  let api: {
    changePassword: ReturnType<typeof vi.fn>;
    updateProfile: ReturnType<typeof vi.fn>;
    uploadAvatar: ReturnType<typeof vi.fn>;
    removeAvatar: ReturnType<typeof vi.fn>;
  };
  let toast: { add: ReturnType<typeof vi.fn> };
  let tenantSwitch: { switchTenant: ReturnType<typeof vi.fn>; lastSwitch: ReturnType<typeof signal<unknown>> };
  let refStore: {
    locations: ReturnType<typeof signal<unknown[]>>;
    providers: ReturnType<typeof signal<unknown[]>>;
    loadLocations: ReturnType<typeof vi.fn>;
    loadProviders: ReturnType<typeof vi.fn>;
  };
  let component: ProfileComponent;
  let fixture: ReturnType<typeof TestBed.createComponent<ProfileComponent>>;

  beforeEach(async () => {
    auth = {
      me: signal(makeMe(business) as AuthMeData | null),
      meLoaded: signal(true),
      user: signal(makeUser() as User | null),
      userRole: () => auth.user()?.role ?? null,
      isAdmin: () => auth.user()?.role === 'admin',
      isAdminGeneral: () => auth.me()?.is_admin_general ?? false,
      isAdminLocal: () => auth.me()?.is_admin_local ?? false,
      isAdminLocation: () => auth.me()?.is_admin_location ?? false,
      loadMe: vi.fn(() => of(void 0)),
    };
    api = {
      changePassword: vi.fn(),
      updateProfile: vi.fn(),
      uploadAvatar: vi.fn(() => of({ user: makeUser() })),
      removeAvatar: vi.fn(() => of({ user: makeUser() })),
    };
    toast = { add: vi.fn() };
    tenantSwitch = { switchTenant: vi.fn(() => of(void 0)), lastSwitch: signal(null) };
    refStore = {
      locations: signal<unknown[]>([]),
      providers: signal<unknown[]>([]),
      loadLocations: vi.fn(),
      loadProviders: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        { provide: AuthApiService, useValue: api },
        { provide: TenantSwitchService, useValue: tenantSwitch },
        { provide: ReferenceStore, useValue: refStore },
        { provide: MessageService, useValue: toast },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProfileComponent);
    component = fixture.componentInstance;
  });

  it('shows the new-business action and no active detail when business is null', () => {
    auth.me.set(makeMe(null) as AuthMeData | null);
    fixture.detectChanges();

    const nativeEl = fixture.nativeElement as HTMLElement;
    // Sin negocio activo → no hay detalle del negocio.
    expect(nativeEl.querySelector('.biz-detail')).toBeNull();
    // La card de negocios ofrece crear una nueva empresa.
    expect(nativeEl.querySelector('.profile-card__actions')).toBeTruthy();
  });

  it('renders user email read-only and never issues an update request', () => {
    fixture.detectChanges();

    const nativeEl = fixture.nativeElement as HTMLElement;
    const inputs = Array.from(nativeEl.querySelectorAll<HTMLInputElement>('input'));

    const nameInput = inputs.find((i) => i.value === 'Admin');
    const emailInput = inputs.find((i) => i.value === 'admin@test.com');

    expect(nameInput).toBeTruthy();
    expect(nameInput!.readOnly).toBe(true);
    expect(emailInput).toBeTruthy();
    expect(emailInput!.readOnly).toBe(true);

    // Sin endpoint de actualización invocado (el perfil es de solo lectura).
    expect(auth.loadMe).not.toHaveBeenCalled();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('calls changePassword with the payload and shows success on 200', () => {
    api.changePassword.mockReturnValue(of({ message: 'OK' }));
    fixture.detectChanges();

    component.pwCurrent.set('ClaveActual123');
    component.pwNew.set('ClaveNueva456');
    component.pwConfirm.set('ClaveNueva456');
    component.changePassword();

    expect(api.changePassword).toHaveBeenCalledWith({
      current_password: 'ClaveActual123',
      password: 'ClaveNueva456',
      password_confirmation: 'ClaveNueva456',
    });
    expect(toast.add).toHaveBeenCalled();
    expect(component.pwCurrent()).toBe('');
    expect(component.pwNew()).toBe('');
    expect(component.pwConfirm()).toBe('');
    expect(component.pwError()).toBeNull();
  });

  it('maps a 422 current_password error to the current field', () => {
    api.changePassword.mockReturnValue(
      throwError(() => ({
        status: 422,
        error: { errors: { current_password: ['La contraseña actual no es correcta.'] } },
      })),
    );
    fixture.detectChanges();

    component.pwCurrent.set('Mala');
    component.pwNew.set('ClaveNueva456');
    component.pwConfirm.set('ClaveNueva456');
    component.changePassword();

    expect(component.pwFieldErrors().current).toBeTruthy();
    expect(component.pwFieldErrors().password).toBeUndefined();
    expect(component.pwError()).toBeNull();
  });

  it('blocks submit when password and confirmation do not match', () => {
    fixture.detectChanges();

    component.pwCurrent.set('ClaveActual123');
    component.pwNew.set('ClaveNueva456');
    component.pwConfirm.set('ClaveDistinta789');
    component.changePassword();

    expect(api.changePassword).not.toHaveBeenCalled();
    expect(component.pwFieldErrors().password).toBeTruthy();
  });

  it('blocks submit when the new password is not strong enough', () => {
    fixture.detectChanges();

    component.pwCurrent.set('ClaveActual123');
    component.pwNew.set('debil123'); // no uppercase → not strong
    component.pwConfirm.set('debil123');
    component.changePassword();

    expect(api.changePassword).not.toHaveBeenCalled();
    expect(component.pwFieldErrors().password).toBeTruthy();
    expect(component.pwStrong()).toBe(false);
  });

  it('computes strength checkpoints for the new password', () => {
    fixture.detectChanges();

    component.pwNew.set('ClaveNueva456');
    expect(component.pwStrong()).toBe(true);

    component.pwNew.set('clave');
    expect(component.pwStrong()).toBe(false);
    expect(component.pwStrengthChecks().some((c) => !c.met)).toBe(true);
  });

  it('seeds the editable phone from /auth/me', () => {
    fixture.detectChanges();
    expect(component.phone()).toBe('+56912345678');
  });

  it('saves the edited phone via PATCH /auth/me and refreshes the me cache', () => {
    api.updateProfile.mockReturnValue(of({ user: makeMe(business) }));
    auth.loadMe.mockReturnValue(of(makeMe(business)));
    fixture.detectChanges();

    component.phone.set('+59899123456');
    component.savePhone();

    expect(api.updateProfile).toHaveBeenCalledWith({ phone: '+59899123456' });
    expect(auth.loadMe).toHaveBeenCalledWith(true);
    expect(toast.add).toHaveBeenCalled();
    expect(component.phoneError()).toBeNull();
  });

  it('blocks saving when the phone is empty', () => {
    fixture.detectChanges();

    component.phone.set('');
    component.savePhone();

    expect(api.updateProfile).not.toHaveBeenCalled();
    expect(component.phoneError()).toBeTruthy();
  });

  it('maps a 422 phone error to the field message', () => {
    api.updateProfile.mockReturnValue(
      throwError(() => ({
        status: 422,
        error: { errors: { phone: ['El número no es válido para este país.'] } },
      })),
    );
    fixture.detectChanges();

    component.phone.set('123');
    component.savePhone();

    expect(component.phoneError()).toBeTruthy();
    expect(component.phoneSaving()).toBe(false);
  });

  // ── Identidad del usuario autenticado (avatar + rol de sesión) ─────────────

  it('maps the session role to its localized label instead of the hardcoded chip', () => {
    fixture.detectChanges();

    expect(component.userRoleLabel()).toBe('Administrador');
    const nativeEl = fixture.nativeElement as HTMLElement;
    const chip = nativeEl.querySelector('.profile-hero__role');
    expect(chip).toBeTruthy();
    expect(chip!.textContent).toContain('Administrador');
  });

  it('renders the large avatar with the user initials', () => {
    fixture.detectChanges();

    const nativeEl = fixture.nativeElement as HTMLElement;
    const avatar = nativeEl.querySelector('.bw-user-avatar');
    expect(avatar).toBeTruthy();
    expect(avatar!.classList).toContain('bw-user-avatar--lg');
    expect(avatar!.textContent!.trim()).toBe('A');
  });

  // ── Avatar: recorte antes de subir y baja de la foto ───────────────────────

  describe('avatar', () => {
    const original = new File(['original'], 'foto.png', { type: 'image/png' });

    function chooseFile(file: File): void {
      const input = { files: [file], value: 'C:\\fakepath\\foto.png' };
      component.onAvatarInput({ target: input } as unknown as Event);
    }

    /** La foto vive en /auth/me (la única fuente que se refresca tras subir o quitar). */
    function withAvatar(url: string): void {
      auth.me.set({ ...makeMe(business), avatar_url: url } as AuthMeData);
      auth.user.set(makeUser({ avatar_url: url }) as User | null);
    }

    it('opens the crop dialog instead of uploading the raw file', () => {
      fixture.detectChanges();

      chooseFile(original);

      expect(component.avatarFile()).toBe(original);
      expect(api.uploadAvatar).not.toHaveBeenCalled();
      expect(component.avatarSaving()).toBe(false);
    });

    it('hands the picked file to the crop dialog so it can be framed before upload', () => {
      fixture.detectChanges();

      chooseFile(original);
      fixture.detectChanges();

      const dialog = fixture.debugElement.query(By.directive(ImageCropDialogComponent))
        .componentInstance as ImageCropDialogComponent;
      expect(dialog.file()).toBe(original);
    });

    it('uploads the cropped file, refreshes the session and closes the dialog', () => {
      fixture.detectChanges();
      const cropped = new File(['cropped'], 'foto-crop.png', { type: 'image/png' });
      component.avatarFile.set(original);

      component.onAvatarCropped(cropped);

      expect(api.uploadAvatar).toHaveBeenCalledWith(cropped);
      expect(auth.loadMe).toHaveBeenCalledWith(true);
      expect(component.avatarFile()).toBeNull();
      expect(component.avatarSaving()).toBe(false);
      const toastConfig = toast.add.mock.calls[0][0] as { key: string; severity: string; detail: string };
      expect(toastConfig.key).toBe('global');
      expect(toastConfig.severity).toBe('success');
      expect(toastConfig.detail).toBe(component.lang.t('profile.avatar.success'));
    });

    it('removes the photo, refreshes the session and confirms with a toast', () => {
      withAvatar('/storage/avatars/foto.png');
      fixture.detectChanges();

      component.removeAvatar();

      expect(api.removeAvatar).toHaveBeenCalledTimes(1);
      expect(auth.loadMe).toHaveBeenCalledWith(true);
      expect(component.avatarSaving()).toBe(false);
      const toastConfig = toast.add.mock.calls[0][0] as { key: string; severity: string; detail: string };
      expect(toastConfig.key).toBe('global');
      expect(toastConfig.severity).toBe('success');
      expect(toastConfig.detail).toBe(component.lang.t('profile.avatar.removed'));
    });

    it('does not call the API and hides the action when there is no photo', () => {
      fixture.detectChanges();

      component.removeAvatar();

      expect(api.removeAvatar).not.toHaveBeenCalled();
      const nativeEl = fixture.nativeElement as HTMLElement;
      expect(nativeEl.querySelector('.profile-hero__avatar-remove')).toBeNull();
    });

    it('keeps the photo and reports an error when removal fails', () => {
      withAvatar('/storage/avatars/foto.png');
      api.removeAvatar.mockReturnValue(throwError(() => ({ status: 500 })));
      fixture.detectChanges();

      component.removeAvatar();

      expect(auth.loadMe).not.toHaveBeenCalled();
      expect(component.avatarSaving()).toBe(false);
      const toastConfig = toast.add.mock.calls[0][0] as { key: string; severity: string; detail: string };
      expect(toastConfig.key).toBe('global');
      expect(toastConfig.severity).toBe('error');
      expect(toastConfig.detail).toBe(component.lang.t('profile.avatar.error'));
    });

    it('clears the hero photo once the session refresh drops the avatar', () => {
      withAvatar('/storage/avatars/foto.png');
      // La respuesta del DELETE no trae avatar y /auth/me lo refleja: `user()` no
      // se reescribe, así que la foto borrada no puede seguir mandando en la UI.
      api.removeAvatar.mockImplementation(() => {
        auth.me.set({ ...makeMe(business), avatar_url: null } as AuthMeData);
        return of({ user: makeUser() });
      });
      fixture.detectChanges();

      component.removeAvatar();
      fixture.detectChanges();

      expect(component.userAvatar()).toBeNull();
      const nativeEl = fixture.nativeElement as HTMLElement;
      expect(nativeEl.querySelector('.profile-hero__avatar-remove')).toBeNull();
    });

    it('disables the remove action while the request is in flight and ignores a second click', () => {
      withAvatar('/storage/avatars/foto.png');
      const inFlight = new Subject<unknown>();
      api.removeAvatar.mockReturnValue(inFlight.asObservable());
      fixture.detectChanges();

      component.removeAvatar();
      fixture.detectChanges();
      component.removeAvatar();

      expect(api.removeAvatar).toHaveBeenCalledTimes(1);
      const button = (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('.profile-hero__avatar-remove');
      expect(button!.disabled).toBe(true);
    });
  });

  it('maps a provider session role to the Professional label', () => {
    auth.user.set(makeUser({ role: 'provider' }) as User | null);
    fixture.detectChanges();

    expect(component.userRoleLabel()).toBe('Profesional');
  });

  it('labels the member as Owner when the user is admin_general of the tenant', () => {
    auth.me.set({ ...makeMe(business), is_admin_general: true } as AuthMeData | null);
    fixture.detectChanges();

    expect(component.memberRoleLabel()).toBe('Propietario');
  });

  it('labels the member as Administrator when not admin_general (e.g. admin_local)', () => {
    auth.me.set({ ...makeMe(business), is_admin_general: false } as AuthMeData | null);
    fixture.detectChanges();

    expect(component.memberRoleLabel()).toBe('Administrador');
  });

  // ── Business switch delegates to the coordinator (PR5) ─────────────────────

  describe('switchTo', () => {
    const otherBusiness: Business = { ...business, id: 2, name: 'Kinesilk Norte' };

    it('delegates to the coordinator and never reloads the reference store', () => {
      fixture.detectChanges();

      component.switchTo(otherBusiness);

      expect(tenantSwitch.switchTenant).toHaveBeenCalledWith(2);
      expect(refStore.loadLocations).not.toHaveBeenCalled();
      expect(refStore.loadProviders).not.toHaveBeenCalled();
      expect(toast.add).toHaveBeenCalledTimes(1);
      const toastConfig = toast.add.mock.calls[0][0] as {
        key: string;
        severity: string;
        summary: string;
        detail?: string;
      };
      expect(toastConfig.key).toBe('global');
      expect(toastConfig.severity).toBe('success');
      expect(toastConfig.summary).toBe(
        component.lang.t('biz.switched_to', { name: 'Kinesilk Norte' }),
      );
      expect(toastConfig.summary).toContain('Kinesilk Norte');
      expect(toastConfig.detail).toBeUndefined();
    });

    it('maps a switch error to the tenant error key with a global error toast', () => {
      tenantSwitch.switchTenant.mockReturnValue(throwError(() => ({ status: 403 })));
      fixture.detectChanges();

      component.switchTo(otherBusiness);

      expect(refStore.loadLocations).not.toHaveBeenCalled();
      expect(refStore.loadProviders).not.toHaveBeenCalled();
      const toastConfig = toast.add.mock.calls[0][0] as {
        key: string;
        severity: string;
        detail: string;
      };
      expect(toastConfig.key).toBe('global');
      expect(toastConfig.severity).toBe('error');
      expect(toastConfig.detail).toBe(component.lang.t('auth.switch_tenant_forbidden'));
    });

    it('is a no-op when the business is already active', () => {
      fixture.detectChanges();

      component.switchTo(business);

      expect(tenantSwitch.switchTenant).not.toHaveBeenCalled();
    });
  });
});
