export interface Contact {
  id: string;
  name: string;
  email: string;
  company: string | null;
  subject: string;
  message: string;
  createdAt: string;
}

export interface CreateContactRequest {
  name: string;
  email: string;
  company?: string;
  subject: string;
  message: string;
}
