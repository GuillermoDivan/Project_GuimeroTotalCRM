export interface ApiError {
  status: number;
  code: string;
  message: string;
  errors: Record<string, string[]>;
}
