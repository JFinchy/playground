'use client';

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';

/** The pages fetch from api-rest on the server; this is what a failed fetch shows. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  // `reset` alone re-renders the same failed response; ask the server again too.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });
  return (
    <div className="p-4 text-center text-red-500">
      <p>Error loading products. Is the API running?</p>
      <button onClick={retry} className="mt-2 underline">
        Try again
      </button>
    </div>
  );
}
