import { optionsFromEnv } from "./env.js";
import { startSignalledStack } from "./stack.js";

const stack = await startSignalledStack(optionsFromEnv(), ["SIGINT", "SIGTERM"], () => 0).catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});

console.log("a2a-playground");
for (const [name, url] of Object.entries(stack.urls)) console.log(`  ${name.padEnd(10)} ${url}`);
