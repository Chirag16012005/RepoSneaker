import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import { hashPassword, verifyPassword } from "../common/crypto.util";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  private signToken(user: { id: string; email: string; name: string }): string {
    const secret = this.configService.get("JWT_SECRET", { infer: true });
    const expiresIn = this.configService.get("JWT_EXPIRES_IN", { infer: true });
    return jwt.sign({ sub: user.id, email: user.email, name: user.name }, secret, {
      expiresIn: expiresIn as jwt.SignOptions["expiresIn"],
    });
  }

  async register(input: { email: string; name: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    if (!email || !name || input.password.length < 8) {
      throw new BadRequestException("Valid email, name, and password (min 8 chars) are required");
    }

    const pool = this.dbService.getPool();
    const existing = await pool.query<{ id: string }>(
      "SELECT id::text FROM users WHERE email = $1 LIMIT 1",
      [email],
    );
    if (existing.rows.length > 0) {
      throw new ConflictException("An account with this email already exists");
    }

    const passwordHash = hashPassword(input.password);
    const created = await pool.query<{ id: string; email: string; name: string; created_at: Date }>(
      `
      INSERT INTO users (email, name, password_hash)
      VALUES ($1, $2, $3)
      RETURNING id::text, email, name, created_at
      `,
      [email, name, passwordHash],
    );
    const row = created.rows[0]!;
    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at.toISOString(),
    };
    return { token: this.signToken(user), user };
  }

  async login(input: { email: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const pool = this.dbService.getPool();
    const found = await pool.query<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      created_at: Date;
    }>(
      `
      SELECT id::text, email, name, password_hash, created_at
      FROM users
      WHERE email = $1
      LIMIT 1
      `,
      [email],
    );
    const row = found.rows[0];
    if (!row || !verifyPassword(input.password, row.password_hash)) {
      throw new UnauthorizedException("Invalid email or password");
    }
    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at.toISOString(),
    };
    return { token: this.signToken(user), user };
  }

  async getProfile(userId: string) {
    const pool = this.dbService.getPool();
    const found = await pool.query<{ id: string; email: string; name: string; created_at: Date }>(
      `SELECT id::text, email, name, created_at FROM users WHERE id = $1::uuid LIMIT 1`,
      [userId],
    );
    const row = found.rows[0];
    if (!row) {
      throw new UnauthorizedException("User not found");
    }
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at.toISOString(),
    };
  }
}
