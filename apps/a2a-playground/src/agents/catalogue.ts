/** Finds one product. Asks which when several match, or for another word when none do. */
import { hostAgent, type Turn } from "../a2a/host.js";
import { dataPart } from "../a2a/wire.js";
import { scriptedBrain, type Product } from "../brain.js";
import { McpTools } from "../mcp.js";
import { Tracer } from "../trace.js";
import type { ToolAgentOptions } from "./options.js";

interface Memory {
  options: Product[];
}

const question = (options: Product[]): string =>
  `Which one? ${options.map((p, i) => `${i + 1}. ${p.name} $${p.price.toFixed(2)}`).join("  ")}`;

export function startCatalogue({ port, mcpUrl, mcpName = "mcp", brain = scriptedBrain }: ToolAgentOptions) {
  const tracer = new Tracer();
  const mcp = new McpTools(mcpUrl, "catalogue", mcpName, tracer);

  const found = (turn: Turn<Memory>, product: Product) => {
    turn.artifact("product", dataPart({ product }));
    turn.complete(`Found ${product.name}`);
  };

  return hostAgent<Memory>(
    {
      name: "catalogue",
      description: "Finds products in the TechStore catalogue",
      skills: [{ id: "find-product", name: "Find a product", description: "Search the store and settle on one product", tags: ["store", "search"], examples: ["mouse"] }],
      async run(turn) {
        const { options } = turn.memory;
        if (options) {
          const picked = await brain.pick(turn.text, options);
          if (turn.signal.aborted) return;
          return picked ? found(turn, picked) : turn.ask(question(options));
        }
        const query: string = turn.followUp ? turn.text : (turn.data?.query ?? turn.text);
        turn.say("Searching the catalogue");
        const { products } = await mcp.call("search_products", { query, limit: 5 }, turn);
        if (products.length === 0) return turn.ask(`Nothing matches "${query}". Try another word?`);
        if (products.length === 1) return found(turn, products[0]);
        turn.memory.options = products;
        turn.ask(question(products));
      },
    },
    port,
    tracer,
  );
}
