import { CATEGORY_IDS, type CategoryId, type Engagement, type Entity } from "@interval/shared";
import { categoryHintsFor } from "./entities";

/**
 * Heuristic categoriser used when no LLM is configured (and as a prior for the LLM).
 * Scores each category from keyword hits, entity hints and the source's default category.
 */
const KEYWORDS: Record<CategoryId, RegExp[]> = {
  ai: [
    /\b(ai|a\.i\.|artificial intelligence|machine learning|ml|neural|llms?|language models?|chatbots?|gpt|transformer|inference|fine-?tun\w*|embeddings?|multimodal|reasoning model|agents?|agentic|diffusion|benchmark|training run|open-weights?)\b/i,
  ],
  software: [
    /\b(programming|developers?|devs?|framework|library|compiler|runtime|api|sdk|typescript|javascript|python|rust|golang|java|kotlin|swift|database|postgres|sqlite|ide|editor|refactor\w*|testing|ci\/cd|web ?dev|frontend|backend|release notes|changelog|version \d|v\d+\.\d+)\b/i,
  ],
  opensource: [/\b(open[- ]source|oss|github|repository|repo|maintainers?|license|licensing|gpl|apache 2|mit license|fork(ed)?|contributors?|foundation)\b/i],
  security: [
    /\b(security|vulnerabilit\w+|cve-\d+|exploit\w*|zero[- ]day|breach\w*|hack(ed|ers?|ing)?|ransomware|malware|phishing|attack(ers?)?|patch(es|ed)?|threat|leak(ed)?|backdoor|spyware|botnet|infostealer|encryption|cryptograph\w*|post-quantum|authentication|passwords?)\b/i,
  ],
  hardware: [
    /\b(chips?|semiconductors?|gpus?|cpus?|processor|silicon|nvidia|amd|intel|tsmc|arm|risc-v|device|laptop|smartphone|phone|tablet|wearable|headset|robot\w*|battery|(?<!post-)quantum|hardware|fab|nanometer|\dnm)\b/i,
  ],
  startups: [
    /\b(startups?|raises?|raised|funding|series [a-e]|seed round|valuation|venture|vc|investors?|acquir\w+|acquisition|ipo|founders?|unicorn|y combinator|yc|launch(es|ed)?)\b/i,
  ],
  cloud: [
    /\b(cloud|aws|azure|gcp|google cloud|kubernetes|k8s|docker|containers?|serverless|data ?cent(er|re)s?|cdn|edge|infrastructure|devops|outage|downtime|storage|compute|region)\b/i,
  ],
  bigtech: [
    /\b(apple|google|alphabet|microsoft|amazon|meta|facebook|instagram|whatsapp|tiktok|bytedance|antitrust|regulat\w+|lawsuit|sued|ftc|doj|european commission|eu|dma|layoffs?|earnings|ceo)\b/i,
  ],
};

export interface ClassifyInput {
  title: string;
  text: string;
  entities: Entity[];
  sourceCategory?: CategoryId | null;
}

export function classify(input: ClassifyInput): { category: CategoryId; categories: CategoryId[] } {
  const scores = Object.fromEntries(CATEGORY_IDS.map((c) => [c, 0])) as Record<CategoryId, number>;
  for (const cat of CATEGORY_IDS) {
    for (const re of KEYWORDS[cat]) {
      const g = new RegExp(re.source, "gi");
      scores[cat] += (input.title.match(g)?.length ?? 0) * 2.5;
      scores[cat] += Math.min(3, input.text.match(g)?.length ?? 0) * 0.6;
    }
  }
  for (const hint of categoryHintsFor(input.entities)) scores[hint] += 1.5;
  if (input.sourceCategory) scores[input.sourceCategory] += 1.8;

  const ranked = CATEGORY_IDS.map((c) => [c, scores[c]] as const).sort((a, b) => b[1] - a[1]);
  const [top] = ranked;
  const category: CategoryId = top && top[1] > 0 ? top[0] : (input.sourceCategory ?? "software");
  const secondary = ranked
    .filter(([c, s]) => c !== category && s >= Math.max(2, (top?.[1] ?? 0) * 0.5))
    .slice(0, 2)
    .map(([c]) => c);
  return { category, categories: [category, ...secondary] };
}

/** 0–1 popularity from engagement counts (log-scaled). */
export function popularityFrom(e: Engagement | null | undefined): number {
  if (!e) return 0;
  const points = e.points ? Math.min(1, Math.log10(e.points + 1) / 3.3) : 0; // ~2000 pts → 1
  const comments = e.comments ? Math.min(1, Math.log10(e.comments + 1) / 3) : 0; // ~1000 comments → 1
  const stars = e.stars ? Math.min(1, Math.log10(e.stars + 1) / 4) : 0; // ~10k stars → 1
  return Math.max(points * 0.7 + comments * 0.3, stars);
}

const IMPACT_PATTERNS: [RegExp, number][] = [
  [/\b(launch(es|ed)?|unveil\w*|announc\w+|introduc\w+|releas(es|ed)|general availability|GA)\b/i, 0.08],
  [/\b(acquir\w+|acquisition|merger|buys?)\b/i, 0.12],
  [/\b(raises?|funding|valuation|IPO)\b/i, 0.06],
  [/\b(breach\w*|zero[- ]day|actively exploited|ransomware|critical vulnerability|outage)\b/i, 0.12],
  [/\b(lawsuit|antitrust|ban(s|ned)?|regulat\w+|fine[sd]?)\b/i, 0.08],
  [/\b(open[- ]sourc\w+|open-weights?)\b/i, 0.05],
  [/\$\d+(\.\d+)?\s?(billion|bn|b)\b/i, 0.1],
];

const MINOR_PATTERNS = /\b(deal|discount|sale|best .* to buy|review:|hands-on|podcast|newsletter|weekly roundup|how to|guide|tips)\b/i;

export interface ImportanceInput {
  title: string;
  sourceCount: number;
  popularity: number;
  sourceWeight: number;
  entities: Entity[];
}

/** Heuristic importance in 0–1. The LLM overrides this when available. */
export function heuristicImportance(i: ImportanceInput): number {
  let score = 0.14 + i.sourceWeight * 0.22;
  score += Math.min(0.3, Math.log2(Math.max(1, i.sourceCount)) * 0.12);
  score += i.popularity * 0.22;
  for (const [re, w] of IMPACT_PATTERNS) if (re.test(i.title)) score += w;
  const majors = i.entities.filter((e) => e.type === "company").length;
  score += Math.min(0.08, majors * 0.03);
  if (MINOR_PATTERNS.test(i.title)) score -= 0.15;
  // Community discussion threads and questions are rarely industry news on their own.
  if (/^(ask|tell|show|launch) hn\b/i.test(i.title)) score -= 0.14;
  if (/\?\s*$/.test(i.title)) score -= 0.06;
  if (/\(\d{4}\)\s*$/.test(i.title)) score -= 0.12; // HN reposts of older articles, e.g. "… (2019)"
  return Math.max(0.05, Math.min(1, score));
}

/** A factual one-liner describing why a story is surfacing — used when there is no AI analysis. */
export function signalLine(opts: {
  sourceCount: number;
  engagement: Engagement | null | undefined;
  entities: Entity[];
  primarySource: string;
}): string {
  const parts: string[] = [];
  parts.push(opts.sourceCount > 1 ? `Covered by ${opts.sourceCount} sources` : `Reported by ${opts.primarySource}`);
  const e = opts.engagement;
  if (e?.points) parts.push(`${e.points.toLocaleString("en-US")} points${e.comments ? ` · ${e.comments.toLocaleString("en-US")} comments` : ""} on Hacker News`);
  if (e?.stars) parts.push(`${e.stars.toLocaleString("en-US")} GitHub stars`);
  const names = opts.entities.slice(0, 3).map((x) => x.name);
  if (names.length) parts.push(`Mentions ${names.join(", ")}`);
  return parts.join(" · ");
}
