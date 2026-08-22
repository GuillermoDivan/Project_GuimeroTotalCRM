export type UserRole = 'ADMIN' | 'USER';

export interface User {
    id: string;
    name: string;
    lastname: string;
    username: string;
    email: string;
    role: UserRole;
    enabled: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface CreateUserRequest {
    username: string;
    password?: string;
    name: string;
    lastname: string;
    email: string;
    role?: UserRole;
}

export interface UpdateUserRequest {
    username: string;
    name: string;
    lastname: string;
    email: string;
    password?: string;
    role: UserRole | null;
    enabled: boolean;
}
