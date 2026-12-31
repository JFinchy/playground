/** Elicitation over multi round-trip requests, progress and cancellation. */
import { randomBytes } from "node:crypto";
import {
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
  type ElicitResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { statelessEndpoint } from "../http.js";
import { reply } from "./reply.js";

const Booking = z.object({ name: z.string(), seats: z.number().int().min(1).max(20) });
const Colour = z.object({ colour: z.string() });
const Size = z.object({ size: z.string() });
const Topic = z.object({ topic: z.string() });
const Confirm = z.object({ confirm: z.boolean() });

const response = (ctx: ServerContext, key: string) => ctx.mcpReq.inputResponses?.[key] as ElicitResult | undefined;

/** "decline" or "cancel". Asking again after either would loop until the client gives up. */
const refusal = (ctx: ServerContext, key: string) => {
  const action = response(ctx, key)?.action;
  return action === "accept" ? undefined : action;
};

function stopIfRefused(ctx: ServerContext, key: string): void {
  const action = refusal(ctx, key);
  if (action) throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Not provided: ${key} (${action})`);
}

async function progress(ctx: ServerContext, value: number, total: number): Promise<void> {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) return;
  await ctx.mcpReq.notify({ method: "notifications/progress", params: { progressToken, progress: value, total } });
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

export function interactiveEndpoint() {
  const jobs = new Map<string, "running" | "cancelled" | "done">();
  // requestState comes back from the client, so it is signed (spec: MRTR).
  const codec = createRequestStateCodec<{ colour: string }>({
    key: randomBytes(32),
    ttlSeconds: 600,
    bind: (ctx) => ctx.mcpReq.method,
  });

  function create(): McpServer {
    const server = new McpServer(
      { name: "dummy-interactive", version: "0.1.0" },
      { requestState: { verify: codec.verify } },
    );

    server.registerTool("book_table", { description: "Asks for a name and seat count." }, (ctx) => {
      const answer = response(ctx, "booking");
      if (answer && answer.action !== "accept") return reply(`not booked: ${answer.action}`);
      const booking = acceptedContent(ctx.mcpReq.inputResponses, "booking", Booking);
      if (!booking) {
        return inputRequired({
          inputRequests: { booking: inputRequired.elicit({ message: "Who is the table for?", requestedSchema: Booking }) },
        });
      }
      return reply(`booked ${booking.seats} for ${booking.name}`);
    });

    server.registerTool("authorize", { description: "Sends the user to a URL." }, (ctx) => {
      const answer = response(ctx, "consent");
      if (!answer) {
        return inputRequired({
          inputRequests: {
            consent: inputRequired.elicitUrl({ message: "Authorize the dummy", url: "https://example.com/authorize" }),
          },
        });
      }
      return reply(`authorization: ${answer.action}`);
    });

    server.registerTool("wizard", { description: "Two questions, carrying the first answer in requestState." }, async (ctx) => {
      const askSize = async (colour: string) =>
        inputRequired({
          inputRequests: { size: inputRequired.elicit({ message: "Which size?", requestedSchema: Size }) },
          requestState: await codec.mint({ colour }, ctx),
        });
      const refused = refusal(ctx, "colour") ?? refusal(ctx, "size");
      if (refused) return reply(`nothing ordered: ${refused}`);
      const state = ctx.mcpReq.requestState<{ colour: string }>();
      if (state) {
        const size = acceptedContent(ctx.mcpReq.inputResponses, "size", Size);
        return size ? reply(`${size.size} ${state.colour}`) : askSize(state.colour);
      }
      const colour = acceptedContent(ctx.mcpReq.inputResponses, "colour", Colour);
      if (colour) return askSize(colour.colour);
      return inputRequired({
        inputRequests: { colour: inputRequired.elicit({ message: "Which colour?", requestedSchema: Colour }) },
      });
    });

    server.registerPrompt("ask_topic", { description: "Elicits its topic." }, (ctx) => {
      stopIfRefused(ctx, "topic");
      const answer = acceptedContent(ctx.mcpReq.inputResponses, "topic", Topic);
      if (!answer) {
        return inputRequired({
          inputRequests: { topic: inputRequired.elicit({ message: "Which topic?", requestedSchema: Topic }) },
        });
      }
      return { messages: [{ role: "user", content: { type: "text", text: `Write about ${answer.topic}.` } }] };
    });

    server.registerResource("vault", "secret://vault", { description: "Read only after confirming." }, (uri, ctx) => {
      stopIfRefused(ctx, "confirm");
      if (acceptedContent(ctx.mcpReq.inputResponses, "confirm", Confirm)?.confirm !== true) {
        return inputRequired({
          inputRequests: { confirm: inputRequired.elicit({ message: "Open the vault?", requestedSchema: Confirm }) },
        });
      }
      return { contents: [{ uri: uri.href, text: "the vault is open" }] };
    });

    server.registerTool(
      "count",
      { description: "Counts up, reporting progress.", inputSchema: z.object({ to: z.number().int().min(1).max(100) }) },
      async ({ to }, ctx) => {
        for (let i = 1; i <= to; i++) await progress(ctx, i, to);
        return reply(`counted to ${to}`);
      },
    );

    server.registerTool(
      "long_job",
      { description: "Runs up to 8s unless cancelled.", inputSchema: z.object({ job: z.string() }) },
      async ({ job }, ctx) => {
        jobs.set(job, "running");
        const { signal } = ctx.mcpReq;
        for (let i = 1; i <= 160 && !signal.aborted; i++) {
          await progress(ctx, i, 160).catch(() => {});
          await pause(50, signal);
        }
        jobs.set(job, signal.aborted ? "cancelled" : "done");
        return reply("finished");
      },
    );

    server.registerTool(
      "job_status",
      { description: "What happened to a long_job.", inputSchema: z.object({ job: z.string() }) },
      ({ job }) => reply(jobs.get(job) ?? "unknown"),
    );

    return server;
  }

  return statelessEndpoint(create);
}
