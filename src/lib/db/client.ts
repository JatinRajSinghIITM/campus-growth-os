/**
 * Database adapter.
 *
 * - If DATABASE_URL is set (production: Neon / Supabase / any Postgres), we use postgres-js.
 * - Otherwise we use PGlite (embedded Postgres) persisted to ./.data/pglite so the app runs
 *   locally with zero setup. Both expose the same `query(sql, params)` contract.
 *
 * Only parameterised SQL written in this codebase ever reaches the database. The AI layer
 * cannot send SQL; it calls typed service functions (see src/lib/ai/tools.ts).
 */
import path from "node:path";

export type Row = Record<string, unknown>;

interface Driver {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  kind: "postgres" | "pglite";
}

type GlobalWithDb = typeof globalThis & { __cgosDriver?: Promise<Driver> };
const g = globalThis as GlobalWithDb;

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, {
      max: 3,
      prepare: false, // required for pgbouncer / Neon pooled connections
      idle_timeout: 20,
      onnotice: () => {},
      types: {
        // return BIGINT/NUMERIC as JS numbers (all our values are small INR / counts)
        bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      },
    });
    return {
      kind: "postgres",
      async query<T>(q: string, params: unknown[] = []) {
        const rows = await sql.unsafe(q, params as never[]);
        return rows as unknown as T[];
      },
      async exec(q: string) {
        await sql.unsafe(q);
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dir !== "memory") (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const db = dir === "memory" ? new PGlite() : new PGlite(dir);
  await db.waitReady;
  return {
    kind: "pglite",
    async query<T>(q: string, params: unknown[] = []) {
      const res = await db.query(q, params);
      return res.rows as T[];
    },
    async exec(q: string) {
      await db.exec(q);
    },
  };
}

export function getDriver(): Promise<Driver> {
  if (!g.__cgosDriver) g.__cgosDriver = createDriver().catch((e) => { g.__cgosDriver = undefined; throw e; });
  return g.__cgosDriver;
}

export async function query<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  const d = await getDriver();
  return d.query<T>(sql, params);
}

export async function exec(sql: string): Promise<void> {
  const d = await getDriver();
  return d.exec(sql);
}

/** Test helper: drop the cached driver so a fresh one is created. */
export function resetDriverForTests() {
  g.__cgosDriver = undefined;
}
