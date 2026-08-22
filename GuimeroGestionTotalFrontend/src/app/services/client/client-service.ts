import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Client, CreateClientRequest, UpdateClientRequest } from '../../model/client.model';
import { PageResponse } from '../../model/page-response.model';
import { environment } from '../../../environments/environment.development';
import { map, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class ClientService {
  private readonly baseUrl = `${environment.apiUrl}/clients`;
  private http = inject(HttpClient);

  public createClient(clientData: CreateClientRequest): Observable<Client> {
    return this.http.post<Client>(this.baseUrl, clientData);
  }

  public getClientList(page = 0, size = 10): Observable<PageResponse<Client>> {
    return this.http.get<PageResponse<Client>>(this.baseUrl, { params: { page, size } });
  }

  public searchClients(query: string, page = 0, size = 10): Observable<PageResponse<Client>> {
    return this.http.get<PageResponse<Client>>(`${this.baseUrl}/search`, {
      params: { query, page, size },
    });
  }

  public getClientOptions(): Observable<Client[]> {
    return this.getClientList(0, 1000).pipe(map((response) => response.content));
  }

  public getClientById(id: string): Observable<Client> {
    return this.http.get<Client>(`${this.baseUrl}/${id}`);
  }

  public updateClient(id: string, clientData: UpdateClientRequest): Observable<Client> {
    return this.http.put<Client>(`${this.baseUrl}/${id}`, clientData);
  }

  public deleteClient(id: string, hardDelete = false): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`, {
      params: { hardDelete },
    });
  }
}
