# Streamed UI renderer in Phoenix LiveView

Branch: `JFinchy/swarm-phoenix`
Files changed: `packages/stream-ui-phoenix/` (new), `pnpm-lock.yaml`

## What to verify

The stream is drawn by a LiveView process and patched into the browser. The browser tests compare
it with the vanilla renderer and drive it with keys in headless Chromium, but nobody has dragged a
slider with a mouse, used an open dropdown while a stream runs, tried it on a phone, or listened to
it with a screen reader.

## Steps

1. `pnpm --filter @techstore/stream-ui-phoenix dev`, then open
   <http://127.0.0.1:3750/?fixture=product-advisor&speed=0.25>.
2. While it streams, drag the "Budget (USD)" slider back and forth with the mouse.
3. Press Replay. While it streams, open the "Room" dropdown and leave it open for a few seconds.
4. Press Replay again, set speed to 1×, and click "Add to cart" as soon as the first card has one.
5. In DevTools' console run `liveSocket.enableLatencySim(500)`, repeat step 2, then
   `liveSocket.disableLatencySim()`.
6. Open `?fixture=stress-catalog&speed=max` and scroll while it fills.
7. With VoiceOver on, repeat step 4.

## Pass criteria

- The thumb follows the mouse and never jumps back, with or without latency. With latency the
  number beside it trails the thumb and then matches it.
- Note whether the open dropdown closes as options arrive: LiveView blurs a focused select whose
  options change, so it may. That is a limitation to judge, not a surprise.
- The line under the header reads "Action: … from …" after each click, and focus stays on the button.
- The catalogue fills without the page freezing.
