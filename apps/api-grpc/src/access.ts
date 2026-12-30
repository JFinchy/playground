/** Who may call. There is no authentication. As in mcp-gateway. */
import type { IncomingHttpHeaders } from "node:http";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Against drive-by pages and DNS rebinding. Only a browser sends Origin, and it omits it on
 * a same-origin GET, so on a loopback bind the name the server was reached by is checked
 * too: `:authority` over HTTP/2, Host over HTTP/1.1.
 */
export function mayCall(headers: IncomingHttpHeaders, loopbackBind: boolean): boolean {
  const { origin } = headers;
  if (origin !== undefined && !LOOPBACK_ORIGIN.test(origin)) return false;
  if (!loopbackBind) return true;
  const host = String(headers[":authority"] ?? headers.host ?? "");
  return LOOPBACK_HOSTS.has(host.replace(/:\d+$/, "").toLowerCase());
}
