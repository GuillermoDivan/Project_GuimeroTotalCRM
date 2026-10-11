export type ClientStatus = 'LEAD' | 'ACTIVE' | 'CLOSED';

export interface Client {
    id: string;
    name: string;
    lastname: string;
    email: string;
    dni: string;
    dateOfBirth: string;
    phone: string;
    status: ClientStatus;
    enabled: boolean;
    createdAt: string;
    updatedAt: string;
    companyId: string | null;
    responsibleUserId: string;
    responsibleUsername: string;
    responsibleName: string;
    responsibleLastname: string;
}

export interface ClientDetail {
  id: string;
  name: string;
  lastname: string;
  email: string;
  dni: string;
  dateOfBirth: string;
  phone: string;
  status: ClientStatus;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  companyId: string | null;
  responsibleUserId: string;
  responsibleUsername: string;
  responsibleName: string;
  responsibleLastname: string;
}

export interface CreateClientRequest {
    name: string;
    lastname: string;
    email: string;
    dni: string;
    dateOfBirth: string;
    phone: string;
    companyId: string | null;
    responsibleUserId: string;
}

export interface UpdateClientRequest extends CreateClientRequest {
    status: ClientStatus | null;
    enabled: boolean;
}
