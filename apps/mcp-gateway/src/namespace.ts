/**
 * How /mcp keeps names from different upstreams apart, and back again. Every mapping is
 * reversible from the string alone, so the gateway remembers nothing to route a request.
 *
 *   tool, prompt, task id   echo              -> core__echo
 *   resource URI            note://{id}       -> core+note://{id}
 *   MCP Apps view           ui://d/view.html  -> ui://apps/d/view.html  (hosts require ui://)
 */
import type { UpstreamConfig } from "./config.js";

export type Upstreams = ReadonlyMap<string, UpstreamConfig>;

export interface Target {
  upstream: UpstreamConfig;
  /** The name, URI or id as the upstream knows it. */
  local: string;
}

export const qualifyName = (upstream: UpstreamConfig, name: string): string => `${upstream.name}__${name}`;

export function resolveName(upstreams: Upstreams, value: unknown): Target | undefined {
  if (typeof value !== "string") return undefined;
  const at = value.indexOf("__");
  const upstream = at > 0 ? upstreams.get(value.slice(0, at)) : undefined;
  return upstream && { upstream, local: value.slice(at + 2) };
}

export const qualifyUri = (upstream: UpstreamConfig, uri: string): string =>
  uri.startsWith("ui://") ? `ui://${upstream.name}/${uri.slice(5)}` : `${upstream.name}+${uri}`;

export function resolveUri(upstreams: Upstreams, uri: unknown): Target | undefined {
  if (typeof uri !== "string") return undefined;
  const match = uri.startsWith("ui://") ? /^ui:\/\/([^/]+)\/(.*)$/s.exec(uri) : /^([a-z][a-z0-9-]*)\+(.*)$/s.exec(uri);
  const upstream = match ? upstreams.get(match[1]!) : undefined;
  if (!upstream) return undefined;
  return { upstream, local: uri.startsWith("ui://") ? `ui://${match![2]}` : match![2]! };
}

/** MCP Apps metadata on a tool names the view resource, under either of its two keys. */
function qualifyMeta(upstream: UpstreamConfig, meta: any): any {
  if (!meta) return meta;
  const out = { ...meta };
  if (typeof meta.ui?.resourceUri === "string") out.ui = { ...meta.ui, resourceUri: qualifyUri(upstream, meta.ui.resourceUri) };
  if (typeof meta["ui/resourceUri"] === "string") out["ui/resourceUri"] = qualifyUri(upstream, meta["ui/resourceUri"]);
  return out;
}

export const qualifyListItem: Record<string, (upstream: UpstreamConfig, item: any) => unknown> = {
  tools: (upstream, tool) => ({
    ...tool,
    name: qualifyName(upstream, tool.name),
    ...(tool._meta && { _meta: qualifyMeta(upstream, tool._meta) }),
  }),
  prompts: (upstream, prompt) => ({ ...prompt, name: qualifyName(upstream, prompt.name) }),
  resources: (upstream, resource) => ({ ...resource, uri: qualifyUri(upstream, resource.uri) }),
  resourceTemplates: (upstream, template) => ({ ...template, uriTemplate: qualifyUri(upstream, template.uriTemplate) }),
};

function qualifyBlock(upstream: UpstreamConfig, block: any): any {
  if (block?.type === "resource_link") return { ...block, uri: qualifyUri(upstream, block.uri) };
  if (block?.type === "resource" && block.resource) {
    return { ...block, resource: { ...block.resource, uri: qualifyUri(upstream, block.resource.uri) } };
  }
  return block;
}

/**
 * Rewrites the URIs and task ids in a result of tools/call, prompts/get, resources/read
 * or tasks/*. `structuredContent` and free text are the tool's own and are left alone.
 */
export function qualifyResult(upstream: UpstreamConfig, result: any): any {
  if (!result) return result;
  const out = { ...result };
  if (Array.isArray(result.content)) out.content = result.content.map((b: any) => qualifyBlock(upstream, b));
  if (Array.isArray(result.messages)) {
    out.messages = result.messages.map((m: any) => ({ ...m, content: qualifyBlock(upstream, m.content) }));
  }
  if (Array.isArray(result.contents)) {
    out.contents = result.contents.map((c: any) => ({ ...c, uri: qualifyUri(upstream, c.uri) }));
  }
  if (typeof result.taskId === "string") out.taskId = qualifyName(upstream, result.taskId);
  // A completed task carries the tool result inside it.
  if (result.result) out.result = qualifyResult(upstream, result.result);
  if (result._meta) out._meta = qualifyMeta(upstream, result._meta);
  return out;
}
