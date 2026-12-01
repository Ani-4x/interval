import crypto from "node:crypto";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  trade: "™",
  copy: "©",
  reg: "®",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1]?.toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

export function stripHtml(input: string): string {
  return input
    .replace(/<(script|style|figure|figcaption)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li|h\d)>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

export function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

/** Removes boilerplate tails commonly appended by feeds ("The post X appeared first on Y", "Read more", "[…]"). */
function stripFeedBoilerplate(input: string): string {
  return input
    .replace(/The post .{0,200}? appeared first on .{0,120}?\.?$/i, "")
    .replace(/\b(Continue reading|Read more|Read the full story)\b.*$/i, "")
    .replace(/\[(…|\.\.\.)\]\s*$/, "…")
    .replace(/Comments\s*$/i, "")
    .trim();
}

/** Feeds sometimes yield arrays or {_: text} objects instead of strings. */
export function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    return asText(v._ ?? v["#text"] ?? v.name ?? "");
  }
  return value == null ? "" : String(value);
}

export function cleanText(value: unknown): string {
  const input = asText(value);
  if (!input) return "";
  return normalizeWhitespace(stripFeedBoilerplate(normalizeWhitespace(decodeEntities(stripHtml(decodeEntities(input))))));
}

/** Truncate on a word boundary, appending an ellipsis. */
export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  const cut = input.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** First N sentences, bounded by max chars. */
export function firstSentences(input: string, count: number, max: number): string {
  const sentences = input.match(/[^.!?]+[.!?]+(\s|$)/g);
  if (!sentences) return truncate(input, max);
  return truncate(sentences.slice(0, count).join("").trim(), max);
}

const TRACKING_PARAMS = /^(utm_|fbclid|gclid|mc_cid|mc_eid|ref$|ref_src|cmpid|guccounter|ncid|sr_share|taid|smid)/i;

export function canonicalizeUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol)) return null;
    url.protocol = "https:";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    // "/post/" and "/post" are the same page, with or without a query string.
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch {
    return null;
  }
}

export function hostnameOf(raw: string): string | null {
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

const STOPWORDS = new Set(
  "a an the and or but of to in on for with at by from as is are was were be been being it its this that these those into over after before about up out new how why what who will can just than vs via your you we our their they he she his her has have had not no now more most".split(
    " ",
  ),
);

export function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9.+#]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Order-insensitive normalized title hash used for exact-duplicate detection. */
export function titleHash(title: string): string {
  const tokens = tokenize(title).sort();
  return crypto.createHash("sha1").update(tokens.join(" ")).digest("hex").slice(0, 20);
}

export function sha1(input: string): string {
  return crypto.createHash("sha1").update(input).digest("hex");
}
