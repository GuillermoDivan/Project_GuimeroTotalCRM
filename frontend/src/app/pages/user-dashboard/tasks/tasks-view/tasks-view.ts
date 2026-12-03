import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { Modal } from '../../../../shared/modal/modal';
import { FormsModule } from '@angular/forms';
import { TableColumn } from '../../../../model/table-column.model';
import { Toast } from '../../../../shared/toast/toast';
import { TaskService } from '../../../../services/task/task-service';
import { Task } from '../../../../model/task.model';
import { TasksForm } from '../tasks-form/tasks-form';
import { DataTable } from '../../../../shared/data-table/data-table';
import { TableTemplateDirective } from '../../../../shared/data-table/table-template.directive';
import { catchError, EMPTY, finalize, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { HasRoleDirective } from '../../../../shared/directives/has-role.directive';
import { AuthService } from '../../../../services/auth/auth.service';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-tasks-view',
  imports: [
    CommonModule,
    Modal,
    FormsModule,
    Toast,
    TasksForm,
    DataTable,
    TableTemplateDirective,
    HasRoleDirective,
  ],
  templateUrl: './tasks-view.html',
})
export class TasksView implements OnInit, OnDestroy {
  readonly limits = inject(RateLimitService);
  private taskService = inject(TaskService);
  private authService = inject(AuthService);

  tasks = signal<Task[]>([]);
  loadingTasks = signal(false);
  searchTerm = signal('');
  currentPage = signal(1);
  totalTasks = signal(0);
  readonly pageSize = 10;
  private searchSubject = new Subject<{ term: string; page: number }>();
  private destroy$ = new Subject<void>();

  taskColumns = computed<TableColumn[]>(() => {
    const columns: TableColumn[] = [
      { key: 'title', label: 'Título' },
      { key: 'clientName', label: 'Cliente' },
      { key: 'companyName', label: 'Empresa' },
      { key: 'status', label: 'Estado' },
      { key: 'dueDate', label: 'Fecha límite' },
    ];
    if (this.authService.isAdmin()) {
      columns.push({ key: 'enabled', label: 'Habilitada', align: 'end' });
    }
    columns.push({ key: 'actions', label: 'Acciones', align: 'end' });
    return columns;
  });

  isTaskModalOpen = signal(false);
  selectedTaskId = signal<string | null>(null);

  isDeleteModalOpen = signal(false);
  isHardDelete = signal(false);
  taskToDeleteId = signal<string | null>(null);

  isViewModalOpen = signal(false);
  selectedTask = signal<Task | null>(null);

  toastMessage = signal('');
  toastType = signal<'success' | 'error'>('success');
  toastOpen = signal(false);

  visibleTasks = computed(() =>
    this.authService.isAdmin() ? this.tasks() : this.tasks().filter((task) => task.enabled)
  );

  emptyMessage = computed(() =>
    this.authService.isAdmin() ? 'No se encontraron tareas.' : 'No se encontraron tareas activas.'
  );

  ngOnInit(): void {
    this.searchSubject
      .pipe(
        switchMap(({ term, page }) =>
          timer(100).pipe(
            switchMap(() => {
              this.loadingTasks.set(true);
              const request = term
                ? this.taskService.searchTasks(term, page - 1, this.pageSize)
                : this.taskService.getTasks(page - 1, this.pageSize);
              return request.pipe(
                finalize(() => this.loadingTasks.set(false)),
                catchError((error) => {
                  if (error.status === 429) return EMPTY;
                  console.error('No se pudo cargar la lista de tareas.');
                  this.showToast(
                    'No se pudo cargar la lista de tareas. Comuníquese con administración si el error persiste.',
                    'error'
                  );
                  return EMPTY;
                })
              );
            })
          )
        ),
        takeUntil(this.destroy$)
      )
      .subscribe((response) => {
        this.tasks.set(response.content);
        this.totalTasks.set(response.totalElements);
      });
    this.loadTasks('', 1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadTasks(search = this.searchTerm(), page = this.currentPage()): void {
    if (this.limits.remainingOperation('tasks/search')) return;
    const term = search.trim();
    this.searchTerm.set(term);
    this.currentPage.set(page);
    this.searchSubject.next({ term, page });
  }

  newTask(): void {
    this.selectedTaskId.set(null);
    this.isTaskModalOpen.set(true);
  }

  editTask(task: Task): void {
    this.selectedTaskId.set(task.id);
    this.isTaskModalOpen.set(true);
  }

  closeTaskModal(): void {
    this.isTaskModalOpen.set(false);
    this.selectedTaskId.set(null);
  }

  handleTaskSaved(): void {
    const wasEdited = this.selectedTaskId() !== null;

    this.closeTaskModal();

    this.showToast(
      wasEdited ? 'Tarea actualizada exitosamente' : 'Tarea creada exitosamente',
      'success'
    );

    this.loadTasks();
  }

  handleTaskError(message: string): void {
    this.showToast(message, 'error');
  }

  onSearch(event: Event) {
    const input = event.target as HTMLInputElement;
    this.loadTasks(input.value, 1);
  }

  onPageChange(page: number): void {
    this.loadTasks(this.searchTerm(), page);
  }

  confirmDeleteTask(id: string, hardDelete: boolean): void {
    this.taskToDeleteId.set(id);
    this.isHardDelete.set(hardDelete);
    this.isDeleteModalOpen.set(true);
  }

  deleteTask(): void {
    if (this.limits.remainingOperation('tasks/delete')) return;
    const id = this.taskToDeleteId();

    if (id === null) return;

    this.taskService
      .deleteTask(id, this.isHardDelete())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.showToast('Tarea eliminada exitosamente', 'success');

          this.closeDeleteModal();
          this.loadTasks();
        },
        error: (error) => {
          if (error.status === 429) return;
          this.showToast(`Error al eliminar tarea ${error.error?.message ?? ''}`, 'error');
        },
      });
  }

  closeDeleteModal(): void {
    this.isDeleteModalOpen.set(false);
    this.taskToDeleteId.set(null);
  }

  viewTask(task: Task): void {
    this.selectedTask.set(task);
    this.isViewModalOpen.set(true);
  }

  closeViewModal(): void {
    this.isViewModalOpen.set(false);
    this.selectedTask.set(null);
  }

  closeModals(): void {
    this.closeTaskModal();
    this.closeDeleteModal();
    this.closeViewModal();
  }

  showToast(message: string, type: 'success' | 'error'): void {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);

    setTimeout(() => {
      this.toastOpen.set(false);
    }, 4000);
  }
}
