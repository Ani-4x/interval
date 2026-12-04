import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthView } from "@/components/account/auth-view";

export const metadata: Metadata = { title: "Create an account", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <AuthView mode="signup" />
    </Suspense>
  );
}
