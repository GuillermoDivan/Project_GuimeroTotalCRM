import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { CreateUserRequest, UpdateUserRequest, User } from '../../model/user.model';
import { PageResponse } from '../../model/page-response.model';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment.development';

@Injectable({
  providedIn: 'root',
})
export class UserService {
  private readonly baseUrl = `${environment.apiUrl}/users`;

  constructor(private http: HttpClient) {}

  public createUser(data: CreateUserRequest): Observable<User> {
    return this.http.post<User>(this.baseUrl, data);
  }

  public getUserList(search?: string, page = 0, size = 10): Observable<PageResponse<User>> {
    if (search?.trim()) {
      return this.http.get<PageResponse<User>>(`${this.baseUrl}/search`, {
        params: { query: search.trim(), page, size },
      });
    }
    return this.http.get<PageResponse<User>>(this.baseUrl, { params: { page, size } });
  }

  public getUserOptions(): Observable<User[]> {
    return this.getUserList(undefined, 0, 1000).pipe(map((response) => response.content));
  }

  public getUserById(id: string): Observable<User> {
    return this.http.get<User>(`${this.baseUrl}/${id}`);
  }

  public updateUser(id: string, data: UpdateUserRequest): Observable<User> {
    return this.http.put<User>(`${this.baseUrl}/${id}`, data);
  }

  public softDeleteUser(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }

  public hardDeleteUser(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`, {
      params: { hardDelete: true },
    });
  }
}
