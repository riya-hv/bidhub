
export type UserRole = "ADMIN" | "BIDDER";

export interface User {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
} 
//never send password_hash to the client, only send public user data
export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}
