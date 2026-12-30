import type { TestProject } from "vitest/node";
import { startStack } from "./stack.js";

declare module "vitest" {
  export interface ProvidedContext {
    processes: { name: string; pid: number }[];
    logDir: string;
  }
}

export default async function setup(project: TestProject) {
  const stack = await startStack();
  project.provide("processes", stack.processes);
  project.provide("logDir", stack.logDir);
  return stack.stop;
}
