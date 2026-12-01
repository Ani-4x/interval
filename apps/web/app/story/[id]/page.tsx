import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIES } from "@interval/shared";
import { StoryView } from "@/components/story/story-view";
import { fetchStory, indexingAllowed } from "@/lib/server-api";

type Props = { params: Promise<{ id: string }> };

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchStory(id);
  if (result.kind === "not_found") notFound();
  if (result.kind === "unavailable") return { title: "Story", robots: { index: false } };

  const story = result.data.story;
  const description = clip(story.summary || story.signal, 200);
  const path = `/story/${story.id}`;
  return {
    title: story.title,
    description,
    alternates: { canonical: path },
    // Demo stories are fictional: never indexed. Everything else follows the site-wide indexing setting.
    robots: story.isDemo || !indexingAllowed() ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      type: "article",
      title: story.title,
      description,
      url: path,
      siteName: "Interval",
      publishedTime: story.publishedAt,
      modifiedTime: story.updatedAt,
      section: CATEGORIES[story.category].label,
      tags: story.entities.slice(0, 6).map((e) => e.name),
    },
    twitter: { card: "summary", title: story.title, description },
    other: { "interval:source": story.primarySource, "interval:original-url": story.primaryUrl },
  };
}

export default async function StoryPage({ params }: Props) {
  const { id } = await params;
  const result = await fetchStory(id);
  // Unknown, deleted (retention) or hidden (demo) stories get a real 404.
  if (result.kind === "not_found") notFound();
  // The story is server-rendered when the API answers; on an API outage the client view fetches and
  // shows its own error/retry state instead of a misleading 404.
  return <StoryView id={id} initialData={result.kind === "ok" ? result.data : undefined} />;
}
