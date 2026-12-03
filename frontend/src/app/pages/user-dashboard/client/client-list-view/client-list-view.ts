import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ClientService } from '../../../../services/client/client-service';
import { Client } from '../../../../model/client.model';
import { CompanyService } from '../../../../services/company/company-service';
import { Company } from '../../../../model/company.model';
import { Modal } from '../../../../shared/modal/modal';
import { ClientForm } from '../client-form/client-form';
import { Toast } from '../../../../shared/toast/toast';
import { catchError, EMPTY, finalize, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { TableColumn } from '../../../../model/table-column.model';
import { DataTable } from '../../../../shared/data-table/data-table';
import { TableTemplateDirective } from '../../../../shared/data-table/table-template.directive';
import { HasRoleDirective } from '../../../../shared/directives/has-role.directive';
import { AuthService } from '../../../../services/auth/auth.service';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-client-list-view',
  imports: [
    FormsModule,
    Modal,
    ClientForm,
    Toast,
    DataTable,
    TableTemplateDirective,
    HasRoleDirective,
    DatePipe,
  ],
  templateUrl: './client-list-view.html',
  styleUrl: './client-list-view.css',
})
export class ClientListView implements OnInit {
  readonly limits = inject(RateLimitService);
  private clientService = inject(ClientService);
  private companyService = inject(CompanyService);
  private authService = inject(AuthService);

  clientList = signal<Client[]>([]);
  companies = signal<Company[]>([]);
  loadingClients = signal(false);
  searchTerm = signal<string>('');
  currentPage = signal(1);
  totalClients = signal(0);
  readonly pageSize = 10;
  private searchSubject = new Subject<{ term: string; page: number }>();
  private destroy$ = new Subject<void>();

  clientColumns = computed<TableColumn[]>(() => {
    const columns: TableColumn[] = [
      { key: 'fullName', label: 'Nombre y apellido' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Teléfono' },
      { key: 'companyId', label: 'Empresa' },
      { key: 'responsibleUsername', label: 'Responsable' },
      { key: 'status', label: 'Estado' },
    ];
    if (this.authService.isAdmin()) {
      columns.push({ key: 'enabled', label: 'Habilitado', align: 'end' });
    }
    columns.push({ key: 'actions', label: 'Acciones', align: 'end' });
    return columns;
  });

  isClientModalOpen = signal(false);
  selectedClientId = signal<string | null>(null);

  isDeleteModalOpen = signal(false);
  isHardDelete = signal(false);
  clientToDeleteId = signal<string | null>(null);

  isViewModalOpen = signal(false);
  selectedClient = signal<Client | null>(null);

  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error' | 'info'>('success');

  showToast(message: string, type: 'success' | 'error' | 'info') {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);
    setTimeout(() => this.toastOpen.set(false), 5000);
  }

  filteredClientList = computed(() =>
    this.authService.isAdmin()
      ? this.clientList()
      : this.clientList().filter((client) => client.enabled)
  );

  emptyMessage = computed(() =>
    this.authService.isAdmin()
      ? 'No se encontraron clientes.'
      : 'No se encontraron clientes activos.'
  );

  responsibleDisplayName(client: Client): string {
    const fullName = [client.responsibleName, client.responsibleLastname]
      .filter(Boolean)
      .join(' ')
      .trim();
    return fullName || client.responsibleUsername;
  }

  clientDisplayName(client: Client): string {
    return [client.name, client.lastname].filter(Boolean).join(' ');
  }

  companyDisplayName(client: Client): string {
    if (!client.companyId) {
      return 'Sin empresa';
    }

    return (
      this.companies().find((company) => company.id === client.companyId)?.name ??
      'Empresa no disponible'
    );
  }

  ngOnInit(): void {
    this.loadCompanies();
    this.searchSubject
      .pipe(
        switchMap(({ term, page }) =>
          timer(100).pipe(
            switchMap(() => {
              this.loadingClients.set(true);
              const request = term
                ? this.clientService.searchClients(term, page - 1, this.pageSize)
                : this.clientService.getClientList(page - 1, this.pageSize);
              return request.pipe(
                finalize(() => this.loadingClients.set(false)),
                catchError((error) => {
                  if (error.status === 429) return EMPTY;
                  console.error('No se pudo cargar la lista de clientes.');
                  this.showToast(
                    'No se pudo cargar la lista de clientes. Comuníquese con administración si el error persiste.',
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
        this.clientList.set(response.content);
        this.totalClients.set(response.totalElements);
      });
    this.loadClients('', 1);
  }

  private loadCompanies(): void {
    this.companyService
      .getCompanyOptions()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (companies) => this.companies.set(companies),
        error: (error) => {
          if (error.status !== 429)
            this.showToast('No se pudo cargar el nombre de las empresas.', 'error');
        },
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadClients(search = this.searchTerm(), page = this.currentPage()): void {
    if (this.limits.remainingOperation('clients/search')) return;
    const term = search.trim();
    this.searchTerm.set(term);
    this.currentPage.set(page);
    this.searchSubject.next({ term, page });
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.currentPage.set(1);
    this.searchTerm.set(input.value);
    this.loadClients(input.value, 1);
  }

  onPageChange(page: number): void {
    this.loadClients(this.searchTerm(), page);
  }

  openNewClient(): void {
    this.selectedClientId.set(null);
    this.isClientModalOpen.set(true);
  }

  closeClientModal(): void {
    this.isClientModalOpen.set(false);
    this.selectedClientId.set(null);
  }

  openEditClient(client: Client): void {
    this.selectedClientId.set(client.id);
    this.isClientModalOpen.set(true);
  }

  openViewClient(client: Client): void {
    this.selectedClient.set(client);
    this.isViewModalOpen.set(true);
  }

  closeViewClient() {
    this.isViewModalOpen.set(false);
    this.selectedClient.set(null);
  }

  handleClientSaved(): void {
    const wasEdited = this.selectedClientId() !== null;
    this.closeClientModal();
    this.showToast(
      wasEdited ? 'El cliente se actualizó exitosamente' : 'El cliente se registró exitosamente',
      'success'
    );
    this.loadClients();
  }

  confirmDeleteClient(id: string, hardDelete: boolean) {
    this.clientToDeleteId.set(id);
    this.isHardDelete.set(hardDelete);
    this.isDeleteModalOpen.set(true);
  }

  closeDeleteClient() {
    this.isDeleteModalOpen.set(false);
    this.clientToDeleteId.set(null);
  }

  deleteClient(): void {
    if (this.limits.remainingOperation('clients/delete')) return;
    const id = this.clientToDeleteId();
    if (id === null) return;
    this.clientService
      .deleteClient(id, this.isHardDelete())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.showToast('Cliente eliminado exitosamente', 'success');
          this.closeDeleteClient();
          this.loadClients();
        },
        error: (error) => {
          if (error.status === 429) return;
          this.showToast(`Error al eliminar cliente ${error.error?.message ?? ''}`, 'error');
        },
      });
  }

  handleClientError(message: string): void {
    this.showToast(message, 'error');
  }
}
