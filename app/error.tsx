"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="oops"><h1>The board didn&apos;t load</h1><p>The schedule data couldn&apos;t be reached.</p><button className="go" onClick={reset}>Try again</button></main>;
}
