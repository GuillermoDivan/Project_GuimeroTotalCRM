import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment.development';
import { PageResponse } from '../../model/page-response.model';
import { Contact, CreateContactRequest } from '../../model/contact.model';

@Injectable({
  providedIn: 'root',
})
export class ContactService {
  private readonly baseUrl = `${environment.apiUrl}/contact-message`;
  private http = inject(HttpClient);

  createContact(data: CreateContactRequest): Observable<Contact> {
    return this.http.post<Contact>(this.baseUrl, data);
  }

  getContactList(page = 0, size = 10): Observable<PageResponse<Contact>> {
    return this.http.get<PageResponse<Contact>>(this.baseUrl, {
      params: { page, size },
    });
  }

  searchContacts(
    query: string,
    page = 0,
    size = 10
  ): Observable<PageResponse<Contact>> {
    return this.http.get<PageResponse<Contact>>(`${this.baseUrl}/search`, {
      params: { query, page, size },
    });
  }

  getContactById(id: string): Observable<Contact> {
    return this.http.get<Contact>(`${this.baseUrl}/${id}`);
  }
}
