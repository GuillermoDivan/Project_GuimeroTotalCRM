import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { Company, CreateCompanyRequest, UpdateCompanyRequest } from '../../model/company.model';
import { PageResponse } from '../../model/page-response.model';
import { environment } from '../../../environments/environment.development';

@Injectable({
  providedIn: 'root',
})
export class CompanyService {
  private readonly baseUrl = `${environment.apiUrl}/companies`;
  private http = inject(HttpClient);

  getCompanyList(page = 0, size = 10): Observable<PageResponse<Company>> {
    return this.http.get<PageResponse<Company>>(this.baseUrl, { params: { page, size } });
  }

  searchCompanies(query: string, page = 0, size = 10): Observable<PageResponse<Company>> {
    return this.http.get<PageResponse<Company>>(`${this.baseUrl}/search`, {
      params: { query, page, size },
    });
  }

  getCompanyOptions(): Observable<Company[]> {
    return this.getCompanyList(0, 1000).pipe(map((response) => response.content));
  }

  getCompanyById(id: string): Observable<Company> {
    return this.http.get<Company>(`${this.baseUrl}/${id}`);
  }

  createCompany(company: CreateCompanyRequest): Observable<Company> {
    return this.http.post<Company>(this.baseUrl, company);
  }

  updateCompany(id: string, company: UpdateCompanyRequest): Observable<Company> {
    return this.http.put<Company>(`${this.baseUrl}/${id}`, company);
  }

  deleteCompany(id: string, hardDelete = false): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`, {
      params: { hardDelete },
    });
  }
}
