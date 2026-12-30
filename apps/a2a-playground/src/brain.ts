/**
 * The seam. These three judgements are all the agents have to "understand"; everything else
 * is protocol. A local model would implement `Brain` and be passed to startStack in place of
 * the scripted one. Every method is async and may say "I cannot tell" with undefined.
 */
export interface Product {
  id: string;
  name: string;
  price: number;
}

export type Decision = { kind: "confirm" } | { kind: "decline" } | { kind: "promo"; code: string };

export interface Brain {
  /** What the user is after. */
  plan(request: string): Promise<{ query: string; quantity: number } | undefined>;
  /** Which of the offered products a reply means. */
  pick(reply: string, options: Product[]): Promise<Product | undefined>;
  /** What a reply to "shall I go ahead?" means. */
  decide(reply: string): Promise<Decision | undefined>;
}

export const scriptedBrain: Brain = {
  async plan(request) {
    const found = /^\s*(?:please\s+)?(?:buy|get|order|find)\s+(?:me\s+)?(?:(\d{1,2})\s+|(?:an?|the|some)\s+)?(.+?)[\s.!]*$/i.exec(request);
    if (!found) return undefined;
    const quantity = Number(found[1] ?? 1);
    const query = found[2]!;
    return quantity >= 1 ? { quantity, query: quantity > 1 ? query.replace(/s$/i, "") : query } : undefined;
  },

  async pick(reply, options) {
    const text = reply.trim().toLowerCase();
    if (/^\d+$/.test(text)) return options[Number(text) - 1];
    const named = options.filter((option) => text !== "" && option.name.toLowerCase().includes(text));
    return named.length === 1 ? named[0] : undefined;
  },

  async decide(reply) {
    const text = reply.trim();
    if (/^(y|yes|ok|confirm)$/i.test(text)) return { kind: "confirm" };
    if (/^(n|no)$/i.test(text)) return { kind: "decline" };
    const code = /^(?:(?:code|promo)\s+)?([a-z]+\d+)$/i.exec(text)?.[1];
    return code ? { kind: "promo", code: code.toUpperCase() } : undefined;
  },
};
