import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyView } from "@/components/account/verify-view";

export const metadata: Metadata = { title: "Signing in", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <VerifyView />
    </Suspense>
  );
}
