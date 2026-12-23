/**
 * Server-only SQL. Neon (or any Postgres) when DATABASE_URL is set on the
 * deployed app. PGLite in dev and preview so signaling works with no paid
 * database. Game traffic never goes through here — only the WebRTC handshake.
 */
export type DbSource = "neon" | "pglite";

const rawDatabaseUrl = typeof process !== "undefined" ? process.env.DATABASE_URL : undefined;
const databaseUrl = rawDatabaseUrl && rawDatabaseUrl.trim() ? rawDatabaseUrl.trim() : undefined;

export const dbSource: DbSource = databaseUrl ? "neon" : "pglite";

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

const globalRef = globalThis as typeof globalThis & {
  __dartSqlPromise__?: Promise<Sql>;
};

function toRows<T>(rows: T[] | undefined): T[] {
  return rows ?? [];
}

async function createNeon(): Promise<Sql> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: databaseUrl });
  return {
    query: async (text, params = []) => {
      const res = await pool.query(text, params);
      return toRows(res.rows);
    },
  };
}

async function createPglite(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.waitReady;
  return {
    query: async (text, params = []) => {
      const res = await pg.query(text, params);
      return toRows(res.rows as unknown[]);
    },
  };
}

export function getSql(): Promise<Sql> {
  if (typeof window !== "undefined") {
    return Promise.reject(new Error("getSql() is server-only"));
  }
  globalRef.__dartSqlPromise__ ??= (dbSource === "neon" ? createNeon() : createPglite()).catch((err) => {
    globalRef.__dartSqlPromise__ = undefined;
    throw err;
  });
  return globalRef.__dartSqlPromise__;
}
