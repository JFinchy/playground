/** Upstreams are configuration. Everything is checked here so the rest can trust it. */
import { readFileSync } from "node:fs";

export interface UpstreamConfig {
  /** Namespace on /mcp and path segment on /servers/<name>/mcp. */
  name: string;
  url: string;
  /** Tools a client may see and call. Absent: all of them. Empty: none. */
  allowTools?: string[];
}

export interface GatewayConfig {
  upstreams: UpstreamConfig[];
  /** Browser origins accepted besides loopback ones. */
  allowedOrigins?: string[];
  /** How long /mcp waits for one upstream when merging lists or discovery. */
  listTimeoutMs?: number;
  /** How many spans /traces keeps. */
  maxTraces?: number;
  /** Take PII out of tool results. Off unless true. */
  redactPii?: boolean;
  /** An OTLP/HTTP traces URL to send every span to. Off unless set. */
  otlpTracesUrl?: string;
}

/**
 * Letters, digits and hyphens: the name becomes a URI scheme prefix (`core+dummy://x`)
 * and a tool name prefix (`core__echo`), and must not contain either separator.
 */
const NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function parseConfig(value: unknown): GatewayConfig {
  const fail = (why: string): never => {
    throw new Error(`Invalid gateway configuration: ${why}`);
  };
  const config = (value ?? {}) as GatewayConfig;
  if (!Array.isArray(config.upstreams) || config.upstreams.length === 0) fail("`upstreams` must be a non-empty array");

  const names = new Set<string>();
  for (const { name, url, allowTools } of config.upstreams) {
    if (typeof name !== "string" || !NAME.test(name)) fail(`upstream name ${JSON.stringify(name)} must match ${NAME}`);
    if (names.has(name)) fail(`duplicate upstream name "${name}"`);
    names.add(name);
    const parsed = URL.canParse(url) ? new URL(url) : fail(`upstream "${name}" has an invalid url`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") fail(`upstream "${name}" must be http or https`);
    if (parsed.username || parsed.password) fail(`upstream "${name}" must not carry credentials in its url`);
    // A typo such as a string here would otherwise fail open or match substrings.
    if (allowTools !== undefined && !(Array.isArray(allowTools) && allowTools.every((tool) => typeof tool === "string"))) {
      fail(`upstream "${name}": allowTools must be an array of tool names`);
    }
  }
  const { allowedOrigins: origins, listTimeoutMs, maxTraces, redactPii, otlpTracesUrl } = config;
  if (otlpTracesUrl !== undefined) {
    const url = typeof otlpTracesUrl === "string" && URL.canParse(otlpTracesUrl) ? new URL(otlpTracesUrl) : undefined;
    // Credentials would end up in the failure warning; the exporter reads OTEL_EXPORTER_OTLP_HEADERS.
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      fail("otlpTracesUrl must be an http or https URL without credentials");
    }
  }
  // Anything but a boolean would quietly leave redaction off.
  if (redactPii !== undefined && typeof redactPii !== "boolean") fail("redactPii must be true or false");
  if (origins !== undefined && !(Array.isArray(origins) && origins.every((origin) => typeof origin === "string"))) {
    fail("allowedOrigins must be an array of origins");
  }
  for (const [key, number] of Object.entries({ listTimeoutMs, maxTraces })) {
    if (number !== undefined && !(Number.isInteger(number) && number > 0)) fail(`${key} must be a positive integer`);
  }
  const known = ["upstreams", "allowedOrigins", "listTimeoutMs", "maxTraces", "redactPii", "otlpTracesUrl"];
  for (const key of Object.keys(config)) if (!known.includes(key)) fail(`unknown key "${key}"`);
  for (const upstream of config.upstreams) {
    for (const key of Object.keys(upstream)) {
      if (!["name", "url", "allowTools"].includes(key)) fail(`upstream "${upstream.name}": unknown key "${key}"`);
    }
  }
  return config;
}

export const loadConfig = (file: string | URL): GatewayConfig => parseConfig(JSON.parse(readFileSync(file, "utf8")));
