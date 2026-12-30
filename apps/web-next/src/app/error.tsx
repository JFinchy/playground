'use client';

/** The pages fetch from api-rest on the server; this is what a failed fetch shows. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-4 text-center text-red-500">
      <p>Error loading products. Is the API running?</p>
      <button onClick={reset} className="mt-2 underline">
        Try again
      </button>
    </div>
  );
}
