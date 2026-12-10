import { useSyncExternalStore } from 'react';

// true on the client, false during SSR/hydration: avoids a hydration mismatch on
// persisted cart state without a setState-in-effect round trip.
const noopSubscribe = () => () => {};
export const useIsClient = () =>
  useSyncExternalStore(noopSubscribe, () => true, () => false);
