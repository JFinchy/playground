/**
 * The agent the user talks to. It does nothing to the store itself: it finds agents by the
 * skills on their cards, hands the catalogue and then checkout a task, and relays their
 * progress, their questions and its own cancellation.
 */
import { hostAgent, type Turn } from "../a2a/host.js";
import { Peer, PeerError } from "../a2a/peer.js";
import { dataOf, dataPart, newMessage, readEvent, textOf, textPart, type State } from "../a2a/wire.js";
import { scriptedBrain, type Brain } from "../brain.js";
import { Tracer } from "../trace.js";
import type { Message } from "@a2a-js/sdk";

export interface ShopperOptions {
  port: number;
  /** Base URLs of the agents it may delegate to (direct configuration, spec 8.2). */
  peers: string[];
  brain?: Brain;
  timeoutMs?: number;
}

type Skill = "find-product" | "buy-product";

interface Memory {
  skill: Skill;
  quantity: number;
  /** The delegate's open task, if there is one. */
  downstream?: { peer: Peer; taskId: string; contextId: string };
}

export function startShopper({ port, peers, brain = scriptedBrain, timeoutMs }: ShopperOptions) {
  const tracer = new Tracer();

  /** Cards are read on every turn, so an agent that went away or came back is noticed. */
  async function discover(skill: Skill, urls: string[], parent: string | undefined): Promise<Peer> {
    const found = await Promise.allSettled(urls.map((url) => Peer.discover(url, { caller: "shopper", tracer, parent, timeoutMs })));
    const match = found.flatMap((r) => (r.status === "fulfilled" && r.value.hasSkill(skill) ? [r.value] : []))[0];
    if (match) return match;
    const why = found.flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
    throw new Error(`No agent offers ${skill}. ${why.join("; ")}`);
  }

  async function delegate(turn: Turn<Memory>, message: Message): Promise<void> {
    const skill = turn.memory.skill!;
    const open = turn.memory.downstream;
    // An open task lives on one agent: go back to that one.
    const peer = await discover(skill, open ? [open.peer.url] : peers, turn.parent);
    if (turn.signal.aborted) return;

    message.taskId = open?.taskId ?? "";
    message.contextId = open?.contextId ?? "";
    let state: State = "unknown";
    let said = "";
    let product: any;
    try {
      for await (const event of peer.stream(message, { parent: turn.parent })) {
        const seen = readEvent(event);
        if (seen.taskId && seen.taskId !== turn.memory.downstream?.taskId) {
          turn.memory.downstream = { peer, taskId: seen.taskId, contextId: seen.contextId ?? "" };
          // Cancelled before the delegate had named its task: pass it on now.
          if (turn.signal.aborted) await peer.cancel(seen.taskId, { parent: turn.parent });
        }
        state = seen.state ?? state;
        const { payload } = event;
        if (payload?.$case === "statusUpdate") {
          said = textOf(payload.value.status?.message);
          if (state === "working" && said) turn.say(`${peer.name}: ${said}`);
        } else if (payload?.$case === "artifactUpdate" && payload.value.artifact) {
          const { artifact, append, lastChunk } = payload.value;
          if (artifact.name === "product") product = dataOf(artifact)?.product;
          else turn.artifact(artifact.name, artifact.parts[0]!, { append, lastChunk });
        }
      }
    } catch (error) {
      const taskId = turn.memory.downstream?.taskId;
      // A delegate that went quiet may still be working.
      if (error instanceof PeerError && error.outcome === "timeout" && taskId) {
        await peer.cancel(taskId, { parent: turn.parent }).catch(() => {});
      }
      throw error;
    }
    if (turn.signal.aborted) return;

    if (state === "input_required") return turn.ask(said);
    if (state !== "completed") return turn.fail(`${peer.name} ${state} the task: ${said}`);
    turn.memory.downstream = undefined;
    if (skill === "buy-product") return turn.complete(said);
    if (!product) return turn.fail(`${peer.name} completed without a product`);
    turn.memory.skill = "buy-product";
    return delegate(turn, newMessage("user", [dataPart({ productId: product.id, quantity: turn.memory.quantity })]));
  }

  return hostAgent<Memory>(
    {
      name: "shopper",
      description: "Buys things from TechStore by delegating to other agents",
      skills: [{ id: "shop", name: "Shop", description: "Find a product and buy it", tags: ["store"], examples: ["buy a mouse", "buy 2 keyboards"] }],
      async run(turn) {
        if (turn.followUp) return delegate(turn, newMessage("user", [textPart(turn.text)]));
        const plan = await brain.plan(turn.text);
        if (turn.signal.aborted) return;
        if (!plan) return turn.reject('I only shop. Try "buy a mouse".');
        turn.memory.skill = "find-product";
        turn.memory.quantity = plan.quantity;
        return delegate(turn, newMessage("user", [dataPart({ query: plan.query })]));
      },
      async onCancel({ downstream }, parent) {
        await downstream?.peer.cancel(downstream.taskId, { parent });
      },
    },
    port,
    tracer,
  );
}
