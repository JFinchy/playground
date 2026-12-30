/** The only gateway paths the dev and preview servers proxy (vite.config.ts). */
export const GATEWAY_PROXY_PATTERN = "^/gateway-api/(traces|metrics)(\\?.*)?$";

/**
 * Vite lets any localhost page read what it serves. The gateway sends no CORS headers, so
 * the proxy must not hand its traces to them: a request with another page's Origin is refused.
 */
export function isOwnPage(origin: string | undefined, host: string | undefined): boolean {
  return origin === undefined || origin === `http://${host}` || origin === `https://${host}`;
}
