import type { Metadata } from "next";
import { Suspense } from "react";
import { UnsubscribeView } from "@/components/account/unsubscribe-view";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <UnsubscribeView />
    </Suspense>
  );
}
