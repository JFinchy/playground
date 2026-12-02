// Same simulated cost again, but this module is fetched via a manual
// import() triggered on hover (see LoadingMemoryDemo.tsx) — the goal is to
// pay the cost *before* the click, so the click itself feels instant.
const evalStart = performance.now();
while (performance.now() - evalStart < 150) {
  // simulate expensive module init
}

const ROWS = Array.from({ length: 400 }, (_, i) => `Row ${i + 1}`);

export function PrefetchWidget() {
  return (
    <div className="max-h-40 overflow-y-auto border border-gray-200 rounded bg-gray-50 p-2 text-xs font-mono text-gray-600">
      {ROWS.map((row) => (
        <div key={row}>{row}</div>
      ))}
    </div>
  );
}
