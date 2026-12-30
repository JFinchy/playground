import { useRef, useState } from "react";

type Item = { id: string; name: string };
type ArrivedItem = Item & { elapsedMs: number };

const STREAM_URL = "http://localhost:3001/stream-demo";

export function StreamingDemo() {
  const [streamedItems, setStreamedItems] = useState<ArrivedItem[]>([]);
  const [bufferedItems, setBufferedItems] = useState<ArrivedItem[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startRef = useRef(0);

  async function runStreamed(start: number) {
    const res = await fetch(STREAM_URL);
    if (!res.body) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const item = JSON.parse(line) as Item;
        setStreamedItems((prev) => [
          ...prev,
          { ...item, elapsedMs: Math.round(performance.now() - start) },
        ]);
      }
    }
  }

  async function runBuffered(start: number) {
    const res = await fetch(`${STREAM_URL}?buffered=true`);
    const items = (await res.json()) as Item[];
    const elapsedMs = Math.round(performance.now() - start);
    setBufferedItems(items.map((item) => ({ ...item, elapsedMs })));
  }

  async function handleRun() {
    setStreamedItems([]);
    setBufferedItems([]);
    setRunning(true);
    const start = performance.now();
    startRef.current = start;

    setError(null);
    try {
      await Promise.all([runStreamed(start), runBuffered(start)]);
    } catch {
      setError("The request failed. Is the API running?");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-4">Streaming vs. Buffered</h2>
        <p className="text-gray-600 mb-4">
          Both panels below fetch the same 8 items from the same API, with
          the same per-item delay on the server. The only difference is
          whether the HTTP response is sent as one chunked stream (real
          <code className="mx-1 px-1 bg-gray-100 rounded text-xs">
            res.write()
          </code>
          per item) or withheld until the whole payload is built. Watch how
          differently that feels.
        </p>
        <button
          onClick={handleRun}
          disabled={running}
          className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {running ? "Running…" : "Run"}
        </button>
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-4 border rounded-lg bg-green-50 border-green-200">
          <h3 className="font-bold text-green-800 mb-1">
            Streamed ({streamedItems.length}/8)
          </h3>
          <p className="text-xs text-green-700 mb-4">
            Each item renders the moment its chunk arrives.
          </p>
          <ul className="space-y-1.5">
            {streamedItems.map((item) => (
              <li
                key={item.id}
                className="flex justify-between items-center bg-white rounded px-3 py-1.5 text-sm border border-green-100"
              >
                <span>{item.name}</span>
                <span className="text-[11px] font-mono text-green-700">
                  +{item.elapsedMs}ms
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-4 border rounded-lg bg-red-50 border-red-200">
          <h3 className="font-bold text-red-800 mb-1">
            Buffered ({bufferedItems.length}/8)
          </h3>
          <p className="text-xs text-red-700 mb-4">
            Nothing renders until the entire response has arrived.
          </p>
          {running && bufferedItems.length === 0 && (
            <p className="text-xs text-red-400 italic">Waiting for full response…</p>
          )}
          <ul className="space-y-1.5">
            {bufferedItems.map((item) => (
              <li
                key={item.id}
                className="flex justify-between items-center bg-white rounded px-3 py-1.5 text-sm border border-red-100"
              >
                <span>{item.name}</span>
                <span className="text-[11px] font-mono text-red-700">
                  +{item.elapsedMs}ms
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
