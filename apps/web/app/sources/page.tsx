import type { Metadata } from "next";
import { SourcesView } from "@/components/search/sources-view";

export const metadata: Metadata = { title: "Sources & data status" };

export default function SourcesPage() {
  return <SourcesView />;
}
