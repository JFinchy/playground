/**
 * PII redaction of tool results, off unless `redactPii` is set.
 *
 * The detector is @gate/mcp's regex scanner: email addresses, US social security
 * numbers, card numbers that pass Luhn, North American phone numbers and a few API
 * key formats, in any string or object key. It does not know names or addresses.
 *
 * Anything that cannot be scanned throws, and the caller withholds the result.
 */

export type Redact = (message: any, method: unknown) => unknown;

/** Methods whose response is a tool's output. A task's result is fetched with tasks/get. */
const TOOL_METHODS = /^(tools\/call$|tasks\/)/;

/** Values a client sends back to the server. Rewriting one breaks the next request. */
const OPAQUE = new Set(["requestState", "taskId"]);

/**
 * All-digit UUIDs can pass as card numbers. One that is part of an email address is
 * left for the scanner, which would otherwise no longer see the address.
 */
const UUID =
  /(?<![0-9a-fA-F]|@[\w.-]*)[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}(?![0-9a-fA-F]|[\w.%+-]*@)/g;

const KEPT = /\u0000(\d+)\u0000/g;

const isBinary = (holder: any, key: string): boolean =>
  (key === "data" && (holder.type === "image" || holder.type === "audio")) || key === "blob";

/**
 * Swaps what must survive for placeholders no pattern matches. In a tool's own data the
 * protocol and binary field names mean nothing, so nothing there is exempt by name.
 */
function hide(value: unknown, kept: string[], depth = 0, toolData = false): unknown {
  const keep = (original: string) => `\u0000${kept.push(original) - 1}\u0000`;
  // The scanner refuses past 32 levels; this only has to not recurse further than that.
  if (depth > 40) throw new Error("result nested too deeply to scan");
  if (typeof value === "string") return value.replace(UUID, keep);
  if (Array.isArray(value)) return value.map((item) => hide(item, kept, depth + 1, toolData));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key.replace(UUID, keep),
      !toolData && typeof child === "string" && (OPAQUE.has(key) || isBinary(value, key))
        ? keep(child)
        : // `error` at the top is the JSON-RPC error, whose `data` is the server's own.
          hide(child, kept, depth + 1, toolData || key === "structuredContent" || (depth === 0 && key === "error")),
    ]),
  );
}

function restore(value: unknown, kept: string[]): unknown {
  const back = (text: string) => text.replace(KEPT, (match, index) => kept[Number(index)] ?? match);
  if (typeof value === "string") return back(value);
  if (Array.isArray(value)) return value.map((item) => restore(item, kept));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [back(key), restore(child, kept)]));
}

/** A result that looks like a tool's, for a stream that replays one unasked. */
const looksLikeToolOutput = (result: any): boolean =>
  result?.content !== undefined || result?.structuredContent !== undefined || result?.result !== undefined;

export async function loadRedactor(): Promise<Redact> {
  // Loaded only when asked for: it brings the v1 SDK with it.
  const { DefaultRegexPiiScanner } = await import("@gate/mcp");
  const scanner = new DefaultRegexPiiScanner();

  function scrub<T>(value: T): T {
    const kept: string[] = [];
    const { redacted, session } = scanner.redact(hide(value, kept));
    // Redaction is one way: the originals are dropped at once.
    session.dispose();
    return restore(redacted, kept) as T;
  }

  /** `message` is a JSON-RPC response to a request for `method`. */
  return (message, method) => {
    const isToolReply = typeof method === "string" && TOOL_METHODS.test(method);
    if (!isToolReply && !looksLikeToolOutput(message.result)) return message;
    // Scanned together, so a value gets the same token wherever it appears.
    const { result, error } = scrub({ result: message.result, error: message.error });
    return { ...message, ...(result !== undefined && { result }), ...(error !== undefined && { error }) };
  };
}
