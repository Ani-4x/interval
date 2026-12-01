import type { CategoryId, Entity, EntityType } from "@interval/shared";

/**
 * A compact gazetteer of companies, technologies, frameworks, products and topics.
 * Used for (a) entity extraction when no LLM is configured, (b) normalising LLM-provided
 * entities to canonical names, and (c) category hints.
 * Extend freely — entries are matched on word boundaries, case-insensitively unless `cs` is set.
 */
interface GazetteerEntry {
  name: string;
  type: EntityType;
  aliases?: string[];
  category?: CategoryId;
  /** Case-sensitive matching (for ambiguous short names). */
  cs?: boolean;
}

const C = "company" as const;
const T = "technology" as const;
const F = "framework" as const;
const P = "product" as const;
const X = "topic" as const;

const ENTRIES: GazetteerEntry[] = [
  // Big tech & platforms
  { name: "Apple", type: C, category: "bigtech", aliases: ["iPhone maker"], cs: true },
  { name: "Google", type: C, category: "bigtech", aliases: ["Alphabet"] },
  { name: "Microsoft", type: C, category: "bigtech" },
  { name: "Amazon", type: C, category: "bigtech" },
  { name: "Meta", type: C, category: "bigtech", aliases: ["Facebook"], cs: true },
  { name: "Netflix", type: C, category: "bigtech" },
  { name: "Tesla", type: C, category: "hardware" },
  { name: "Samsung", type: C, category: "hardware" },
  { name: "IBM", type: C, category: "bigtech", cs: true },
  { name: "Oracle", type: C, category: "cloud", cs: true },
  { name: "Salesforce", type: C, category: "bigtech" },
  { name: "Adobe", type: C, category: "bigtech" },
  { name: "X (Twitter)", type: C, aliases: ["Twitter", "X Corp", "X.com"], category: "bigtech", cs: true },
  { name: "ByteDance", type: C, aliases: ["TikTok"], category: "bigtech" },
  { name: "Tencent", type: C, category: "bigtech" },
  { name: "Alibaba", type: C, category: "bigtech" },
  { name: "Huawei", type: C, category: "hardware" },
  { name: "Spotify", type: C, category: "bigtech" },
  { name: "Uber", type: C, category: "bigtech", cs: true },
  { name: "Valve", type: C, category: "hardware", cs: true },
  // AI labs & companies
  { name: "OpenAI", type: C, category: "ai" },
  { name: "Anthropic", type: C, category: "ai" },
  { name: "Google DeepMind", type: C, category: "ai", aliases: ["DeepMind"] },
  { name: "Mistral AI", type: C, category: "ai", aliases: ["Mistral"], cs: true },
  { name: "Hugging Face", type: C, category: "ai", aliases: ["HuggingFace"] },
  { name: "xAI", type: C, category: "ai", cs: true },
  { name: "Cohere", type: C, category: "ai", cs: true },
  { name: "Perplexity", type: C, category: "ai", cs: true },
  { name: "Stability AI", type: C, category: "ai" },
  { name: "DeepSeek", type: C, category: "ai" },
  { name: "Qwen", type: P, category: "ai" },
  { name: "Midjourney", type: C, category: "ai" },
  { name: "Runway", type: C, category: "ai", cs: true },
  { name: "Scale AI", type: C, category: "ai" },
  { name: "Cursor", type: P, category: "software", cs: true },
  // AI products / models
  { name: "ChatGPT", type: P, category: "ai" },
  { name: "GPT", type: P, category: "ai", aliases: ["GPT-4", "GPT-4o", "GPT-5", "GPT-4.1"], cs: true },
  { name: "Claude", type: P, category: "ai", cs: true },
  { name: "Gemini", type: P, category: "ai", cs: true },
  { name: "Llama", type: P, category: "ai", cs: true },
  { name: "Copilot", type: P, category: "software", aliases: ["GitHub Copilot"] },
  { name: "Sora", type: P, category: "ai", cs: true },
  // AI topics
  { name: "LLMs", type: X, category: "ai", aliases: ["LLM", "large language model", "large language models"] },
  { name: "AI agents", type: X, category: "ai", aliases: ["AI agent", "agentic"] },
  { name: "Generative AI", type: X, category: "ai", aliases: ["GenAI", "gen AI"] },
  { name: "Diffusion models", type: X, category: "ai", aliases: ["diffusion model"] },
  { name: "Reinforcement learning", type: X, category: "ai", aliases: ["RLHF"] },
  { name: "AI safety", type: X, category: "ai", aliases: ["alignment"] },
  { name: "AI regulation", type: X, category: "bigtech", aliases: ["AI Act", "AI policy"] },
  { name: "MCP", type: T, category: "ai", aliases: ["Model Context Protocol"], cs: true },
  { name: "RAG", type: T, category: "ai", aliases: ["retrieval-augmented generation"], cs: true },
  { name: "Transformers", type: T, category: "ai", cs: true },
  { name: "Robotics", type: X, category: "hardware", aliases: ["robot", "robots", "humanoid"] },
  // Chips & hardware
  { name: "Nvidia", type: C, category: "hardware", aliases: ["NVIDIA"] },
  { name: "AMD", type: C, category: "hardware", cs: true },
  { name: "Intel", type: C, category: "hardware", cs: true },
  { name: "TSMC", type: C, category: "hardware", cs: true },
  { name: "Qualcomm", type: C, category: "hardware" },
  { name: "Arm", type: C, category: "hardware", aliases: ["ARM"], cs: true },
  { name: "RISC-V", type: T, category: "hardware" },
  { name: "GPUs", type: T, category: "hardware", aliases: ["GPU"] },
  { name: "Semiconductors", type: X, category: "hardware", aliases: ["semiconductor", "chipmaker", "chips"] },
  { name: "Quantum computing", type: X, category: "hardware", aliases: ["quantum computer", "qubit", "qubits"] },
  { name: "Raspberry Pi", type: P, category: "hardware" },
  { name: "Vision Pro", type: P, category: "hardware" },
  { name: "iPhone", type: P, category: "hardware" },
  { name: "Android", type: T, category: "bigtech" },
  { name: "iOS", type: T, category: "bigtech", cs: true },
  { name: "macOS", type: T, category: "bigtech" },
  { name: "Windows", type: T, category: "bigtech", cs: true },
  { name: "Linux", type: T, category: "opensource" },
  // Cloud & infra
  { name: "AWS", type: C, category: "cloud", aliases: ["Amazon Web Services"], cs: true },
  { name: "Azure", type: P, category: "cloud" },
  { name: "Google Cloud", type: P, category: "cloud", aliases: ["GCP"] },
  { name: "Cloudflare", type: C, category: "cloud" },
  { name: "Vercel", type: C, category: "cloud" },
  { name: "Netlify", type: C, category: "cloud" },
  { name: "Supabase", type: C, category: "cloud" },
  { name: "Snowflake", type: C, category: "cloud" },
  { name: "Databricks", type: C, category: "cloud" },
  { name: "Kubernetes", type: T, category: "cloud", aliases: ["k8s"] },
  { name: "Docker", type: T, category: "cloud" },
  { name: "Terraform", type: T, category: "cloud", aliases: ["OpenTofu"] },
  { name: "Serverless", type: X, category: "cloud" },
  { name: "WebAssembly", type: T, category: "software", aliases: ["Wasm", "WASM"] },
  { name: "PostgreSQL", type: T, category: "software", aliases: ["Postgres"] },
  { name: "SQLite", type: T, category: "software" },
  { name: "Redis", type: T, category: "software", aliases: ["Valkey"] },
  { name: "MongoDB", type: T, category: "software" },
  { name: "Data centers", type: X, category: "cloud", aliases: ["data center", "datacenter", "datacenters"] },
  { name: "Outage", type: X, category: "cloud", aliases: ["outages", "downtime"] },
  // Dev: languages & frameworks
  { name: "GitHub", type: C, category: "software" },
  { name: "GitLab", type: C, category: "software" },
  { name: "TypeScript", type: T, category: "software" },
  { name: "JavaScript", type: T, category: "software" },
  { name: "Python", type: T, category: "software" },
  { name: "Rust", type: T, category: "software", cs: true },
  { name: "Go", type: T, category: "software", aliases: ["Golang"], cs: true },
  { name: "Java", type: T, category: "software", cs: true },
  { name: "Kotlin", type: T, category: "software" },
  { name: "Swift", type: T, category: "software", cs: true },
  { name: "C++", type: T, category: "software" },
  { name: "Zig", type: T, category: "software", cs: true },
  { name: "Ruby", type: T, category: "software", cs: true },
  { name: "PHP", type: T, category: "software", cs: true },
  { name: "Elixir", type: T, category: "software" },
  { name: "React", type: F, category: "software", cs: true },
  { name: "Next.js", type: F, category: "software", aliases: ["NextJS"] },
  { name: "Vue", type: F, category: "software", aliases: ["Vue.js"], cs: true },
  { name: "Svelte", type: F, category: "software", aliases: ["SvelteKit"] },
  { name: "Angular", type: F, category: "software", cs: true },
  { name: "Node.js", type: T, category: "software", aliases: ["NodeJS", "Node"], cs: true },
  { name: "Deno", type: T, category: "software", cs: true },
  { name: "Bun", type: T, category: "software", cs: true },
  { name: "Vite", type: F, category: "software", cs: true },
  { name: "Django", type: F, category: "software" },
  { name: "Rails", type: F, category: "software", aliases: ["Ruby on Rails"], cs: true },
  { name: "PyTorch", type: F, category: "ai" },
  { name: "TensorFlow", type: F, category: "ai" },
  { name: "JAX", type: F, category: "ai", cs: true },
  { name: "LangChain", type: F, category: "ai" },
  { name: "Ollama", type: P, category: "ai" },
  { name: "llama.cpp", type: P, category: "ai" },
  { name: "vLLM", type: P, category: "ai" },
  { name: "Tailwind CSS", type: F, category: "software", aliases: ["Tailwind"] },
  { name: "VS Code", type: P, category: "software", aliases: ["Visual Studio Code", "VSCode"] },
  { name: "Firefox", type: P, category: "opensource" },
  { name: "Chrome", type: P, category: "bigtech", cs: true },
  { name: "Mozilla", type: C, category: "opensource" },
  { name: "Git", type: T, category: "software", cs: true },
  // Open source
  { name: "Open source", type: X, category: "opensource", aliases: ["open-source", "OSS"] },
  { name: "Licensing", type: X, category: "opensource", aliases: ["license change", "relicense", "relicensing", "AGPL", "BSL"] },
  { name: "Linux Foundation", type: C, category: "opensource" },
  { name: "Apache Software Foundation", type: C, category: "opensource", aliases: ["Apache Foundation"] },
  // Security
  { name: "Ransomware", type: X, category: "security" },
  { name: "Data breach", type: X, category: "security", aliases: ["breach", "breached", "data leak", "leaked data"] },
  { name: "Zero-day", type: X, category: "security", aliases: ["zero day", "0-day", "0day"] },
  { name: "CVE", type: X, category: "security", aliases: ["vulnerability", "vulnerabilities", "exploit", "exploited"] },
  { name: "Supply chain attack", type: X, category: "security", aliases: ["supply-chain attack", "malicious package", "malicious packages"] },
  { name: "Phishing", type: X, category: "security" },
  { name: "Malware", type: X, category: "security", aliases: ["botnet", "spyware", "infostealer"] },
  { name: "CISA", type: C, category: "security", cs: true },
  { name: "Passkeys", type: T, category: "security", aliases: ["passkey"] },
  { name: "Encryption", type: X, category: "security", aliases: ["end-to-end encryption", "E2EE"] },
  { name: "CrowdStrike", type: C, category: "security" },
  { name: "Okta", type: C, category: "security" },
  // Startups & business
  { name: "Funding", type: X, category: "startups", aliases: ["raises", "Series A", "Series B", "Series C", "seed round", "valuation"] },
  { name: "Acquisitions", type: X, category: "startups", aliases: ["acquires", "acquisition", "acquired", "to buy"] },
  { name: "Layoffs", type: X, category: "bigtech", aliases: ["layoff", "laid off", "job cuts"] },
  { name: "IPO", type: X, category: "startups", cs: true },
  { name: "Y Combinator", type: C, category: "startups", aliases: ["YC"] },
  { name: "Antitrust", type: X, category: "bigtech", aliases: ["DOJ", "FTC", "monopoly", "Digital Markets Act", "DMA"] },
  { name: "European Union", type: C, category: "bigtech", aliases: ["EU", "European Commission"], cs: true },
  { name: "SpaceX", type: C, category: "hardware", aliases: ["Starlink"] },
  { name: "Stripe", type: C, category: "startups", cs: true },
  { name: "Shopify", type: C, category: "startups" },
  { name: "Figma", type: C, category: "startups" },
  { name: "Notion", type: C, category: "startups", cs: true },
];

interface CompiledEntry extends GazetteerEntry {
  re: RegExp;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const COMPILED: CompiledEntry[] = ENTRIES.map((e) => {
  const terms = [e.name, ...(e.aliases ?? [])].sort((a, b) => b.length - a.length).map(escapeRegex);
  // Custom boundaries so names like "C++" and "Next.js" match correctly.
  const re = new RegExp(`(?<![A-Za-z0-9])(?:${terms.join("|")})(?![A-Za-z0-9])`, e.cs ? "" : "i");
  return { ...e, re };
});

const BY_NAME = new Map<string, CompiledEntry>();
for (const e of COMPILED) {
  BY_NAME.set(e.name.toLowerCase(), e);
  for (const a of e.aliases ?? []) if (!BY_NAME.has(a.toLowerCase())) BY_NAME.set(a.toLowerCase(), e);
}

/** Single-letter / very ambiguous entries only count when they appear in the title. */
const TITLE_ONLY = new Set(["Go", "Arm", "Meta", "Node.js", "Bun", "Notion", "Runway"]);

export function extractEntities(title: string, body = ""): Entity[] {
  const found = new Map<string, Entity>();
  for (const e of COMPILED) {
    const inTitle = e.re.test(title);
    if (inTitle || (!TITLE_ONLY.has(e.name) && body && e.re.test(body))) {
      found.set(e.name, { name: e.name, type: e.type });
    }
  }
  // Prefer the more specific entity when both are present.
  if (found.has("Google DeepMind")) found.delete("Google");
  if (found.has("GitHub") && found.has("Copilot")) found.delete("GitHub");
  if (found.has("ChatGPT")) found.delete("GPT");
  return [...found.values()].slice(0, 12);
}

/** Map an arbitrary (e.g. LLM-provided) entity onto the gazetteer's canonical form when possible. */
export function canonicalEntity(entity: Entity): Entity {
  const hit = BY_NAME.get(entity.name.trim().toLowerCase());
  return hit ? { name: hit.name, type: hit.type } : { name: entity.name.trim(), type: entity.type };
}

export function categoryHintsFor(entities: Entity[]): CategoryId[] {
  const out: CategoryId[] = [];
  for (const e of entities) {
    const cat = BY_NAME.get(e.name.toLowerCase())?.category;
    if (cat) out.push(cat);
  }
  return out;
}

export function entityKey(name: string): string {
  return name.trim().toLowerCase();
}

export function mergeEntities(lists: Entity[][], max = 12): Entity[] {
  const counts = new Map<string, { entity: Entity; count: number }>();
  for (const list of lists)
    for (const e of list) {
      const k = entityKey(e.name);
      const cur = counts.get(k);
      if (cur) cur.count++;
      else counts.set(k, { entity: e, count: 1 });
    }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, max)
    .map((c) => c.entity);
}
