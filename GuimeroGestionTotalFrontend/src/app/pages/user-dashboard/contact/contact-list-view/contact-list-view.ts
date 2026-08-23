import { CommonModule, DatePipe } from '@angular/common';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { ContactService } from '../../../../services/contact/contact-service';
import { Contact } from '../../../../model/contact.model';
import { Modal } from '../../../../shared/modal/modal';
import { Toast } from '../../../../shared/toast/toast';
import { DataTable } from '../../../../shared/data-table/data-table';
import { TableColumn } from '../../../../model/table-column.model';
import { TableTemplateDirective } from '../../../../shared/data-table/table-template.directive';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  finalize,
  Subject,
  switchMap,
  takeUntil,
} from 'rxjs';

@Component({
  selector: 'app-contact-list-view',
  imports: [
    CommonModule,
    DatePipe,
    Modal,
    Toast,
    DataTable,
    TableTemplateDirective,
  ],
  templateUrl: './contact-list-view.html',
  styleUrl: './contact-list-view.css',
})
export class ContactListView implements OnInit, OnDestroy {
  private contactService = inject(ContactService);

  contacts = signal<Contact[]>([]);
  loadingContacts = signal(false);
  searchTerm = signal('');
  currentPage = signal(1);
  totalContacts = signal(0);
  readonly pageSize = 10;

  private searchSubject = new Subject<{ term: string; page: number }>();
  private destroy$ = new Subject<void>();

  contactColumns: TableColumn[] = [
    { key: 'subject', label: 'Asunto' },
    { key: 'name', label: 'Nombre' },
    { key: 'email', label: 'Email' },
    { key: 'company', label: 'Empresa' },
    { key: 'createdAt', label: 'Recibido' },
    { key: 'actions', label: 'Acciones', align: 'end' },
  ];

  isViewModalOpen = signal(false);
  selectedContact = signal<Contact | null>(null);

  toastOpen = signal(false);
  toastMessage = signal('');
  toastType = signal<'success' | 'error' | 'info'>('success');

  ngOnInit(): void {
    this.searchSubject
      .pipe(
        debounceTime(250),
        distinctUntilChanged(
          (previous, current) =>
            previous.term === current.term && previous.page === current.page
        ),
        switchMap(({ term, page }) => {
          this.loadingContacts.set(true);
          const request = term
            ? this.contactService.searchContacts(term, page - 1, this.pageSize)
            : this.contactService.getContactList(page - 1, this.pageSize);

          return request.pipe(
            finalize(() => this.loadingContacts.set(false)),
            catchError((error) => {
              console.error(error);
              this.showToast(
                'No se pudieron cargar los mensajes de contacto.',
                'error'
              );
              return EMPTY;
            })
          );
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((response) => {
        this.contacts.set(response.content);
        this.totalContacts.set(response.totalElements);
      });

    this.loadContacts('', 1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadContacts(search = this.searchTerm(), page = this.currentPage()): void {
    const term = search.trim();
    this.searchTerm.set(term);
    this.currentPage.set(page);
    this.searchSubject.next({ term, page });
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.loadContacts(input.value, 1);
  }

  onPageChange(page: number): void {
    this.loadContacts(this.searchTerm(), page);
  }

  viewContact(contact: Contact): void {
    this.selectedContact.set(contact);
    this.isViewModalOpen.set(true);
  }

  closeViewModal(): void {
    this.isViewModalOpen.set(false);
    this.selectedContact.set(null);
  }

  showToast(
    message: string,
    type: 'success' | 'error' | 'info'
  ): void {
    this.toastMessage.set(message);
    this.toastType.set(type);
    this.toastOpen.set(true);
    setTimeout(() => this.toastOpen.set(false), 4000);
  }
}
