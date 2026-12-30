'use client';

import { useEffect } from 'react';
import { initPerformanceTracker } from '@techstore/types';
import { initDevtools } from '@techstore/devtools';
import { initWebMcp } from '@techstore/webmcp/lazy';

export function PerformanceTracker() {
  useEffect(() => {
    initPerformanceTracker('next');
    initDevtools('next');
    // Aborted on unmount: StrictMode mounts twice, and a tool name can be registered only once.
    const webMcp = new AbortController();
    void initWebMcp({ signal: webMcp.signal });
    return () => webMcp.abort();
  }, []);

  return null;
}
