/** For tests only: makes the development database busy the way another app would. */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prisma } from "./index";

const DATABASE = fileURLToPath(new URL("../prisma/dev.db", import.meta.url));

/**
 * IMMEDIATE is a writer at work: others may read, not write. EXCLUSIVE is a writer
 * committing: others may do neither.
 */
export type LockMode = "IMMEDIATE" | "EXCLUSIVE";

// Its own process: SQLite's file locks do not hold between two libraries in one process.
const HOLDER = `
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { timeout: 10_000 });
db.exec("BEGIN " + process.argv[2]);
process.stdout.write("locked");
process.stdin.resume().on("end", () => db.exec("ROLLBACK"));
`;

/** Resolves once the lock is held. Call the result to release it; it is safe to call twice. */
export async function holdLock(mode: LockMode): Promise<() => Promise<void>> {
  const child = spawn(process.execPath, ["-e", HOLDER, DATABASE, mode], { stdio: ["pipe", "pipe", "inherit"] });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  await new Promise<void>((resolve, reject) => {
    child.stdout.once("data", () => resolve());
    child.once("exit", (code) => reject(new Error(`the lock holder exited with ${code}`)));
  });
  return () => {
    child.stdin.end();
    return exited;
  };
}

/**
 * The kind of every error the shared client's model queries throw from here on. Over
 * HTTP an engine panic and an ordinary timeout look the same.
 */
export function recordQueryErrors(): string[] {
  const errors: string[] = [];
  prisma.$use(async (params, next) => {
    try {
      return await next(params);
    } catch (error) {
      const { code = "" } = error as { code?: string };
      errors.push(`${(error as Error).constructor.name} ${code}`.trim());
      throw error;
    }
  });
  return errors;
}

/** What a model query that gave up waiting for the lock should throw. */
export const TIMED_OUT = "PrismaClientKnownRequestError P1008";
