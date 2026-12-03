import { Component, DestroyRef, inject, signal, input, output, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { CommonModule } from '@angular/common';
import { TaskService } from '../../../../services/task/task-service';
import { UserService } from '../../../../services/users/user-service';
import { ClientService } from '../../../../services/client/client-service';
import { User } from '../../../../model/user.model';
import { Client } from '../../../../model/client.model';
import {
  CreateTaskRequest,
  Task,
  TaskStatus,
  UpdateTaskRequest,
} from '../../../../model/task.model';
import { notBlankValidator } from '../../../../validators/not-blank.validator';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-task-form',
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './tasks-form.html',
  styleUrl: './tasks-form.css',
})
export class TasksForm implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly limits = inject(RateLimitService);
  private fb = inject(FormBuilder);
  private taskService = inject(TaskService);
  private userService = inject(UserService);
  private clientService = inject(ClientService);

  taskIdInput = input<string | null>(null);

  saved = output();
  error = output<string>();
  canceled = output();

  isCreating = signal(false);
  serverError = signal('');
  editingEnabled = signal(true);

  users = signal<User[]>([]);
  clients = signal<Client[]>([]);
  private usersLoaded = false;
  private clientsLoaded = false;
  private readonly relationsLoaded = signal(false);

  form = this.fb.nonNullable.group({
    title: ['', [Validators.required, notBlankValidator, Validators.maxLength(100)]],
    description: ['', [Validators.required, notBlankValidator]],
    dueDate: ['', [Validators.required, this.conditionalMinDateValidator()]],
    status: ['PENDING' as TaskStatus, Validators.required],
    assignedUserId: ['', Validators.required],
    clientId: ['', Validators.required],
  });

  private conditionalMinDateValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const dueDate = control.value;
      if (!dueDate) {
        return null;
      }

      const status = this.taskIdInput() ? this.form?.controls.status.value : 'PENDING';
      const requiresFutureDate = status === 'PENDING' || status === 'IN_PROGRESS';
      if (!requiresFutureDate) {
        return null;
      }

      // LocalDate has no offset: do not parse YYYY-MM-DD as UTC and shift its day.
      const selectedDate = new Date(`${dueDate}T00:00:00`);
      selectedDate.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return selectedDate < today ? { minDate: true } : null;
    };
  }

  ngOnInit(): void {
    this.loadUsers();
    this.loadClients();
    this.form.controls.status.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.form.controls.dueDate.updateValueAndValidity();
      });

    const taskId = this.taskIdInput();
    if (taskId !== null) {
      this.loadTask(taskId);
    }
  }

  loadUsers(): void {
    this.userService
      .getUserOptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data: User[]) => {
          this.users.set(data);
          this.usersLoaded = true;
          this.loadCurrentUserOption();
        },
        error: (error) => {
          if (error.status !== 429)
            this.serverError.set('No se pudieron cargar los usuarios disponibles.');
        },
      });
  }

  loadClients(): void {
    this.clientService
      .getClientOptions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data: Client[]) => {
          this.clients.set(data);
          this.clientsLoaded = true;
          this.loadCurrentClientOption();
        },
        error: (error) => {
          if (error.status !== 429)
            this.serverError.set('No se pudieron cargar los clientes disponibles.');
        },
      });
  }

  loadTask(id: string): void {
    this.taskService
      .getTaskById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (task: Task) => {
          this.form.patchValue({
            title: task.title,
            description: task.description,
            dueDate: task.dueDate,
            status: task.status,
            assignedUserId: task.assignedUserId,
            clientId: task.clientId,
          });
          this.editingEnabled.set(task.enabled);
          this.relationsLoaded.set(true);
          this.form.controls.dueDate.updateValueAndValidity();
          this.loadCurrentUserOption();
          this.loadCurrentClientOption();
        },
        error: (error) => {
          if (error.status === 429) return;
          this.serverError.set('No se pudo cargar la tarea. Intentá de nuevo.');
        },
      });
  }

  hasUserOption(id: string): boolean {
    return this.users().some((user) => user.id === id);
  }

  hasClientOption(id: string): boolean {
    return this.clients().some((client) => client.id === id);
  }

  assignedUserEligible(): boolean {
    if (this.taskIdInput() !== null && !this.relationsLoaded()) return false;
    const id = this.form.controls.assignedUserId.value;
    return this.users().some((user) => user.id === id && user.enabled);
  }

  clientEligible(): boolean {
    if (this.taskIdInput() !== null && !this.relationsLoaded()) return false;
    const id = this.form.controls.clientId.value;
    return this.clients().some((client) => client.id === id && client.enabled);
  }

  private loadCurrentUserOption(): void {
    const id = this.form.controls.assignedUserId.value;
    if (!this.usersLoaded || !id || this.hasUserOption(id)) return;
    this.userService
      .getUserById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (user) =>
          this.users.update((options) =>
            options.some((option) => option.id === user.id) ? options : [...options, user]
          ),
        // A denied lookup leaves the current ID visible, but does not prove it is disabled.
        error: (error) => {
          if (error.status !== 429 && this.form.controls.assignedUserId.value === id) {
            this.serverError.set(
              'No se pudo verificar el usuario asignado actual. Elegí un usuario habilitado.'
            );
          }
        },
      });
  }

  private loadCurrentClientOption(): void {
    const id = this.form.controls.clientId.value;
    if (!this.clientsLoaded || !id || this.hasClientOption(id)) return;
    this.clientService
      .getClientById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (client) =>
          this.clients.update((options) =>
            options.some((option) => option.id === client.id) ? options : [...options, client]
          ),
        error: (error) => {
          if (error.status !== 429 && this.form.controls.clientId.value === id) {
            this.serverError.set(
              'No se pudo verificar el cliente actual. Elegí un cliente habilitado.'
            );
          }
        },
      });
  }

  saveTask(): void {
    if (this.limits.remainingOperation(this.taskIdInput() ? 'tasks/update' : 'tasks/create'))
      return;
    this.serverError.set('');

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    if (!this.assignedUserEligible() || !this.clientEligible()) {
      this.serverError.set(
        'Revisá las relaciones no disponibles: elegí un usuario y un cliente habilitados.'
      );
      return;
    }

    this.isCreating.set(true);
    const data = this.form.getRawValue();
    const createData: CreateTaskRequest = {
      title: data.title,
      description: data.description,
      dueDate: data.dueDate,
      clientId: data.clientId,
      assignedUserId: data.assignedUserId,
    };
    const taskId = this.taskIdInput();

    if (taskId !== null) {
      const updateData: UpdateTaskRequest = {
        ...createData,
        status: data.status,
        enabled: this.editingEnabled(),
      };
      this.taskService
        .updateTask(taskId, updateData)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.saved.emit();
            this.isCreating.set(false);
          },
          error: (error) => {
            if (error.status === 429) {
              this.isCreating.set(false);
              return;
            }
            this.serverError.set(
              'No se pudo actualizar la tarea. Verificá los datos e intentá de nuevo.'
            );
            this.isCreating.set(false);
          },
        });
      return;
    }

    this.taskService
      .createTask(createData)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saved.emit();
          this.form.reset({
            title: '',
            description: '',
            dueDate: '',
            status: 'PENDING',
            assignedUserId: '',
            clientId: '',
          });
          this.isCreating.set(false);
        },
        error: (error) => {
          if (error.status === 429) {
            this.isCreating.set(false);
            return;
          }
          this.serverError.set('No se pudo crear la tarea. Verificá los datos e intentá de nuevo.');
          this.isCreating.set(false);
        },
      });
  }

  onCancel(): void {
    this.canceled.emit();
  }
}
