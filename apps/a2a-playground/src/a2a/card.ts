/** Agent cards: what ours say, and what we require of someone else's (the SDK does not check). */
import type { AgentCard, AgentSkill } from "@a2a-js/sdk";

export interface Skill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples?: string[];
}

export function agentCard(info: { name: string; description: string; url: string; skills: Skill[] }): AgentCard {
  return {
    name: info.name,
    description: info.description,
    version: "0.1.0",
    supportedInterfaces: [{ url: `${info.url}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "" }],
    capabilities: { streaming: true, pushNotifications: false, extensions: [] },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: info.skills.map(
      (skill): AgentSkill => ({ examples: [], inputModes: [], outputModes: [], securityRequirements: [], ...skill }),
    ),
    provider: undefined,
    securitySchemes: {},
    securityRequirements: [],
    signatures: [],
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The fields the 1.0 proto marks REQUIRED. An empty list means the card is usable. */
export function validateCard(raw: unknown): string[] {
  if (!isObject(raw)) return ["the card is not a JSON object"];
  const problems: string[] = [];
  const text = (object: Record<string, unknown>, key: string, at = "") => {
    if (typeof object[key] !== "string" || object[key] === "") problems.push(`${at}${key} must be a non-empty string`);
  };
  const list = (object: Record<string, unknown>, key: string, at = ""): unknown[] => {
    const value = object[key];
    if (Array.isArray(value) && value.length > 0) return value;
    problems.push(`${at}${key} must be a non-empty array`);
    return [];
  };

  for (const key of ["name", "description", "version"]) text(raw, key);
  if (!isObject(raw.capabilities)) problems.push("capabilities must be an object");
  list(raw, "defaultInputModes");
  list(raw, "defaultOutputModes");
  list(raw, "supportedInterfaces").forEach((entry, i) => {
    const at = `supportedInterfaces[${i}].`;
    if (!isObject(entry)) return void problems.push(`${at.slice(0, -1)} must be an object`);
    text(entry, "protocolBinding", at);
    text(entry, "protocolVersion", at);
    if (!/^https?:\/\//.test(String(entry.url))) problems.push(`${at}url must be an http(s) URL`);
  });
  list(raw, "skills").forEach((skill, i) => {
    const at = `skills[${i}].`;
    if (!isObject(skill)) return void problems.push(`${at.slice(0, -1)} must be an object`);
    for (const key of ["id", "name", "description"]) text(skill, key, at);
    if (!Array.isArray(skill.tags)) problems.push(`${at}tags must be an array`);
  });
  return problems;
}
