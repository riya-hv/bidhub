//his file is responsible ONLY for communicating with PostgreSQL.
import { pool } from "../../config/db.js";
import type { User } from "./auth.types.js";

export const authRepository = {
  async findByEmail(email: string): Promise<User | null> {
    const result = await pool.query<User>(
      `SELECT id, name, email, password_hash, role
       FROM users
       WHERE email = $1`,
      [email]
    );

    return result.rows[0] ?? null;
  },

  async createUser(
    name: string,
    email: string,
    passwordHash: string
  ): Promise<User> {
    const result = await pool.query<User>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'BIDDER') 
       RETURNING id, name, email, password_hash, role`,
      [name, email, passwordHash]
    );
    
    // registration always creates a BIDDER. Users cannot make themselves admins by sending "role": "ADMIN"

    const user = result.rows[0];
if (!user) {
  throw new Error("User insert returned no row");
}
return user;
  },
};
