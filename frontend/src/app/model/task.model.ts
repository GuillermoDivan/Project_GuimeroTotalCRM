export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';

export interface Task {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  status: TaskStatus;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  clientId: string;
  clientName: string;
  companyName: string | null;
  assignedUserId: string;
  assignedUserName: string;
}

export interface CreateTaskRequest {
  title: string;
  description: string;
  dueDate: string;
  clientId: string;
  assignedUserId: string;
}

export interface UpdateTaskRequest extends CreateTaskRequest {
  status: TaskStatus;
  enabled: boolean;
}
