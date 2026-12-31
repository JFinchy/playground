import { App } from "@modelcontextprotocol/ext-apps";

const output = document.querySelector("#count")!;
const app = new App({ name: "dummy-counter", version: "0.1.0" });

function show(result: { structuredContent?: unknown }): void {
  const data = result.structuredContent as { count?: number } | undefined;
  if (data?.count !== undefined) output.textContent = String(data.count);
}

// Assigned before connect(): the host pushes the result once, right after the handshake.
app.ontoolresult = show;
document.querySelector("#increment")!.addEventListener("click", async () => {
  show(await app.callServerTool({ name: "increment_counter", arguments: {} }));
});
void app.connect();
