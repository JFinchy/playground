/** Just enough Server-Sent Events to rewrite JSON-RPC messages as they stream past. */

const BLANK_LINE = /\r\n\r\n|\n\n|\r\r/;

/** Yields one event block at a time, separator included, so an untouched block can be re-sent as it was. */
export async function* sseBlocks(stream: AsyncIterable<Buffer>, onBytes?: (n: number) => void): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of stream) {
    onBytes?.(chunk.length);
    buffer += decoder.decode(chunk, { stream: true });
    for (let match = BLANK_LINE.exec(buffer); match; match = BLANK_LINE.exec(buffer)) {
      const end = match.index + match[0].length;
      yield buffer.slice(0, end);
      buffer = buffer.slice(end);
    }
  }
  if (buffer) yield buffer;
}

/** Whether an event carries anything a client would read as a message. */
export const hasData = (block: string): boolean => /(^|\r|\n)data:[^\r\n]*\S/.test(block);

/** The JSON message an event carries, or undefined for comments and other events. */
export function messageOf(block: string): any {
  const data = block
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(line.startsWith("data: ") ? 6 : 5));
  if (data.length === 0) return undefined;
  try {
    return JSON.parse(data.join("\n"));
  } catch {
    return undefined;
  }
}

/** The same event with its data replaced; `event:`, `id:` and `retry:` lines survive. */
export function withMessage(block: string, message: unknown): string {
  const kept = block.split(/\r\n|\n|\r/).filter((line) => line !== "" && !line.startsWith("data:"));
  return [...kept, `data: ${JSON.stringify(message)}`, "", ""].join("\n");
}

export const encodeEvent = (message: unknown): string => `event: message\ndata: ${JSON.stringify(message)}\n\n`;
