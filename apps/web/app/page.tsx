import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/dashboard";

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-[80vh]" aria-busy="true" />}>
      <Dashboard />
    </Suspense>
  );
}
