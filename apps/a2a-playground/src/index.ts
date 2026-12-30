import { optionsFromEnv } from "./env.js";
import { startStack } from "./stack.js";

const stack = await startStack(optionsFromEnv()).catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});

console.log("a2a-playground");
for (const [name, url] of Object.entries(stack.urls)) console.log(`  ${name.padEnd(10)} ${url}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void stack.stop().then(() => process.exit(0)));
}
