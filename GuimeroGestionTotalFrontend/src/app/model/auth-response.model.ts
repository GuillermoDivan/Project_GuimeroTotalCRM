export interface LoginResponse {
  access: string;
  refresh: string;
  role: string;
}

export interface RefreshResponse {
  access: string;
  refresh: string;
  role: string;
}

export interface MessageResponse {
  message: string;
}
