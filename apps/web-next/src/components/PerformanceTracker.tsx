'use client';

import { useEffect } from 'react';
import { initPerformanceTracker } from '@techstore/types';

export function PerformanceTracker() {
  useEffect(() => {
    initPerformanceTracker('next');
  }, []);

  return null;
}
