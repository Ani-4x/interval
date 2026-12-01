import type { CategoryId } from "@interval/shared";

export type SourceKind = "rss" | "hackernews" | "github-search";

export interface SourceDefinition {
  slug: string;
  name: string;
  kind: SourceKind;
  url: string;
  homepage: string;
  defaultCategory?: CategoryId;
  /** Editorial authority (0–1): official/primary sources > editorial > aggregators. */
  weight: number;
  config?: {
    /** Max items taken from one fetch (keeps high-volume feeds like arXiv in check). */
    maxItems?: number;
    /** Regex (case-insensitive) — items whose title matches are skipped (e.g. nightly builds). */
    exclude?: string;
    /** Regex (case-insensitive) — if set, only items whose title matches are kept. */
    include?: string;
    /** Hacker News: minimum points. */
    minPoints?: number;
    /** Prefix item titles (used for release feeds whose titles are bare version numbers). */
    titlePrefix?: string;
    /** RSS only: skip items tagged with any of these publisher categories (case-insensitive). */
    excludeCategories?: string[];
  };
}

const PRERELEASE = "(canary|nightly|alpha|beta|\\brc\\b|-rc|preview|insiders|dev\\d|snapshot)";

/**
 * The source catalog. Add a new feed by appending an entry — no other code changes needed.
 * All sources are public RSS/Atom feeds or documented public APIs. Only titles, short excerpts and
 * links are stored; readers are always sent to the original publisher.
 */
export const SOURCE_CATALOG: SourceDefinition[] = [
  // ── Aggregators & community ────────────────────────────────────────────────
  {
    slug: "hacker-news",
    name: "Hacker News",
    kind: "hackernews",
    url: "https://hn.algolia.com/api/v1/search_by_date",
    homepage: "https://news.ycombinator.com",
    weight: 0.45,
    config: { minPoints: 80, maxItems: 120 },
  },
  {
    slug: "github-rising",
    name: "GitHub (rising repositories)",
    kind: "github-search",
    url: "https://api.github.com/search/repositories",
    homepage: "https://github.com",
    defaultCategory: "opensource",
    weight: 0.4,
    config: { maxItems: 15 },
  },
  // ── Editorial ─────────────────────────────────────────────────────────────
  {
    slug: "techcrunch",
    name: "TechCrunch",
    kind: "rss",
    url: "https://techcrunch.com/feed/",
    homepage: "https://techcrunch.com",
    defaultCategory: "startups",
    weight: 0.75,
  },
  {
    slug: "the-verge",
    name: "The Verge",
    kind: "rss",
    url: "https://www.theverge.com/rss/index.xml",
    homepage: "https://www.theverge.com",
    defaultCategory: "bigtech",
    weight: 0.75,
    config: { exclude: String.raw`(\bdeals?\b|best .* to buy|gift guide|\d+% off|\$\d+ off|\bdiscount|\bon sale\b|lowest price)` },
  },
  {
    slug: "ars-technica",
    name: "Ars Technica",
    kind: "rss",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    homepage: "https://arstechnica.com",
    weight: 0.78,
  },
  {
    slug: "bleepingcomputer",
    name: "BleepingComputer",
    kind: "rss",
    url: "https://www.bleepingcomputer.com/feed/",
    homepage: "https://www.bleepingcomputer.com",
    defaultCategory: "security",
    weight: 0.72,
  },
  {
    slug: "krebs",
    name: "Krebs on Security",
    kind: "rss",
    url: "https://krebsonsecurity.com/feed/",
    homepage: "https://krebsonsecurity.com",
    defaultCategory: "security",
    weight: 0.8,
  },
  // ── Research ──────────────────────────────────────────────────────────────
  {
    slug: "arxiv-cs-ai",
    name: "arXiv cs.AI",
    kind: "rss",
    url: "https://rss.arxiv.org/rss/cs.AI",
    homepage: "https://arxiv.org/list/cs.AI/recent",
    defaultCategory: "ai",
    weight: 0.5,
    config: { maxItems: 12, exclude: "replace|cross-list" },
  },
  {
    slug: "arxiv-cs-lg",
    name: "arXiv cs.LG",
    kind: "rss",
    url: "https://rss.arxiv.org/rss/cs.LG",
    homepage: "https://arxiv.org/list/cs.LG/recent",
    defaultCategory: "ai",
    weight: 0.5,
    config: { maxItems: 10 },
  },
  // ── Official engineering & company blogs ──────────────────────────────────
  {
    slug: "openai-news",
    name: "OpenAI",
    kind: "rss",
    url: "https://openai.com/news/rss.xml",
    homepage: "https://openai.com/news",
    defaultCategory: "ai",
    weight: 0.95,
    // The feed mixes news with customer case studies, courses and webinars (tagged by OpenAI itself).
    config: { excludeCategories: ["Story", "Startup", "OpenAI Academy", "Webinar", "Webinars", "Guides", "Demos", "AI Adoption", "Applied AI"] },
  },
  { slug: "google-ai-blog", name: "Google AI Blog", kind: "rss", url: "https://blog.google/technology/ai/rss/", homepage: "https://blog.google/technology/ai/", defaultCategory: "ai", weight: 0.9 },
  { slug: "huggingface-blog", name: "Hugging Face Blog", kind: "rss", url: "https://huggingface.co/blog/feed.xml", homepage: "https://huggingface.co/blog", defaultCategory: "ai", weight: 0.8 },
  { slug: "nvidia-blog", name: "NVIDIA Blog", kind: "rss", url: "https://blogs.nvidia.com/feed/", homepage: "https://blogs.nvidia.com", defaultCategory: "hardware", weight: 0.85 },
  { slug: "github-blog", name: "The GitHub Blog", kind: "rss", url: "https://github.blog/feed/", homepage: "https://github.blog", defaultCategory: "software", weight: 0.88 },
  { slug: "github-changelog", name: "GitHub Changelog", kind: "rss", url: "https://github.blog/changelog/feed/", homepage: "https://github.blog/changelog/", defaultCategory: "software", weight: 0.7, config: { maxItems: 15 } },
  { slug: "cloudflare-blog", name: "Cloudflare Blog", kind: "rss", url: "https://blog.cloudflare.com/rss/", homepage: "https://blog.cloudflare.com", defaultCategory: "cloud", weight: 0.85 },
  { slug: "aws-news", name: "AWS News Blog", kind: "rss", url: "https://aws.amazon.com/blogs/aws/feed/", homepage: "https://aws.amazon.com/blogs/aws/", defaultCategory: "cloud", weight: 0.85 },
  { slug: "google-cloud-blog", name: "Google Cloud Blog", kind: "rss", url: "https://cloudblog.withgoogle.com/rss/", homepage: "https://cloud.google.com/blog", defaultCategory: "cloud", weight: 0.82 },
  { slug: "meta-engineering", name: "Engineering at Meta", kind: "rss", url: "https://engineering.fb.com/feed/", homepage: "https://engineering.fb.com", defaultCategory: "software", weight: 0.85 },
  { slug: "apple-newsroom", name: "Apple Newsroom", kind: "rss", url: "https://www.apple.com/newsroom/rss-feed.rss", homepage: "https://www.apple.com/newsroom/", defaultCategory: "bigtech", weight: 0.9 },
  { slug: "microsoft-devblogs", name: "Microsoft Developer Blogs", kind: "rss", url: "https://devblogs.microsoft.com/feed/", homepage: "https://devblogs.microsoft.com", defaultCategory: "software", weight: 0.8, config: { maxItems: 20 } },
  { slug: "rust-blog", name: "Rust Blog", kind: "rss", url: "https://blog.rust-lang.org/feed.xml", homepage: "https://blog.rust-lang.org", defaultCategory: "software", weight: 0.85 },
  { slug: "kubernetes-blog", name: "Kubernetes Blog", kind: "rss", url: "https://kubernetes.io/feed.xml", homepage: "https://kubernetes.io/blog/", defaultCategory: "cloud", weight: 0.85 },
  { slug: "nodejs-blog", name: "Node.js Blog", kind: "rss", url: "https://nodejs.org/en/feed/blog.xml", homepage: "https://nodejs.org/en/blog", defaultCategory: "software", weight: 0.85, config: { exclude: PRERELEASE } },
  { slug: "mozilla-hacks", name: "Mozilla Hacks", kind: "rss", url: "https://hacks.mozilla.org/feed/", homepage: "https://hacks.mozilla.org", defaultCategory: "opensource", weight: 0.8 },
  // ── Official product release feeds (GitHub Releases Atom) ─────────────────
  ...(
    [
      ["vercel/next.js", "Next.js", "software"],
      ["facebook/react", "React", "software"],
      ["nodejs/node", "Node.js", "software"],
      ["microsoft/TypeScript", "TypeScript", "software"],
      ["denoland/deno", "Deno", "software"],
      ["oven-sh/bun", "Bun", "software"],
      ["vitejs/vite", "Vite", "software"],
      ["rust-lang/rust", "Rust", "software"],
      ["golang/go", "Go", "software"],
      ["kubernetes/kubernetes", "Kubernetes", "cloud"],
      ["ollama/ollama", "Ollama", "ai"],
      ["pytorch/pytorch", "PyTorch", "ai"],
      ["huggingface/transformers", "Transformers", "ai"],
      ["astral-sh/uv", "uv", "software"],
    ] as const
  ).map(
    ([repo, label, category]): SourceDefinition => ({
      slug: `gh-releases-${repo.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
      name: `${label} releases`,
      kind: "rss",
      url: `https://github.com/${repo}/releases.atom`,
      homepage: `https://github.com/${repo}/releases`,
      defaultCategory: category,
      weight: 0.7,
      config: { maxItems: 5, exclude: PRERELEASE, titlePrefix: `${label} ` },
    }),
  ),
];
