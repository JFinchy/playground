// Same simulated cost as EagerWidget, but this module is only ever reached
// via a dynamic import() (see LoadingMemoryDemo.tsx), so the cost is paid
// on demand, in its own chunk, instead of up front.
const evalStart = performance.now();
while (performance.now() - evalStart < 150) {
  // simulate expensive module init
}

const ROWS = Array.from({ length: 400 }, (_, i) => `Row ${i + 1}`);

export default function LazyWidget() {
  return (
    <div className="max-h-40 overflow-y-auto border border-gray-200 rounded bg-gray-50 p-2 text-xs font-mono text-gray-600">
      {ROWS.map((row) => (
        <div key={row}>{row}</div>
      ))}
    </div>
  );
}
