// Deliberately expensive at module-evaluation time — this cost is paid the
// moment this file is imported, whether or not the widget is ever shown.
// Eagerly importing this (see LoadingMemoryDemo.tsx) means the cost is paid
// as soon as the Loading & Memory page itself loads.
const evalStart = performance.now();
while (performance.now() - evalStart < 150) {
  // simulate expensive module init (e.g. a big lookup table, a heavy parse)
}

const ROWS = Array.from({ length: 400 }, (_, i) => `Row ${i + 1}`);

export function EagerWidget() {
  return (
    <div className="max-h-40 overflow-y-auto border border-gray-200 rounded bg-gray-50 p-2 text-xs font-mono text-gray-600">
      {ROWS.map((row) => (
        <div key={row}>{row}</div>
      ))}
    </div>
  );
}
