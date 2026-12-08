'use client';

import { useEffect } from 'react';
import { initPerformanceTracker } from '@techstore/types';
import { initDevtools } from '@techstore/devtools';

export function PerformanceTracker() {
  useEffect(() => {
    initPerformanceTracker('next');
    initDevtools('next');
  }, []);

  return null;
}
