import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment.development';
import { CreateTaskRequest, Task, UpdateTaskRequest } from '../../model/task.model';
import { PageResponse } from '../../model/page-response.model';

@Injectable({
  providedIn: 'root',
})
export class TaskService {
  private readonly baseUrl = `${environment.apiUrl}/tasks`;
  private http = inject(HttpClient);

  getTasks(page = 0, size = 10): Observable<PageResponse<Task>> {
    return this.http.get<PageResponse<Task>>(this.baseUrl, { params: { page, size } });
  }

  searchTasks(query: string, page = 0, size = 10): Observable<PageResponse<Task>> {
    return this.http.get<PageResponse<Task>>(`${this.baseUrl}/search`, {
      params: { query, page, size },
    });
  }

  getTaskById(id: string): Observable<Task> {
    return this.http.get<Task>(`${this.baseUrl}/${id}`);
  }

  createTask(taskData: CreateTaskRequest): Observable<Task> {
    return this.http.post<Task>(this.baseUrl, taskData);
  }

  updateTask(id: string, taskData: UpdateTaskRequest): Observable<Task> {
    return this.http.put<Task>(`${this.baseUrl}/${id}`, taskData);
  }

  deleteTask(id: string, hardDelete = false): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`, {
      params: { hardDelete },
    });
  }
}
