export interface Company {
  id: string;
  name: string;
  cuit: string;
  phone: string | null;
  email: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCompanyRequest {
  name: string;
  cuit: string;
  email: string;
  phone?: string;
}

export interface UpdateCompanyRequest {
  name?: string;
  cuit?: string;
  email?: string;
  phone?: string;
  enabled?: boolean;
}
