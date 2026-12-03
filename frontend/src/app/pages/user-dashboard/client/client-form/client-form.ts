import { Component, DestroyRef, inject, signal, OnInit, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ClientService } from '../../../../services/client/client-service';
import { CompanyService } from '../../../../services/company/company-service';
import { UserService } from '../../../../services/users/user-service';
import {
  Client,
  ClientStatus,
  CreateClientRequest,
  UpdateClientRequest,
} from '../../../../model/client.model';
import { Company } from '../../../../model/company.model';
import { User } from '../../../../model/user.model';
import { notBlankValidator } from '../../../../validators/not-blank.validator';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-client-form',
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './client-form.html',
})
export class ClientForm implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly limits = inject(RateLimitService);
  private fb = inject(FormBuilder);
  private clientService = inject(ClientService);
  private companyService = inject(CompanyService);
  private userService = inject(UserService);
  private router = inject(Router);

  clientIdInput = input<string | null>(null);
  saved = output<void>();
  error = output<string>();
  cancelled = output<void>();
  isEditMode = false;
  isCreating = signal(false);
  companies = signal<Company[]>([]);
  users = signal<User[]>([]);
  serverError = signal<string>('');
  editingEnabled = signal(true);
  private companiesLoaded = false;
  private usersLoaded = false;
  private readonly relationsLoaded = signal(false);

  form = this.fb.nonNullable.group({
    name: [
      '',
      [
        Validators.required,
        notBlankValidator,
        Validators.maxLength(20),
        Validators.pattern(/^[A-Za-zÁÉÍÓÚáéíóúÑñ\s]+$/),
      ],
    ],
    lastname: ['', [Validators.required, notBlankValidator, Validators.maxLength(20)]],
    email: [
      '',
      [Validators.required, notBlankValidator, Validators.email, Validators.maxLength(50)],
    ],
    dni: ['', [Validators.required, notBlankValidator, Validators.pattern(/^\d{7,8}$/)]],
    dateOfBirth: ['', [Validators.required]],
    phone: [
      '',
      [
        Validators.required,
        notBlankValidator,
        Validators.minLength(10),
        Validators.pattern(/^\d+$/),
      ],
    ],
    companyId: [null as string | null],
    responsibleUserId: [null as string | null, [Validators.required]],
    status: ['LEAD' as ClientStatus, [Validators.required]],
  });

  ngOnInit(): void {
    this.companyService
      .getCompanyOptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (companies) => {
          this.companies.set(companies);
          this.companiesLoaded = true;
          this.loadCurrentCompanyOption();
        },
        error: () => {
          console.error('Error fetching companies');
        },
      });

    this.userService
      .getUserOptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.users.set(users);
          this.usersLoaded = true;
          this.loadCurrentUserOption();
        },
        error: () => {
          console.error('Error fetching users');
        },
      });

    const id = this.clientIdInput();

    if (id === null) {
      return;
    }
    this.isEditMode = true;

    this.clientService
      .getClientById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (client: Client) => {
          this.form.patchValue({
            name: client.name,
            lastname: client.lastname,
            email: client.email,
            dni: client.dni,
            // The API returns a Date timestamp; the date input needs its calendar part.
            dateOfBirth: client.dateOfBirth.slice(0, 10),
            phone: client.phone ?? '',
            companyId: client.companyId,
            responsibleUserId: client.responsibleUserId,
            status: client.status,
          });
          this.editingEnabled.set(client.enabled);
          this.relationsLoaded.set(true);
          this.loadCurrentCompanyOption();
          this.loadCurrentUserOption();
        },
        error: (error) => {
          if (error.status === 429) return;
          this.serverError.set('No se pudo cargar el cliente. Intentá de nuevo.');
        },
      });
  }

  hasCompanyOption(id: string | null): boolean {
    return this.companies().some((company) => company.id === id);
  }

  hasUserOption(id: string | null): boolean {
    return this.users().some((user) => user.id === id);
  }

  companyEligible(): boolean {
    if (this.isEditMode && !this.relationsLoaded()) return false;
    const id = this.form.controls.companyId.value;
    return id === null || this.companies().some((company) => company.id === id && company.enabled);
  }

  responsibleUserEligible(): boolean {
    if (this.isEditMode && !this.relationsLoaded()) return false;
    const id = this.form.controls.responsibleUserId.value;
    return this.users().some((user) => user.id === id && user.enabled);
  }

  private loadCurrentCompanyOption(): void {
    const id = this.form.controls.companyId.value;
    if (!this.companiesLoaded || !id || this.hasCompanyOption(id)) return;
    this.companyService
      .getCompanyById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (company) =>
          this.companies.update((options) =>
            options.some((option) => option.id === company.id) ? options : [...options, company]
          ),
        // Absence/denial is not evidence of enabled=false. Keep the visible, unverified ID.
        error: (error) => {
          if (error.status !== 429 && this.form.controls.companyId.value === id) {
            this.serverError.set(
              'No se pudo verificar la empresa actual. Elegí una habilitada o quitá explícitamente la empresa.'
            );
          }
        },
      });
  }

  private loadCurrentUserOption(): void {
    const id = this.form.controls.responsibleUserId.value;
    if (!this.usersLoaded || !id || this.hasUserOption(id)) return;
    this.userService
      .getUserById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) =>
          this.users.update((options) =>
            options.some((option) => option.id === user.id) ? options : [...options, user]
          ),
        error: (error) => {
          if (error.status !== 429 && this.form.controls.responsibleUserId.value === id) {
            this.serverError.set(
              'No se pudo verificar el responsable actual. Elegí un usuario habilitado.'
            );
          }
        },
      });
  }

  submit() {
    if (this.limits.remainingOperation(this.isEditMode ? 'clients/update' : 'clients/create'))
      return;
    this.serverError.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    if (!this.companyEligible() || !this.responsibleUserEligible()) {
      this.serverError.set(
        'Revisá las relaciones no disponibles: elegí opciones habilitadas o quitá explícitamente la empresa.'
      );
      return;
    }

    this.isCreating.set(true);
    const data = this.form.getRawValue();

    if (this.isEditMode && this.clientIdInput() !== null) {
      const clientData: UpdateClientRequest = {
        name: data.name,
        lastname: data.lastname,
        email: data.email,
        dni: data.dni,
        dateOfBirth: data.dateOfBirth,
        phone: data.phone,
        companyId: data.companyId,
        responsibleUserId: data.responsibleUserId!,
        status: data.status,
        enabled: this.editingEnabled(),
      };
      this.clientService
        .updateClient(this.clientIdInput()!, clientData)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.saved.emit();
            this.router.navigate(['/dashboard/clientes']);
            this.isCreating.set(false);
          },
          error: (err) => {
            this.isCreating.set(false);
            if (err.status === 429) return;
            this.serverError.set(this.parseServerError(err));
          },
        });

      return;
    }

    const clientData: CreateClientRequest = {
      name: data.name,
      lastname: data.lastname,
      email: data.email,
      dni: data.dni,
      dateOfBirth: data.dateOfBirth,
      phone: data.phone,
      companyId: data.companyId,
      responsibleUserId: data.responsibleUserId!,
    };
    this.clientService
      .createClient(clientData)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saved.emit();
          this.form.reset();
          this.isCreating.set(false);
        },
        error: (err) => {
          this.isCreating.set(false);
          if (err.status === 429) return;
          this.serverError.set(this.parseServerError(err));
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
    if (errors.email) {
      return 'El email ingresado ya está registrado. Usá uno diferente.';
    }
    if (errors.dni) {
      return 'El DNI ingresado ya está registrado. Verificá el número.';
    }
    const firstKey = Object.keys(errors)[0];
    if (firstKey) {
      return `Error en el campo "${firstKey}": ${errors[firstKey][0]}`;
    }
    return 'Ocurrió un error al guardar. Revisá los datos e intentá de nuevo.';
  }

  onCancel(): void {
    this.cancelled.emit();
    this.router.navigate(['/dashboard/clientes']);
  }
}
