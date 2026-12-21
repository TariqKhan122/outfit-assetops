import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type QueryResultRow } from "pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client";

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
    return (await this.pool.query<Row>(statement.text, [...statement.values]))
      .rows;
  }

  async onModuleDestroy() {
    await this.database?.$disconnect();
    await this.connectionPool?.end();
  }
}
