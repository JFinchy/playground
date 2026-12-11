/** Log–log reporting for `run-audits.ts --scaling`. No plotting runtime required. */
import type { PerformanceMetric } from "@techstore/types";
import { summarize, type Summary } from "./stats";

type MetricName = PerformanceMetric["metricName"];
type Summaries = Record<string, Partial<Record<MetricName, Summary>>>;
type Samples = Record<string, Partial<Record<MetricName, number>>[]>;

export const SCALING_METRICS: { metric: MetricName; label: string; color: string }[] = [
  { metric: "TTFB", label: "Response (TTFB)", color: "#2a78d6" },
  { metric: "ProductsPaint", label: "Products painted", color: "#eb6834" },
  { metric: "ClickSettle", label: "Click to last DOM mutation", color: "#16865c" },
];

export interface ExponentEstimate {
  exponent: Summary;
  rSquared: Summary;
}

export interface ScalingReport {
  svg: string;
  exponents: Record<string, Partial<Record<MetricName, ExponentEstimate>>>;
  table: string;
}

interface Fit {
  exponent: number;
  rSquared: number;
}

/**
 * Least-squares slope of log(cost) against log(N): 1 is linear, 2 quadratic.
 * Every requested count must be present; two surviving points are not a scaling fit.
 */
function exponent(points: { count: number; value: number | undefined }[]): Fit | undefined {
  if (
    points.length < 2 ||
    points.some((point) => point.value === undefined || !Number.isFinite(point.value) || point.value <= 0)
  ) {
    return undefined;
  }
  const xs = points.map((point) => Math.log(point.count));
  const ys = points.map((point) => Math.log(point.value!));
  const xMean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const yMean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const variance = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  if (variance === 0) return undefined;
  const slope = xs.reduce((sum, x, i) => sum + (x - xMean) * (ys[i] - yMean), 0) / variance;
  const residual = ys.reduce((sum, y, i) => sum + (y - (yMean + slope * (xs[i] - xMean))) ** 2, 0);
  const total = ys.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
  return { exponent: slope, rSquared: total === 0 ? 1 : Math.max(0, Math.min(1, 1 - residual / total)) };
}

const esc = (value: unknown) =>
  String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function scalingReport(
  summaries: Summaries,
  samples: Samples,
  counts: number[],
  runs: number,
): ScalingReport {
  const frameworks = [...new Set(Object.keys(summaries).map((key) => key.slice(0, key.lastIndexOf("@"))))];
  const exponents: ScalingReport["exponents"] = {};
  for (const framework of frameworks) {
    exponents[framework] = {};
    for (const { metric } of SCALING_METRICS) {
      const fits = Array.from({ length: runs }, (_, round) =>
        exponent(counts.map((count) => ({ count, value: samples[`${framework}@${count}`]?.[round]?.[metric] }))),
      ).filter((fit): fit is Fit => fit !== undefined);
      // Publishing a slope from a subset of rounds would censor the slowest visits.
      if (fits.length !== runs) continue;
      const exponentSummary = summarize(fits.map((fit) => fit.exponent));
      const rSquared = summarize(fits.map((fit) => fit.rSquared));
      if (exponentSummary && rSquared) exponents[framework][metric] = { exponent: exponentSummary, rSquared };
    }
  }

  const header = ["app", ...SCALING_METRICS.map((metric) => `${metric.label} exponent`)];
  const rows = frameworks.map((framework) => [
    framework,
    ...SCALING_METRICS.map(({ metric }) => {
      const fit = exponents[framework][metric];
      if (!fit) return "–";
      const slope = fit.exponent;
      return `${slope.median.toFixed(2)} (${slope.min.toFixed(2)}–${slope.max.toFixed(2)}); R² ${fit.rSquared.median.toFixed(2)}`;
    }),
  ]);
  const table = [
    [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n"),
    `Empirical per-round slopes over ${counts.join(", ")} cards: median (fastest–slowest fit), with median R². Shown only when all ${runs} rounds have every count.`,
  ].join("\n\n");

  // Small multiples share both axes, so slope and absolute cost compare honestly.
  const values = frameworks.flatMap((framework) =>
    counts.flatMap((count) =>
      SCALING_METRICS.map(({ metric }) => summaries[`${framework}@${count}`]?.[metric]?.median),
    ),
  );
  const known = values.filter((value): value is number => !!value && value > 0);
  const rawMin = Math.min(...known);
  const rawMax = Math.max(...known);
  const min = Number.isFinite(rawMin) ? rawMin / 1.25 : 1;
  const max = Number.isFinite(rawMax) ? Math.max(rawMax * 1.25, min * 1.1) : 10;
  const logMin = Math.log(min);
  const logMax = Math.log(max);
  const logCounts = counts.map(Math.log);
  const countMin = Math.min(...logCounts);
  const countMax = Math.max(...logCounts);

  const width = 1400;
  const panelW = 680;
  const panelH = 230;
  const rowsN = Math.ceil(frameworks.length / 2);
  const height = 112 + rowsN * panelH;
  const plot = { left: 72, top: 42, width: 568, height: 142 };
  const x = (count: number) =>
    plot.left + ((Math.log(count) - countMin) / (countMax - countMin || 1)) * plot.width;
  const y = (value: number) => plot.top + plot.height - ((Math.log(value) - logMin) / (logMax - logMin)) * plot.height;
  const yTicks = [10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000].filter(
    (tick) => tick >= min && tick <= max,
  );

  const marker = (
    metric: MetricName,
    cx: number,
    cy: number,
    color: string,
    faded: boolean,
    incomplete: boolean,
  ) => {
    const style = `fill="${incomplete ? "#fff" : color}" stroke="${color}" stroke-width="1.5"${faded ? ' opacity=".48"' : ""}`;
    if (metric === "ProductsPaint") {
      return `<rect x="${(cx - 3.2).toFixed(1)}" y="${(cy - 3.2).toFixed(1)}" width="6.4" height="6.4" ${style}/>`;
    }
    if (metric === "ClickSettle") {
      return `<path d="M ${cx.toFixed(1)} ${(cy - 4).toFixed(1)} L ${(cx - 4).toFixed(1)} ${(cy + 3).toFixed(1)} L ${(cx + 4).toFixed(1)} ${(cy + 3).toFixed(1)} Z" ${style}/>`;
    }
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" ${style}/>`;
  };

  type PlotPoint = { count: number; value: number; n: number };
  const line = (framework: string, metric: MetricName, color: string, dashed: boolean) => {
    const points = counts.map((count): PlotPoint | null => {
      const summary = summaries[`${framework}@${count}`]?.[metric];
      return summary && summary.median > 0 ? { count, value: summary.median, n: summary.n } : null;
    });
    const segments: PlotPoint[][] = [];
    let segment: PlotPoint[] = [];
    for (const point of points) {
      if (point) segment.push(point);
      else {
        if (segment.length) segments.push(segment);
        segment = [];
      }
    }
    if (segment.length) segments.push(segment);
    const lines = segments
      .filter((points) => points.length > 1)
      .map((points) => {
        const coords = points.map((point) => `${x(point.count).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
        return `<polyline points="${coords}" fill="none" stroke="${color}" stroke-width="${dashed ? 1.5 : 2.5}"${
          dashed ? ' stroke-dasharray="5 4" opacity=".48"' : ""
        }/>`;
      })
      .join("");
    const markers = points
      .filter((point): point is PlotPoint => point !== null)
      .map((point) => marker(metric, x(point.count), y(point.value), color, dashed, point.n !== runs))
      .join("");
    return lines + markers;
  };

  const panels = frameworks
    .map((framework, index) => {
      const px = (index % 2) * panelW;
      const py = 102 + Math.floor(index / 2) * panelH;
      const grid = yTicks
        .map(
          (tick) =>
            `<line x1="${plot.left}" x2="${plot.left + plot.width}" y1="${y(tick)}" y2="${y(tick)}" stroke="#e5e7eb"/><text x="${plot.left - 8}" y="${y(tick) + 3}" text-anchor="end" class="tick">${tick}</text>`,
        )
        .join("");
      const xTicks = counts
        .map(
          (count) =>
            `<text x="${x(count)}" y="${plot.top + plot.height + 19}" text-anchor="middle" class="tick">${count.toLocaleString("en-US")}</text>`,
        )
        .join("");
      const series = SCALING_METRICS.map(({ metric, color }) => line(framework, metric, color, false)).join("");
      const baseline =
        framework === "vanilla"
          ? ""
          : SCALING_METRICS.map(({ metric, color }) => line("vanilla", metric, color, true)).join("");
      return `<g transform="translate(${px} ${py})"><text x="0" y="18" class="panel-title">${esc(framework)}</text><rect x="${plot.left}" y="${plot.top}" width="${plot.width}" height="${plot.height}" fill="#fff" stroke="#d1d5db"/>${grid}${xTicks}${baseline}${series}<text x="${plot.left + plot.width / 2}" y="${plot.top + plot.height + 40}" text-anchor="middle" class="axis">cards (log scale)</text></g>`;
    })
    .join("");

  const legend = SCALING_METRICS.map(
    ({ metric, label, color }, i) =>
      `<g transform="translate(${i * 230} 0)"><line x1="0" x2="24" y1="0" y2="0" stroke="${color}" stroke-width="3"/>${marker(metric, 12, 0, color, false, false)}<text x="32" y="4" class="legend">${esc(label)}</text></g>`,
  ).join("");
  const dataDescription = frameworks
    .map((framework) => {
      const byCount = counts.map((count) => {
        const byMetric = SCALING_METRICS.map(({ metric, label }) => {
          const summary = summaries[`${framework}@${count}`]?.[metric];
          return summary ? `${label} ${summary.median.toFixed(1)} ms from ${summary.n} runs` : `${label} no data`;
        }).join(", ");
        return `${count} cards: ${byMetric}`;
      });
      return `${framework}: ${byCount.join("; ")}`;
    })
    .join(". ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc"><title id="title">TechStore scaling benchmark</title><desc id="desc">Median response, products-painted and click-to-last-DOM-mutation times at ${counts.join(", ")} cards. Both axes are logarithmic. Dashed lines repeat the vanilla baseline; hollow markers have fewer than ${runs} successful samples. Click timing ends at the last mutation after a 150 ms quiet window, not at a confirmed paint. ${esc(dataDescription)}</desc><style>text{font-family:system-ui,sans-serif;fill:#17202a}.title{font-size:24px;font-weight:700}.subtitle,.legend{font-size:13px;fill:#4b5563}.panel-title{font-size:17px;font-weight:700}.tick{font-size:11px;fill:#6b7280}.axis{font-size:12px;fill:#4b5563}</style><rect width="100%" height="100%" fill="#f8fafc"/><text x="20" y="30" class="title">Cost against catalogue size (log–log)</text><text x="20" y="53" class="subtitle">Medians in ms; solid = this app, dashed = vanilla baseline. Slope 1 is linear.</text><text x="20" y="73" class="subtitle">Hollow markers are incomplete; lines stop at missing counts. ProductsPaint ends after a committed-grid paint.</text><g transform="translate(720 28)">${legend}</g>${panels}</svg>`;

  return { svg, exponents, table };
}
