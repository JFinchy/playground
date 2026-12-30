import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  GatewayError,
  formatBytes,
  formatMs,
  getGatewaySnapshot,
  summarise,
  type CallRow,
  type HopRow,
} from "../lib/gateway";

const REFRESH_MS = 5_000;
const LISTED = 25;

export function GatewayDashboard() {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["gateway"],
    queryFn: () => getGatewaySnapshot(),
    retry: false,
    // The gateway is on this machine: being offline says nothing about it.
    networkMode: "always",
    // Only while it answers, so a stopped gateway is not asked again and again.
    refetchInterval: (query) => (query.state.status === "success" ? REFRESH_MS : false),
  });

  if (error) return <Unavailable error={error} busy={isFetching} onRetry={() => void refetch()} />;
  if (!data) {
    return (
      <div role="status" className="p-8 text-center text-gray-600">
        Looking for the MCP gateway...
      </div>
    );
  }

  const summary = summarise(data);
  if (summary.hops === 0) {
    return (
      <div role="status" className="p-8 text-center text-gray-600">
        The MCP gateway is running and has made no hops yet. Call a tool through it, and it shows
        up here.
      </div>
    );
  }

  const slowest = Math.max(...summary.calls.map((row) => row.p95));
  const failedShare = Math.round((summary.failed / summary.hops) * 1000) / 10;

  return (
    <div className="space-y-8">
      <div>
        <dl className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <Tile label="Hops" value={summary.hops.toLocaleString("en-US")} />
          <Tile label="Failed" value={summary.failed.toLocaleString("en-US")} note={`${failedShare}% of hops`} />
          <Tile label="Latency p50" value={formatMs(summary.p50)} />
          <Tile label="Latency p95" value={formatMs(summary.p95)} />
          <Tile label="Request bytes" value={formatBytes(summary.requestBytes)} />
          <Tile label="Response bytes" value={formatBytes(summary.responseBytes)} />
        </dl>
        <p className="mt-2 text-xs text-gray-600">
          Counts and sizes since the gateway started, {new Date(summary.since).toLocaleString()}. Latency
          here is over the last {summary.sampled} hops.
        </p>
      </div>

      <Section title="Latency and size by call" note="Slowest p95 first. Percentiles are over each call's last 500 hops.">
        <Table
          label="Latency and size by call"
          head={["Upstream", "Call", "Hops", "Failed", "p50", "p95", "Max", "p50 (dark) and p95 (light)", "Average request", "Average response"]}
        >
          {summary.calls.map((row) => (
            <Call key={`${row.upstream} ${row.call}`} row={row} slowest={slowest} />
          ))}
        </Table>
      </Section>

      <Section title="Failures">
        {summary.failures.length === 0 ? (
          <p className="text-sm text-gray-600">No failed hop among the last {summary.sampled}.</p>
        ) : (
          <Hops label="Failed hops" hops={summary.failures.slice(0, LISTED)} />
        )}
      </Section>

      <Section title="Recent hops" note={`Newest first, ${Math.min(LISTED, summary.sampled)} of the last ${summary.sampled}.`}>
        <Hops label="Recent hops" hops={summary.recent.slice(0, LISTED)} />
      </Section>
    </div>
  );
}

function Unavailable({ error, busy, onRetry }: { error: Error; busy: boolean; onRetry: () => void }) {
  const down = error instanceof GatewayError && error.kind === "down";
  return (
    <div role="alert" className="max-w-xl mx-auto p-8 text-center bg-white rounded-xl border border-gray-200">
      <h2 className="font-bold text-gray-900 mb-2">
        {down ? "The MCP gateway is not running" : "Could not read the MCP gateway"}
      </h2>
      <p className="text-sm text-gray-600 mb-4">
        {error.message} Start it from the repository root with <code className="font-mono">pnpm dev:gateway</code>.
        The dev and preview servers look for it on port 3500, or at <code className="font-mono">GATEWAY_URL</code>.
      </p>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="text-sm font-medium border border-gray-300 rounded px-3 py-1.5 text-gray-700 hover:text-blue-600 disabled:opacity-60"
      >
        {busy ? "Trying..." : "Try again"}
      </button>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
      <dt className="text-xs font-medium text-gray-600">{label}</dt>
      <dd className="text-2xl font-semibold text-gray-900">{value}</dd>
      {note && <dd className="text-xs text-gray-600">{note}</dd>}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-bold text-gray-900">{title}</h2>
      {note && <p className="text-xs text-gray-600">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Table({ label, head, children }: { label: string; head: string[]; children: ReactNode }) {
  return (
    // Focusable, so a keyboard can scroll it where it is wider than the page.
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto bg-white rounded-xl border border-gray-200">
      <table className="w-full text-sm text-left tabular-nums">
        <thead className="text-xs text-gray-600 border-b border-gray-200">
          <tr>
            {head.map((name) => (
              <th key={name} scope="col" className="px-3 py-2 font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

const CELL = "px-3 py-2 whitespace-nowrap";
/** Tool names come from clients and can be long. */
const NAME = "px-3 py-2 font-mono text-xs break-all min-w-40";

function Call({ row, slowest }: { row: CallRow; slowest: number }) {
  const width = (ms: number) => ({ width: `${slowest > 0 ? (ms / slowest) * 100 : 0}%` });
  return (
    <tr>
      <td className={CELL}>{row.upstream}</td>
      <th scope="row" className={`${NAME} font-normal`}>{row.call}</th>
      <td className={CELL}>{row.count}</td>
      <td className={`${CELL} ${row.failed ? "text-red-700 font-semibold" : ""}`}>{row.failed}</td>
      <td className={CELL}>{formatMs(row.p50)}</td>
      <td className={CELL}>{formatMs(row.p95)}</td>
      <td className={CELL}>{formatMs(row.max)}</td>
      <td className="px-3 py-2 w-40">
        {/* The numbers are in the cells before; this only compares them. */}
        <div aria-hidden="true" className="relative h-2 w-40">
          <div className="absolute inset-y-0 left-0 rounded-r bg-blue-300" style={width(row.p95)} />
          <div className="absolute inset-y-0 left-0 rounded-r bg-blue-700" style={width(row.p50)} />
        </div>
      </td>
      <td className={CELL}>{formatBytes(row.averageRequestBytes)}</td>
      <td className={CELL}>{formatBytes(row.averageResponseBytes)}</td>
    </tr>
  );
}

function Hops({ label, hops }: { label: string; hops: HopRow[] }) {
  return (
    <Table label={label} head={["Time", "Upstream", "Route", "Call", "Outcome", "Took", "Request", "Response"]}>
      {hops.map((hop) => (
        <tr key={hop.id}>
          <td className={CELL}>{new Date(hop.at).toLocaleTimeString()}</td>
          <td className={CELL}>{hop.upstream}</td>
          <td className={CELL}>{hop.route}</td>
          <td className={NAME}>{hop.call}</td>
          <td className={`${CELL} ${hop.failed ? "text-red-700 font-semibold" : "text-gray-700"}`}>
            {hop.failed ? "Failed: " : ""}
            {hop.outcome}
            {hop.errorCode !== undefined && ` (${hop.errorCode})`}
          </td>
          <td className={CELL}>{formatMs(hop.durationMs)}</td>
          <td className={CELL}>{formatBytes(hop.requestBytes)}</td>
          <td className={CELL}>{formatBytes(hop.responseBytes)}</td>
        </tr>
      ))}
    </Table>
  );
}
