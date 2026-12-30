import { optionsFromEnv, runConformance } from "./index.js";

const showNotes = process.argv.includes("--notes");
const results = await runConformance(optionsFromEnv());

for (const { check, error } of results) {
  console.log(`${error ? "FAIL" : "ok  "} ${check.id.padEnd(36)} ${check.capability}`);
  if (error) console.log(`       ${error.split("\n").join("\n       ")}`);
  if (showNotes && check.proxy) console.log(`       proxy: ${check.proxy}`);
}

const failed = results.filter((r) => r.error).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 && results.length > 0 ? 0 : 1);
