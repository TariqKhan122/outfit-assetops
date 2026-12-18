import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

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
  private database?: ReturnType<typeof createDatabase>;

  get client() {
    const url = process.env.DATABASE_URL;
    if (!url)
      throw new Error("DATABASE_URL is required for database operations.");
    return (this.database ??= createDatabase(url));
  }

  async onModuleDestroy() {
    await this.database?.$disconnect();
  }
}
