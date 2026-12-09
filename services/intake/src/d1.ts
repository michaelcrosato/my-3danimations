// The part of Cloudflare's D1 binding the intake Worker calls (PLAN.md §5.9, D156), declared here so the service needs
// no Cloudflare types package: statements bound by position, read one row or all, run for the rows they changed, and a
// batch that runs as one transaction. The tests' stand-in over node:sqlite (packages/tools/test/intake-d1.ts) gives
// the same.

/** A statement's result: its rows, and how many rows it changed. */
export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  meta: { changes: number };
}

/** A prepared statement, its values bound by position (`?1`, `?2`, ...). */
export interface D1PreparedStatement {
  /** The statement with these values bound. */
  bind(...values: (string | number | null)[]): D1PreparedStatement;
  /** Its first row, or null. */
  first<T = Record<string, unknown>>(): Promise<T | null>;
  /** All its rows. */
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  /** Runs it; the result says how many rows it changed. */
  run(): Promise<D1Result>;
}

/** A D1 database. */
export interface D1Database {
  /** A statement on it. */
  prepare(sql: string): D1PreparedStatement;
  /** Runs the statements in order as one transaction: all of them, or none. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}
