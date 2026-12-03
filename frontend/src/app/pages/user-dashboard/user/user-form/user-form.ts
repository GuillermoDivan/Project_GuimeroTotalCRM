import { Component, DestroyRef, inject, signal, input, output, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { UserService } from '../../../../services/users/user-service';
import { UpdateUserRequest, User, UserRole } from '../../../../model/user.model';
import { notBlankValidator } from '../../../../validators/not-blank.validator';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-user-form',
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './user-form.html',
  styleUrl: './user-form.css',
})
export class UserForm implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly limits = inject(RateLimitService);
  private fb = inject(FormBuilder);
  private userService = inject(UserService);

  userIdInput = input<string | null>(null);

  saved = output<void>();
  error = output<string>();
  canceled = output<void>();

  isCreating = signal(false);
  showPassword = signal(false);
  serverError = signal<string>('');
  editingEnabled = signal(true);

  form = this.fb.nonNullable.group({
    username: [
      '',
      [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
    ],
    password: [
      '',
      [Validators.required, notBlankValidator, Validators.minLength(6), Validators.maxLength(50)],
    ],
    name: [
      '',
      [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
    ],
    lastname: [
      '',
      [Validators.required, notBlankValidator, Validators.minLength(3), Validators.maxLength(20)],
    ],
    email: [
      '',
      [Validators.required, notBlankValidator, Validators.email, Validators.maxLength(50)],
    ],
    role: ['USER' as UserRole, Validators.required],
  });

  togglePassword() {
    this.showPassword.set(!this.showPassword());
  }

  ngOnInit(): void {
    const userId = this.userIdInput();
    if (userId) {
      this.form.get('password')?.clearValidators();
      this.form.get('password')?.setValidators([Validators.minLength(6), Validators.maxLength(50)]);
      this.form.get('password')?.updateValueAndValidity();
      this.loadUser(userId);
    }
  }

  saveUser() {
    if (this.limits.remainingOperation(this.userIdInput() ? 'users/update' : 'admin-user-create'))
      return;
    this.serverError.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.isCreating.set(true);
    const data = this.form.getRawValue();
    const userId = this.userIdInput();

    if (userId) {
      const payload: UpdateUserRequest = {
        name: data.name,
        lastname: data.lastname,
        username: data.username,
        email: data.email,
        role: data.role as UserRole,
        enabled: this.editingEnabled(),
      };
      if (data.password) {
        payload.password = data.password;
      }

      this.userService
        .updateUser(userId, payload)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.saved.emit();
            this.isCreating.set(false);
          },
          error: (err) => {
            this.isCreating.set(false);
            if (err.status === 429) return;
            this.serverError.set(this.parseServerError(err));
          },
        });
    } else {
      this.userService
        .createUser({
          name: data.name,
          lastname: data.lastname,
          username: data.username,
          password: data.password,
          email: data.email,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.saved.emit();
            this.form.reset({ role: 'USER' });
            this.isCreating.set(false);
          },
          error: (err) => {
            this.isCreating.set(false);
            if (err.status === 429) return;
            this.serverError.set(this.parseServerError(err));
          },
        });
    }
  }

  loadUser(id: string): void {
    this.userService
      .getUserById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user: User) => {
          this.form.patchValue({
            name: user.name,
            lastname: user.lastname,
            username: user.username,
            email: user.email,
            role: user.role,
          });
          this.editingEnabled.set(user.enabled);
        },
        error: (error) => {
          if (error.status === 429) return;
          this.serverError.set('No se pudo cargar el usuario. Intentá de nuevo.');
        },
      });
  }

  private parseServerError(err: any): string {
    const errors = err?.error?.errors;
    if (!errors) {
      if (err?.error?.message) {
        return err.error.message;
      }
      return 'Ocurrió un error inesperado. Intentá de nuevo.';
    }
    if (errors.username) {
      return 'El nombre de usuario ya está en uso. Elegí uno diferente.';
    }
    if (errors.email) {
      return 'El email ingresado ya está registrado. Usá uno diferente.';
    }
    const firstKey = Object.keys(errors)[0];
    if (firstKey) {
      return `Error en el campo "${firstKey}": ${errors[firstKey][0]}`;
    }
    return 'Ocurrió un error al guardar. Revisá los datos e intentá de nuevo.';
  }

  onCancel(): void {
    this.canceled.emit();
  }
}
