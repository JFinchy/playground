/**
 * The storefronts hardcode where api-rest is, so `API_URL` alone only moves the
 * harness's own calls. These Chromium switches send the pages' calls there too:
 * the address is remapped inside the browser's network stack, so reads, telemetry
 * and unload-time beacons all follow, and nothing is added per request to the
 * timings (as rewriting each request through `page.route` would).
 */

/** What the storefronts are written to call. */
export const APP_API = "http://localhost:3001";

/** Arguments for `chromium.launch`. Server-side fetches read `API_URL` themselves. */
export function apiArgs(apiUrl: string, appApi = APP_API): string[] {
  const from = new URL(appApi).host;
  const to = new URL(apiUrl).host;
  return from === to ? [] : [`--host-resolver-rules=MAP ${from} ${to}`];
}
