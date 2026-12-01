import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center gap-4 px-4">
      <p className="eyebrow text-accent">404 · Out of range</p>
      <h1 className="text-4xl font-semibold tracking-[-0.03em]">This page isn’t in any interval.</h1>
      <p className="text-muted">The story may have been removed, or the link is wrong.</p>
      <Link href="/" className="text-accent underline-offset-4 hover:underline">
        Back to the briefing
      </Link>
    </div>
  );
}
