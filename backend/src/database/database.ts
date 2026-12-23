import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type QueryResultRow } from "pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client";

// Raw pg queries bypass Prisma's connectivity error mapping.
const unavailableCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
  // PostgreSQL connection failures, shutdown, startup and capacity.
  "08001",
  "08003",
  "08006",
  "57P01",
  "57P02",
  "57P03",
  "53300",
]);

function unavailable(error: unknown) {
  if (!(error instanceof Error)) return false;
  if ("code" in error && typeof error.code === "string")
    return unavailableCodes.has(error.code);
  // pg and pg-pool also emit connection errors without a code.
  return [
    "Connection terminated unexpectedly",
    "Connection terminated due to connection timeout",
    "timeout exceeded when trying to connect",
  ].includes(error.message);
}

export function createDatabase(url: string) {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      connectionTimeoutMillis: 3000,
    }),
  });
}

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly logger = new Logger(Database.name);
  private database?: PrismaClient;
  private connectionPool?: Pool;

  private get pool() {
    if (this.connectionPool) return this.connectionPool;
    const url = process.env.DATABASE_URL;
    if (!url)
      throw new Error("DATABASE_URL is required for database operations.");
    const pool = new Pool({
      connectionString: url,
      connectionTimeoutMillis: 3000,
    });
    pool.on("error", () =>
      this.logger.error("An idle PostgreSQL connection failed."),
    );
    this.connectionPool = pool;
    return pool;
  }

  get client() {
    return (this.database ??= new PrismaClient({
      adapter: new PrismaPg(this.pool),
    }));
  }

  async query<Row extends QueryResultRow>(statement: Prisma.Sql) {
    try {
      return (await this.pool.query<Row>(statement.text, [...statement.values]))
        .rows;
    } catch (error) {
      if (unavailable(error)) throw new ServiceUnavailableException();
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.database?.$disconnect();
    await this.connectionPool?.end();
  }
}
