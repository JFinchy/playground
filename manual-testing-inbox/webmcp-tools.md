# WebMCP storefront tools

Branch: `JFinchy/swarm-webmcp`
Files changed: `packages/webmcp/` (new), `pnpm-lock.yaml`

Suggested tier in `PRIORITIES.md`: **Minor** (nothing wires it into an app yet). The line was not
added from this branch; the coordinator owns that file.

## What to verify

Automated tests call the tools themselves. Nobody has yet watched a real agent find and use them,
looked at the confirmation dialog, or enabled the feature the way a user would.

## Steps

1. In Google Chrome, open `chrome://flags/#enable-webmcp-testing`, set it to Enabled, relaunch.
2. Run `pnpm --filter @techstore/webmcp dev` and open
   <http://localhost:3900/?confirm=add_to_cart>.
3. Check the line under "Call a tool" says `5 tools on document.modelContext (this browser’s own
   API).`
4. Pick `add_to_cart`, press **Call**, read the dialog, press **Cancel**. Repeat and press
   **Confirm**.
5. Optional: install Chrome's "Model Context Tool Inspector" extension (linked from
   <https://developer.chrome.com/docs/ai/webmcp>) and ask it, in words, to add the keyboard to the
   cart and apply SAVE10. It needs your own model API key, and it calls a paid service.

## Pass criteria

- Step 3 names `document.modelContext` and the browser's own API, not the test double.
- The dialog names the product and price, Cancel has the focus and adds nothing, Confirm adds one.
- If you do step 5: the agent picks the right tools and the page shows what it did.
