import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { Modal } from '../../../../shared/modal/modal';
import { FormsModule } from '@angular/forms';
import { UserService } from '../../../../services/users/user-service';
import { User } from '../../../../model/user.model';
import { Toast } from '../../../../shared/toast/toast';
import { UserForm } from '../user-form/user-form';
import { TableColumn } from '../../../../model/table-column.model';
import { DataTable } from '../../../../shared/data-table/data-table';
import { TableTemplateDirective } from '../../../../shared/data-table/table-template.directive';
import { catchError, EMPTY, finalize, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { HasRoleDirective } from '../../../../shared/directives/has-role.directive';
import { AuthService } from '../../../../services/auth/auth.service';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-users-view',
  imports: [
    CommonModule,
    Modal,
    FormsModule,
    Toast,
    UserForm,
    DataTable,
    TableTemplateDirective,
    HasRoleDirective,
  ],
  templateUrl: './users-view.html',
})
export class UsersView implements OnInit, OnDestroy {
  readonly limits = inject(RateLimitService);
  private UserService = inject(UserService);
  private authService = inject(AuthService);
  users = signal<User[]>([]);
  loadingUsers = signal(false);
  searchTerm = signal('');
  currentPage = signal(1);
  totalUsers = signal(0);
  readonly pageSize = 10;
  private searchSubject = new Subject<{ term: string; page: number }>();
  private destroy$ = new Subject<void>();

  userColumns = computed<TableColumn[]>(() => {
    const columns: TableColumn[] = [
      { key: 'full_name', label: 'Nombre' },
      { key: 'email', label: 'Email' },
      { key: 'role', label: 'Rol' },
    ];
    if (this.authService.isAdmin()) {
      columns.push({ key: 'enabled', label: 'Habilitado', align: 'end' });
    }
    columns.push({ key: 'actions', label: 'Acciones', align: 'end' });
    return columns;
  });

  isUserModalOpen = signal(false);
  selectedUserId = signal<string | null>(null);

  isDeleteModalOpen = signal(false);
  isHardDelete = signal(false);
  userToDeleteId = signal<string | null>(null);

  isViewModalOpen = signal(false);
  selectedUser = signal<User | null>(null);

  toastMessage = signal('');
  toastType = signal<'success' | 'error'>('success');
  toastOpen = signal(false);

  visibleUsers = computed(() =>
    this.authService.isAdmin() ? this.users() : this.users().filter((user) => user.enabled)
  );

  emptyMessage = computed(() =>
    this.authService.isAdmin()
      ? 'No se encontraron usuarios.'
      : 'No se encontraron usuarios activos.'
  );

  ngOnInit(): void {
    this.searchSubject
      .pipe(
        switchMap(({ term, page }) =>
          timer(100).pipe(
            switchMap(() => {
              this.loadingUsers.set(true);
              return this.UserService.getUserList(term || undefined, page - 1, this.pageSize).pipe(
                finalize(() => this.loadingUsers.set(false)),
                catchError((error) => {
                  if (error.status === 429) return EMPTY;
                  console.error('No se pudo cargar la lista de usuarios.');
                  this.showToast(
                    'No se pudo cargar la lista de usuarios. Comuníquese con administración si el error persiste.',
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
        this.users.set(response.content);
        this.totalUsers.set(response.totalElements);
      });
    this.loadUsers('', 1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadUsers(search = this.searchTerm(), page = this.currentPage()): void {
    if (this.limits.remainingOperation('users/search')) return;
    const term = search.trim();
    this.searchTerm.set(term);
    this.currentPage.set(page);
    this.searchSubject.next({ term, page });
  }

  newUser() {
    this.selectedUserId.set(null);
    this.isUserModalOpen.set(true);
  }

  editUser(user: User) {
    this.selectedUserId.set(user.id);
    this.isUserModalOpen.set(true);
  }

  closeUserModal() {
    this.isUserModalOpen.set(false);
    this.selectedUserId.set(null);
  }

  handleUserSaved(): void {
    const wasEdited = this.selectedUserId() !== null;
    this.closeUserModal();
    this.showToast(
      wasEdited ? 'Usuario actualizado exitosamente' : 'Usuario creado exitosamente',
      'success'
    );
    this.loadUsers();
  }

  handleUsererror(message: string): void {
    this.showToast(message, 'error');
  }

  onSearch(event: Event) {
    const input = event.target as HTMLInputElement;
    this.loadUsers(input.value, 1);
  }

  onPageChange(page: number): void {
    this.loadUsers(this.searchTerm(), page);
  }

  confirmDeleteUser(id: string, hardDelete: boolean) {
    this.userToDeleteId.set(id);
    this.isHardDelete.set(hardDelete);
    this.isDeleteModalOpen.set(true);
  }

  deleteUser() {
    if (this.limits.remainingOperation('users/delete')) return;
    const id = this.userToDeleteId();
    if (id === null) return;
    if (this.isHardDelete()) {
      this.UserService.hardDeleteUser(id)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: () => {
            this.showToast('Usuario eliminado exitosamente', 'success');
            this.closeDeleteModal();
            this.loadUsers();
          },
          error: (error) => {
            if (error.status === 429) return;
            console.error('No se pudo eliminar el usuario.');
            this.showToast('Error al eliminar usuario', 'error');
          },
        });
    } else {
      this.UserService.softDeleteUser(id)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: () => {
            this.showToast('Usuario ocultado exitosamente', 'success');
            this.closeDeleteModal();
            this.loadUsers();
          },
          error: (error) => {
            if (error.status === 429) return;
            console.error('No se pudo ocultar el usuario.');
            this.showToast('Error al ocultar usuario', 'error');
          },
        });
    }
  }

  closeDeleteModal() {
    this.isDeleteModalOpen.set(false);
    this.userToDeleteId.set(null);
  }

  viewUser(user: User) {
    this.selectedUser.set(user);
    this.isViewModalOpen.set(true);
  }

  closeViewModal() {
    this.isViewModalOpen.set(false);
    this.selectedUser.set(null);
  }

  closeModals() {
    this.closeUserModal();
    this.closeDeleteModal();
    this.closeViewModal();
  }

  showToast(message: string, type: 'success' | 'error') {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);
    setTimeout(() => this.toastOpen.set(false), 4000);
  }
}
