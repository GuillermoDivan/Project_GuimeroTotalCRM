import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CompanyService } from '../../../../services/company/company-service';
import { catchError, EMPTY, finalize, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { Company } from '../../../../model/company.model';
import { CompanyForm } from '../company-form/company-form';
import { Toast } from '../../../../shared/toast/toast';
import { Modal } from '../../../../shared/modal/modal';
import { CommonModule } from '@angular/common';
import { TableColumn } from '../../../../model/table-column.model';
import { DataTable } from '../../../../shared/data-table/data-table';
import { TableTemplateDirective } from '../../../../shared/data-table/table-template.directive';
import { DatePipe } from '@angular/common';
import { HasRoleDirective } from '../../../../shared/directives/has-role.directive';
import { AuthService } from '../../../../services/auth/auth.service';
import { RateLimitService } from '../../../../services/rate-limit.service';

@Component({
  selector: 'app-company-list-view',
  imports: [
    CommonModule,
    Modal,
    FormsModule,
    Toast,
    CompanyForm,
    DataTable,
    TableTemplateDirective,
    DatePipe,
    HasRoleDirective,
  ],
  templateUrl: './company-list-view.html',
  styleUrl: './company-list-view.css',
})
export class CompanyListView implements OnInit, OnDestroy {
  readonly limits = inject(RateLimitService);
  private companyService = inject(CompanyService);
  private authService = inject(AuthService);

  companyList = signal<Company[]>([]);
  loadingCompanies = signal(false);
  searchTerm = signal<string>('');
  currentPage = signal(1);
  totalCompanies = signal(0);
  readonly pageSize = 10;
  private searchSubject = new Subject<{ term: string; page: number }>();
  private destroy$ = new Subject<void>();

  companyColumns = computed<TableColumn[]>(() => {
    const columns: TableColumn[] = [
      { key: 'name', label: 'Nombre' },
      { key: 'cuit', label: 'CUIT' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Teléfono' },
    ];
    if (this.authService.isAdmin()) {
      columns.push({ key: 'enabled', label: 'Habilitada', align: 'end' });
    }
    columns.push({ key: 'actions', label: 'Acciones', align: 'end' });
    return columns;
  });

  isCompanyModalOpen = signal(false);
  selectedCompanyId = signal<string | null>(null);

  isDeleteModalOpen = signal(false);
  isHardDelete = signal(false);
  companyToDeleteId = signal<string | null>(null);

  isViewModalOpen = signal(false);
  selectedCompany = signal<Company | null>(null);

  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error'>('success');

  showToast(message: string, type: 'success' | 'error') {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);
    setTimeout(() => this.toastOpen.set(false), 5000);
  }

  filteredCompanyList = computed(() =>
    this.authService.isAdmin()
      ? this.companyList()
      : this.companyList().filter((company) => company.enabled)
  );

  emptyMessage = computed(() =>
    this.authService.isAdmin()
      ? 'No se encontraron empresas.'
      : 'No se encontraron empresas activas.'
  );

  ngOnInit(): void {
    this.searchSubject
      .pipe(
        switchMap(({ term, page }) =>
          timer(100).pipe(
            switchMap(() => {
              this.loadingCompanies.set(true);
              const request = term
                ? this.companyService.searchCompanies(term, page - 1, this.pageSize)
                : this.companyService.getCompanyList(page - 1, this.pageSize);
              return request.pipe(
                finalize(() => this.loadingCompanies.set(false)),
                catchError((error) => {
                  if (error.status === 429) return EMPTY;
                  console.error('No se pudo cargar la lista de empresas.');
                  this.showToast(
                    'No se pudo cargar la lista de empresas. Comuníquese con administración si el error persiste.',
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
        this.companyList.set(response.content);
        this.totalCompanies.set(response.totalElements);
      });
    this.loadCompanies('', 1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadCompanies(search = this.searchTerm(), page = this.currentPage()): void {
    if (this.limits.remainingOperation('companies/search')) return;
    const term = search.trim();
    this.searchTerm.set(term);
    this.currentPage.set(page);
    this.searchSubject.next({ term, page });
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.loadCompanies(input.value, 1);
  }

  onPageChange(page: number): void {
    this.loadCompanies(this.searchTerm(), page);
  }

  openNewCompany() {
    this.selectedCompanyId.set(null);
    this.isCompanyModalOpen.set(true);
  }

  closeCompanyModal() {
    this.isCompanyModalOpen.set(false);
    this.selectedCompanyId.set(null);
  }

  openEditCompany(company: Company): void {
    this.selectedCompanyId.set(company.id);
    this.isCompanyModalOpen.set(true);
  }

  openViewCompany(Company: Company): void {
    this.selectedCompany.set(Company);
    this.isViewModalOpen.set(true);
  }

  closeViewCompany() {
    this.isViewModalOpen.set(false);
    this.selectedCompany.set(null);
  }

  handleCompanySaved(): void {
    const wasEdited = this.selectedCompanyId() !== null;
    this.closeCompanyModal();
    this.showToast(
      wasEdited ? 'Empresa actualizada exitosamente' : 'Empresa creada exitosamente',
      'success'
    );
    this.loadCompanies();
  }

  confirmDeleteCompany(id: string, hardDelete: boolean) {
    this.companyToDeleteId.set(id);
    this.isHardDelete.set(hardDelete);
    this.isDeleteModalOpen.set(true);
  }

  closeDeleteCompany() {
    this.isDeleteModalOpen.set(false);
    this.companyToDeleteId.set(null);
  }

  deleteCompany(): void {
    if (this.limits.remainingOperation('companies/delete')) return;
    const id = this.companyToDeleteId();
    if (id === null) return;
    this.companyService
      .deleteCompany(id, this.isHardDelete())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.companyList.update((companies) => companies.filter((company) => company.id !== id));
          this.showToast('Empresa eliminada exitosamente', 'success');
          this.closeDeleteCompany();
          this.loadCompanies();
        },
        error: (error) => {
          if (error.status === 429) return;
          this.showToast(
            'No se pudo eliminar la empresa. Comuníquese con administración si el error persiste.' +
              error.error?.message,
            'error'
          );
        },
      });
  }

  handleCompanyError(message: string): void {
    this.showToast(message, 'error');
  }
}
