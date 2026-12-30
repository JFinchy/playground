/** A read-only page over the merged spans: the conversations, and one of them as a timeline. */
import express from "express";
import { listen, loopbackOnly, type Listening } from "./http.js";
import { bytes, collectSpans, renderTimeline, rows } from "./timeline.js";
import { hopOf, summarise, type SpanRecord, type Tracer } from "./trace.js";

const escape = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const table = (rows: string) => `<div class="scroll"><table>${rows}</table></div>`;

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; max-width: 72rem; margin: 2rem auto; padding: 0 1rem; }
  h1 code { overflow-wrap: anywhere; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  td, th { text-align: left; padding: .25rem .5rem; border-bottom: 1px solid #8884; white-space: nowrap; }
  code { font-family: ui-monospace, Menlo, monospace; }
  .track { position: relative; width: 16rem; height: .8rem; background: #8882; }
  .bar { position: absolute; top: 0; bottom: 0; min-width: 2px; background: #3b82f6; }
  .error .bar { background: #dc2626; }
  .error td { color: #dc2626; }
</style></head><body>${body}</body></html>`;

function list(spans: SpanRecord[]): string {
  const traces = new Map<string, SpanRecord[]>();
  for (const span of spans) traces.set(span.traceId, [...(traces.get(span.traceId) ?? []), span]);
  const items = [...traces]
    // The gateway also traces its own housekeeping, which is no conversation.
    .filter(([, of]) => of.some((span) => span.attributes["hop.caller"]))
    .reverse()
    .map(([traceId, of]) => {
      const when = new Date(Number(BigInt(of[0]!.startTimeUnixNano) / 1_000_000n)).toLocaleTimeString("en-GB");
      const last = of.filter((s) => s.attributes["hop.caller"] === "user").at(-1) ?? of.at(-1)!;
      return `<tr><td>${when}</td><td><a href="/conversations/${escape(traceId)}"><code>${escape(traceId)}</code></a></td><td>${of.length}</td><td>${escape(hopOf(last).outcome)}</td></tr>`;
    });
  return page(
    "A2A conversations",
    `<h1>A2A conversations</h1>${items.length ? table(`<tr><th>Started</th><th>Trace</th><th>Hops</th><th>Last outcome</th></tr>${items.join("")}`) : "<p>Nothing yet.</p>"}`,
  );
}

function timeline(traceId: string, spans: SpanRecord[], unavailable: string[]): string {
  const ordered = rows(spans);
  const total = Math.max(...ordered.map((r) => r.offsetMs + r.span.durationMs), 1);
  const body = ordered.map(({ span, depth, offsetMs }) => {
    const hop = hopOf(span);
    const bar = `left:${((offsetMs / total) * 100).toFixed(2)}%;width:${((span.durationMs / total) * 100).toFixed(2)}%`;
    return `<tr class="${span.status.code === "ERROR" ? "error" : ""}"><td style="padding-left:${depth + 0.5}rem">${escape(hop.caller)} → ${escape(hop.callee)}</td><td><code>${escape(hop.tool ? `${hop.method} ${hop.tool}` : hop.method)}</code></td><td>${escape(hop.outcome)}</td><td>${span.durationMs.toFixed(1)} ms</td><td>${bytes(hop.requestBytes)} / ${bytes(hop.responseBytes)}</td><td><div class="track"><div class="bar" style="${bar}"></div></div></td></tr>`;
  });
  const missing = unavailable.length ? `<p>Not included, did not answer: ${escape(unavailable.join(", "))}</p>` : "";
  return page(
    `Conversation ${traceId}`,
    `<p><a href="/">All conversations</a></p><h1>Conversation <code>${escape(traceId)}</code></h1>${missing}${table(`<tr><th>Who called whom</th><th>Call</th><th>Outcome</th><th>Took</th><th>Sent / got</th><th>0 – ${total.toFixed(0)} ms</th></tr>${body.join("")}`)}`,
  );
}

/** `/user/traces` holds the hops made on the user's behalf; `/traces` is everything merged. */
export async function startUi(port: number, userTracer: Tracer, sources: string[]): Promise<Listening> {
  const app = express();
  app.use(loopbackOnly);
  app.get("/user/traces", (req, res) => void res.json({ spans: userTracer.traces({ traceId: String(req.query.traceId ?? "") }) }));
  app.get("/user/metrics", (_req, res) => void res.json(summarise(userTracer.traces())));
  app.get("/traces", async (req, res) => void res.json(await collectSpans(sources, String(req.query.traceId ?? ""))));
  app.get("/metrics", async (_req, res) => void res.json(summarise((await collectSpans(sources)).spans)));
  app.get("/", async (_req, res) => void res.type("html").send(list((await collectSpans(sources)).spans)));
  app.get(["/conversations/:traceId", "/timeline/:traceId"], async (req, res) => {
    const traceId = String(req.params.traceId);
    const { spans, unavailable } = await collectSpans(sources, traceId);
    if (spans.length === 0) return void res.status(404).type("text").send("No such conversation");
    if (req.path.startsWith("/timeline/")) return void res.type("text").send(`${renderTimeline(spans)}\n`);
    res.type("html").send(timeline(traceId, spans, unavailable));
  });
  return listen(app, port);
}
