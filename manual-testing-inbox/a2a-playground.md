# A2A playground

Branch: `JFinchy/swarm-a2a`
Files changed: `apps/a2a-playground/` (new), `pnpm-lock.yaml`

## What to verify

Three scripted agents talk over A2A 1.0 and act on the store through mcp-gateway, with a
timeline of every hop. The automated tests drive it with our own client and the official
SDK, and an agent has run the demo, the chat and the page (headless Chromium). No person
has, and no third-party A2A client has connected to it.

## Steps

1. `pnpm --filter a2a-playground cli chat`
2. Type `buy a mouse`, then `2`, then `SAVE10`, then `yes`.
3. Type `/trace`, and open the URL it prints.
4. Type `buy a mouse`, then `/cancel`.
5. Open `http://127.0.0.1:3850`. One chat session is one conversation: open it and look, in
   light and dark mode and in a narrow window.
6. `/quit`, then `A2A_SKIP=checkout pnpm --filter a2a-playground cli chat` and type
   `buy a keyboard`.

## Pass criteria

- Step 2: two questions (which mouse, then confirm), a discounted total after `SAVE10`, and
  a confirmed basket. Progress lines from `catalogue` and `checkout` appear along the way.
- Step 3: the text and the page both show user → shopper → catalogue/checkout →
  mcp-gateway → techstore, nested, and the bars line up with the order of events.
- Step 4: `[canceled]`, and the timeline shows the cancel passed on to the catalogue.
- Step 6: the task fails and names the address of the agent that did not answer.
- Step 5: in a narrow window the table scrolls sideways by itself, not the whole page.
- Nothing you typed appears on the page or in `http://127.0.0.1:3850/traces`.
- After `/quit`, `lsof -nP -iTCP:3850-3856 -sTCP:LISTEN` prints nothing.
