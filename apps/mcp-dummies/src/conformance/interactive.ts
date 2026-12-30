import assert from "node:assert/strict";
import { ProtocolError, type Client, type ClientOptions, type ElicitResult } from "@modelcontextprotocol/client";
import { eventually, okText, rejectsWithCode, type Check, type CheckContext } from "./harness.js";

const check = (id: string, capability: string, run: Check["run"], proxy?: string): Check => ({
  id: `interactive.${id}`,
  server: "interactive",
  capability,
  run,
  proxy,
});

const ELICITS: ClientOptions = { capabilities: { elicitation: { form: {}, url: {} } } };

interface Asked {
  mode?: string;
  message: string;
  url?: string;
}

/** A client that answers each elicitation with the next scripted response. */
async function answering(t: CheckContext, ...answers: ElicitResult[]) {
  const asked: Asked[] = [];
  const client = await t.connect(ELICITS, (c) =>
    c.setRequestHandler("elicitation/create", (request) => {
      asked.push(request.params as Asked);
      const answer = answers.shift();
      assert.ok(answer, `unexpected extra elicitation: ${request.params.message}`);
      return answer;
    }),
  );
  return { client, asked };
}

interface InputRequired {
  resultType?: string;
  inputRequests?: Record<string, unknown>;
  requestState?: string;
}

/** One manual round: returns an `input_required` result as it is instead of answering it. */
async function round(client: Client, name: string, retry: { inputResponses?: unknown; requestState?: string } = {}) {
  // The retry fields are not in the params type, but go on the wire as given.
  const params = { name, arguments: {}, ...retry };
  return client.callTool(params, { allowInputRequired: true });
}

const MRTR =
  "inputRequests, inputResponses and requestState must pass through unchanged, and the retry must reach the same upstream server.";

export const interactiveChecks: Check[] = [
  check(
    "elicitation.form",
    "elicitation, form mode (input_required)",
    async (t) => {
      const { client, asked } = await answering(t, { action: "accept", content: { name: "Ada", seats: 2 } });
      const text = okText(await client.callTool({ name: "book_table", arguments: {} }));
      assert.equal(text, "booked 2 for Ada");
      assert.equal(asked.length, 1);
    },
    MRTR,
  ),
  check(
    "elicitation.decline",
    "elicitation decline",
    async (t) => {
      const { client } = await answering(t, { action: "decline" });
      assert.equal(okText(await client.callTool({ name: "book_table", arguments: {} })), "not booked: decline");
    },
    MRTR,
  ),
  check(
    "elicitation.url",
    "elicitation, URL mode",
    async (t) => {
      const { client, asked } = await answering(t, { action: "accept" });
      assert.equal(okText(await client.callTool({ name: "authorize", arguments: {} })), "authorization: accept");
      assert.equal(asked[0]?.mode, "url");
      assert.match(asked[0]?.url ?? "", /^https:\/\/example\.com\//);
    },
    MRTR,
  ),
  check(
    "elicitation.request-state",
    "multi round-trip requestState, integrity protected",
    async (t) => {
      const client = await t.connect(ELICITS);
      const name = "wizard";
      const accept = (content: Record<string, string>) => ({ action: "accept", content });
      const first = (await round(client, name)) as unknown as InputRequired;
      assert.equal(first.resultType, "input_required");
      assert.ok(first.inputRequests?.colour, "no colour request");
      const second = (await round(client, name, {
        inputResponses: { colour: accept({ colour: "teal" }) },
        requestState: first.requestState,
      })) as unknown as InputRequired;
      assert.ok(second.inputRequests?.size, "no size request");
      assert.ok(second.requestState, "second round carried no requestState");
      const inputResponses = { size: accept({ size: "large" }) };
      await rejectsWithCode(round(client, name, { inputResponses, requestState: `${second.requestState}x` }), -32602);
      assert.equal(okText(await round(client, name, { inputResponses, requestState: second.requestState })), "large teal");
    },
    MRTR,
  ),
  check(
    "elicitation.missing-capability",
    "refusal to elicit from a client without the capability (-32021)",
    async (t) => {
      const client = await t.connect();
      const { tools } = await client.listTools();
      assert.ok(tools.some((tool) => tool.name === "book_table"), "book_table is not listed");
      await rejectsWithCode(client.callTool({ name: "book_table", arguments: {} }), -32021);
    },
    "A gateway that declares its own capabilities upstream turns this error into an elicitation the client cannot answer.",
  ),
  check(
    "mrtr.prompts-get",
    "input_required from prompts/get",
    async (t) => {
      const { client } = await answering(t, { action: "accept", content: { topic: "otters" } });
      const result = await client.getPrompt({ name: "ask_topic" });
      const [message] = result.messages;
      assert.ok(message?.content.type === "text" && message.content.text.includes("otters"));
    },
    MRTR,
  ),
  check(
    "mrtr.resources-read",
    "input_required from resources/read",
    async (t) => {
      const { client } = await answering(t, { action: "accept", content: { confirm: true } });
      const [entry] = (await client.readResource({ uri: "secret://vault" })).contents;
      assert.ok(entry && "text" in entry && entry.text === "the vault is open");
    },
    MRTR,
  ),
  check(
    "progress",
    "notifications/progress",
    async (t) => {
      const client = await t.connect();
      const seen: number[] = [];
      okText(
        await client.callTool(
          { name: "count", arguments: { to: 3 } },
          { onprogress: (p) => seen.push(p.progress) },
        ),
      );
      assert.deepEqual(seen, [1, 2, 3]);
    },
    "The gateway must keep the response stream open and translate its upstream progressToken back to the client's.",
  ),
  check(
    "cancellation",
    "cancellation by closing the response stream",
    async (t) => {
      const client = await t.connect();
      const job = `job-${process.pid}-${Date.now()}`;
      const abort = new AbortController();
      let progressed = false;
      const call = client.callTool(
        { name: "long_job", arguments: { job } },
        { signal: abort.signal, onprogress: () => void (progressed = true) },
      );
      call.catch(() => {});
      await eventually(() => (progressed ? true : undefined), "the job reported progress");
      abort.abort();
      await assert.rejects(call, (error) => !(error instanceof ProtocolError));
      await eventually(async () => {
        const status = okText(await client.callTool({ name: "job_status", arguments: { job } }));
        return status === "cancelled" ? status : undefined;
      }, "the server saw the cancellation");
    },
    "When the client closes its stream the gateway must close the matching upstream stream; a gateway that buffers responses never notices.",
  ),
];
