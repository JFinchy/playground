import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { getTelemetry } from "../lib/api";

// Web Vitals first, then the audit runner's interaction metrics (pnpm bench).
// FID last: superseded by INP in 2024, only shown if old rows are present.
const METRIC_ORDER = [
  "TTFB", "FCP", "LCP", "CLS", "INP", "DCL", "Load",
  "ClickMutations", "ClickSettle", "TBT", "JSHeap",
  "FID",
];
const METRIC_LABEL: Record<string, string> = {
  ClickMutations: "DOM mutations per click",
  ClickSettle: "Click until DOM settled",
  TBT: "Total Blocking Time",
  JSHeap: "JS heap after flow",
  FID: "FID (legacy)",
};
const METRIC_UNIT: Record<string, string> = {
  TTFB: "ms",
  FCP: "ms",
  LCP: "ms",
  INP: "ms",
  FID: "ms",
  DCL: "ms",
  Load: "ms",
  CLS: "score",
  ClickMutations: "count",
  ClickSettle: "ms",
  TBT: "ms",
  JSHeap: "MB",
};

// Fixed categorical order (never cycled/reassigned as filters change the
// framework set present). Validated with the dataviz validator in the order the
// charts draw them (alphabetical: leptos, next, phoenix, react, solid, svelte):
// all checks pass; worst adjacent CVD ΔE 7.8 (phoenix/next), which is legal
// because every bar carries its framework name on the x-axis.
const FRAMEWORK_COLOR: Record<string, string> = {
  leptos: "#ee7fac",
  next: "#2a78d6",
  phoenix: "#7b2cbf",
  react: "#eb6834",
  solid: "#1baf7a",
  svelte: "#eda100",
};
const FALLBACK_COLOR = "#4a3aa7";

const CHART_INK = "#0b0b0b";
const CHART_MUTED = "#898781";
const CHART_GRID = "#e1e0d9";

function frameworkColor(framework: string) {
  return FRAMEWORK_COLOR[framework] ?? FALLBACK_COLOR;
}

function metricSortKey(name: string) {
  const i = METRIC_ORDER.indexOf(name);
  return i === -1 ? METRIC_ORDER.length : i;
}

export function PerformanceDashboard() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["telemetry"],
    queryFn: getTelemetry,
  });

  const [path, setPath] = useState("all");
  const [testSession, setTestSession] = useState("all");

  const paths = useMemo(
    () => Array.from(new Set((data ?? []).map((m) => m.path))).sort(),
    [data]
  );
  const sessions = useMemo(
    () => Array.from(new Set((data ?? []).map((m) => m.testSession))).sort(),
    [data]
  );

  const filtered = useMemo(() => {
    return (data ?? []).filter(
      (m) =>
        (path === "all" || m.path === path) &&
        (testSession === "all" || m.testSession === testSession)
    );
  }, [data, path, testSession]);

  const frameworks = useMemo(
    () => Array.from(new Set(filtered.map((m) => m.framework))).sort(),
    [filtered]
  );

  const metricCharts = useMemo(() => {
    const byMetric = new Map<string, Map<string, { sum: number; count: number }>>();
    for (const row of filtered) {
      if (!byMetric.has(row.metricName)) byMetric.set(row.metricName, new Map());
      const byFramework = byMetric.get(row.metricName)!;
      const agg = byFramework.get(row.framework) ?? { sum: 0, count: 0 };
      agg.sum += row.value;
      agg.count += 1;
      byFramework.set(row.framework, agg);
    }

    const metricNames = Array.from(byMetric.keys()).sort(
      (a, b) => metricSortKey(a) - metricSortKey(b) || a.localeCompare(b)
    );

    return metricNames.map((metricName) => {
      const byFramework = byMetric.get(metricName)!;
      const rows = frameworks.map((framework) => {
        const agg = byFramework.get(framework);
        return {
          framework,
          avgValue: agg ? Math.round((agg.sum / agg.count) * 100) / 100 : 0,
        };
      });
      return { metricName, unit: METRIC_UNIT[metricName] ?? "", rows };
    });
  }, [filtered, frameworks]);

  if (isLoading) return <div className="p-4 text-center">Loading telemetry...</div>;
  if (error)
    return (
      <div className="p-4 text-center text-red-500">
        Error loading telemetry. Is the API running?
      </div>
    );

  if (!data || data.length === 0) {
    return (
      <div className="p-8 text-center text-gray-500">
        No telemetry data yet. Open the frontend apps and navigate around to
        generate metrics, then come back.
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4 mb-6">
        <FilterSelect label="Path" value={path} onChange={setPath} options={paths} />
        <FilterSelect
          label="Test Session"
          value={testSession}
          onChange={setTestSession}
          options={sessions}
        />
        <div className="flex items-center gap-3 ml-auto text-xs">
          {frameworks.map((fw) => (
            <div key={fw} className="flex items-center gap-1.5">
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm"
                style={{ backgroundColor: frameworkColor(fw) }}
              />
              <span className="text-gray-600 font-medium">{fw}</span>
            </div>
          ))}
        </div>
      </div>

      {metricCharts.length === 0 ? (
        <div className="p-8 text-center text-gray-500">
          No metrics match the selected filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {metricCharts.map(({ metricName, unit, rows }) => (
            <div
              key={metricName}
              className="bg-white rounded-xl border border-gray-200 shadow-sm p-4"
            >
              <h3 className="font-bold text-gray-900 mb-3">
                {METRIC_LABEL[metricName] ?? metricName}
                <span className="font-normal text-gray-400 text-sm ml-1">({unit})</span>
              </h3>
              {rows.every((row) => row.avgValue === 0) ? (
                // Recharts would draw an empty plot on an arbitrary 0-4 axis.
                <div className="h-[200px] flex items-center justify-center text-sm text-gray-500">
                  0 {unit === "score" ? "" : unit} for every framework
                </div>
              ) : (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={rows} barCategoryGap="20%">
                  <CartesianGrid vertical={false} stroke={CHART_GRID} />
                  <XAxis
                    dataKey="framework"
                    tick={{ fill: CHART_MUTED, fontSize: 12 }}
                    axisLine={{ stroke: CHART_GRID }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: CHART_MUTED, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(11,11,11,0.04)" }}
                    formatter={(value) => [`${value} ${unit}`, "avg"]}
                    labelStyle={{ color: CHART_INK, fontWeight: 600 }}
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: CHART_GRID,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="avgValue" radius={[4, 4, 0, 0]} maxBarSize={24}>
                    {rows.map((row) => (
                      <Cell key={row.framework} fill={frameworkColor(row.framework)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <div className="flex items-center gap-1 bg-gray-50 text-gray-700 p-1 rounded border border-gray-200 text-xs">
      <span className="font-bold px-1">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent border-none focus:ring-0 text-gray-700 font-medium cursor-pointer"
      >
        <option value="all">All</option>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
}
