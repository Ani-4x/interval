import type { CategoryId, EntityType } from "@interval/shared";

/**
 * DEMONSTRATION DATA — NOT REAL NEWS.
 *
 * Companies in this dataset (Helix AI, Stratus Cloud, Kestrel Security, Lumen Silicon, …) are fictional.
 * Open-source technologies are referenced generically to make the UI realistic, but every event below
 * is invented. All rows are stored with is_demo = true, link to example.com, and are badged in the UI.
 */

export interface DemoSource {
  slug: string;
  name: string;
  weight: number;
}

export const DEMO_SOURCES: DemoSource[] = [
  { slug: "demo-wire", name: "Demo Wire", weight: 0.8 },
  { slug: "demo-sample-daily", name: "Sample Daily", weight: 0.75 },
  { slug: "demo-placeholder-weekly", name: "Placeholder Weekly", weight: 0.7 },
  { slug: "demo-example-eng", name: "Example Engineering Blog", weight: 0.85 },
  { slug: "demo-forum", name: "Demo Forum (HN-style)", weight: 0.45 },
];

export interface DemoStory {
  /** Hours before "now" that the story first appeared. */
  h: number;
  cat: CategoryId;
  title: string;
  summary: string;
  why: string;
  entities: [string, EntityType][];
  /** Number of (demo) sources covering it. */
  sources: number;
  /** Forum points, if discussed. */
  points?: number;
  stars?: number;
  /** 1–10 importance. */
  imp: number;
}

export const DEMO_STORIES: DemoStory[] = [
  // ── Past 24 hours ─────────────────────────────────────────────────────────
  {
    h: 1.5, cat: "ai", imp: 9, sources: 5, points: 1240,
    title: "Helix AI releases Helix-4, an open-weights model that matches frontier systems on coding benchmarks",
    summary: "Fictional lab Helix AI published Helix-4 under a permissive license, reporting coding and reasoning scores close to leading proprietary models while running on a single 8-GPU node.",
    why: "Open weights at this level let teams self-host capable coding assistants, putting pricing pressure on closed API providers.",
    entities: [["Helix AI", "company"], ["LLMs", "topic"], ["Open source", "topic"], ["GPUs", "technology"]],
  },
  {
    h: 3, cat: "security", imp: 9, sources: 4, points: 860,
    title: "Critical flaw in a popular open-source VPN gateway is being actively exploited",
    summary: "Kestrel Security reported mass exploitation of an authentication bypass in a widely deployed VPN appliance; a patched release is available and administrators are urged to upgrade immediately.",
    why: "Edge devices are a favourite entry point for ransomware crews; unpatched gateways expose entire corporate networks.",
    entities: [["Kestrel Security", "company"], ["Zero-day", "topic"], ["CVE", "topic"], ["Ransomware", "topic"]],
  },
  {
    h: 4, cat: "software", imp: 7, sources: 3, points: 640,
    title: "TypeScript compiler rewrite reaches beta with 8x faster type-checking",
    summary: "The native-code port of the TypeScript compiler entered beta, with maintainers citing up to 8x faster builds on large monorepos and near-complete compatibility with existing projects.",
    why: "Faster type-checking shortens CI pipelines and editor feedback loops for millions of JavaScript developers.",
    entities: [["TypeScript", "technology"], ["Microsoft", "company"]],
  },
  {
    h: 5.5, cat: "startups", imp: 6, sources: 3,
    title: "Northwind Labs raises $120M Series C to build AI agents for back-office finance",
    summary: "Northwind Labs, a fictional startup automating invoice reconciliation and procurement with AI agents, closed a $120M round at a reported $1.4B valuation.",
    why: "Investors are shifting from chat assistants to agents that complete multi-step business workflows end to end.",
    entities: [["Northwind Labs", "company"], ["AI agents", "topic"], ["Funding", "topic"]],
  },
  {
    h: 7, cat: "cloud", imp: 8, sources: 4, points: 980,
    title: "Stratus Cloud outage takes down services across its US-East region for six hours",
    summary: "A configuration change to Stratus Cloud's internal DNS cascaded into a six-hour disruption affecting storage, queues and managed databases in its busiest region.",
    why: "Another reminder that single-region architectures carry real business risk, reviving multi-region and failover planning.",
    entities: [["Stratus Cloud", "company"], ["Outage", "topic"], ["Data centers", "topic"]],
  },
  {
    h: 9, cat: "hardware", imp: 7, sources: 3, points: 410,
    title: "Lumen Silicon details 2nm AI accelerator with 288GB of on-package memory",
    summary: "Fictional chipmaker Lumen Silicon revealed specifications for its next AI accelerator, emphasising memory capacity and bandwidth for long-context inference.",
    why: "Memory, not raw compute, is the bottleneck for serving large models; more capacity per chip cuts inference cost.",
    entities: [["Lumen Silicon", "company"], ["GPUs", "technology"], ["Semiconductors", "topic"]],
  },
  {
    h: 11, cat: "opensource", imp: 6, sources: 2, points: 720, stars: 9400,
    title: "Developers rally around a new Rust-based terminal multiplexer, gaining 9,000 stars in a week",
    summary: "An open-source terminal multiplexer written in Rust drew rapid adoption for its GPU-accelerated rendering, session sharing and plugin system written in WebAssembly.",
    why: "Signals continued momentum for Rust in developer tooling and WebAssembly as a plugin runtime.",
    entities: [["Rust", "technology"], ["WebAssembly", "technology"], ["Open source", "topic"]],
  },
  {
    h: 13, cat: "bigtech", imp: 7, sources: 4,
    title: "EU regulators open formal inquiry into app store payment rules at Orbital",
    summary: "European regulators began a formal investigation into whether Orbital's app marketplace payment policies comply with competition rules, a process that could end in fines.",
    why: "The outcome could reshape commission rates and payment options for every developer distributing mobile apps in Europe.",
    entities: [["Orbital", "company"], ["Antitrust", "topic"], ["European Union", "company"]],
  },
  {
    h: 15, cat: "ai", imp: 6, sources: 2, points: 520,
    title: "Paper: small models trained on synthetic reasoning traces close the gap on math benchmarks",
    summary: "A new research paper shows a 7B-parameter model trained largely on verified synthetic reasoning traces approaching much larger models on competition math.",
    why: "If replicated, high-quality synthetic data could make strong reasoning affordable to run on-device.",
    entities: [["LLMs", "topic"], ["Reinforcement learning", "topic"]],
  },
  {
    h: 17, cat: "software", imp: 5, sources: 2, points: 310,
    title: "PostgreSQL extension adds native vector quantization, shrinking indexes by 75%",
    summary: "A popular PostgreSQL vector-search extension shipped binary and scalar quantization, cutting index sizes substantially with modest recall loss.",
    why: "Makes it cheaper to keep semantic search inside the primary database instead of adding a dedicated vector store.",
    entities: [["PostgreSQL", "technology"], ["RAG", "technology"]],
  },
  {
    h: 19, cat: "security", imp: 6, sources: 3,
    title: "Malicious packages impersonating AI SDKs found stealing API keys",
    summary: "Researchers identified dozens of typosquatted packages mimicking popular AI client libraries that exfiltrate environment variables, including cloud and model-provider keys.",
    why: "AI tooling is a new supply-chain target; teams should pin dependencies and scope API keys tightly.",
    entities: [["Supply chain attack", "topic"], ["Python", "technology"], ["Kestrel Security", "company"]],
  },
  {
    h: 21, cat: "ai", imp: 7, sources: 3, points: 690,
    title: "Helix AI launches an agent SDK with built-in browser and code sandboxes",
    summary: "Helix AI introduced an SDK for building AI agents that can browse, run code in isolated sandboxes and call developer-defined tools, with usage-based pricing.",
    why: "Lowers the barrier to shipping agent features, but raises new questions about sandboxing and cost control.",
    entities: [["Helix AI", "company"], ["AI agents", "topic"], ["MCP", "technology"]],
  },
  {
    h: 22.5, cat: "cloud", imp: 5, sources: 2,
    title: "Kubernetes 1.36 graduates in-place pod resizing to stable",
    summary: "The latest Kubernetes release makes in-place CPU and memory resizing for running pods generally available, alongside improvements to sidecar containers.",
    why: "Operators can right-size workloads without restarts, reducing waste for stateful and latency-sensitive services.",
    entities: [["Kubernetes", "technology"], ["Open source", "topic"]],
  },
  // ── 1–7 days ──────────────────────────────────────────────────────────────
  {
    h: 28, cat: "startups", imp: 8, sources: 4, points: 450,
    title: "Stratus Cloud agrees to acquire observability startup Fathom for $2.1B",
    summary: "Stratus Cloud will buy Fathom, a fictional observability platform popular with Kubernetes teams, in its largest acquisition to date.",
    why: "Consolidation continues in observability; Fathom customers should watch pricing and multi-cloud support.",
    entities: [["Stratus Cloud", "company"], ["Fathom", "company"], ["Acquisitions", "topic"], ["Kubernetes", "technology"]],
  },
  {
    h: 34, cat: "hardware", imp: 6, sources: 3, points: 380,
    title: "Arcadia Robotics shows a general-purpose humanoid folding laundry autonomously",
    summary: "Fictional Arcadia Robotics published unedited footage of its humanoid robot completing household tasks using a vision-language-action model.",
    why: "Foundation models for robotics are moving from demos toward commercially useful manipulation.",
    entities: [["Arcadia Robotics", "company"], ["Robotics", "topic"], ["LLMs", "topic"]],
  },
  {
    h: 41, cat: "software", imp: 7, sources: 3, points: 910,
    title: "Rust 2027 edition plan prioritises async ergonomics and faster compile times",
    summary: "The Rust project outlined goals for its next edition, focusing on async closures in traits, a parallel compiler front end and smoother onboarding.",
    why: "Async ergonomics are the top complaint from Rust teams; improvements could accelerate adoption in backend services.",
    entities: [["Rust", "technology"], ["Open source", "topic"]],
  },
  {
    h: 47, cat: "ai", imp: 8, sources: 4, points: 1100,
    title: "Quill releases a 1M-token context model priced below rivals",
    summary: "Fictional AI company Quill launched a long-context model with a one-million-token window, undercutting competitors on per-token price.",
    why: "Cheaper long context makes whole-repository and whole-contract analysis practical without complex retrieval pipelines.",
    entities: [["Quill", "company"], ["LLMs", "topic"], ["RAG", "technology"]],
  },
  {
    h: 55, cat: "security", imp: 8, sources: 4,
    title: "Ransomware gang claims breach of logistics giant, leaks 400GB of data",
    summary: "A ransomware group posted samples it says were stolen from a major freight operator; the company confirmed a cyber incident disrupting shipment tracking.",
    why: "Attacks on logistics ripple into supply chains; expect renewed scrutiny of third-party access and backups.",
    entities: [["Ransomware", "topic"], ["Data breach", "topic"]],
  },
  {
    h: 63, cat: "opensource", imp: 6, sources: 3, points: 640,
    title: "Driftwood relicenses its database from BSL back to Apache 2.0",
    summary: "Fictional database vendor Driftwood Data reversed a 2024 license change, returning its core engine to Apache 2.0 after community forks gained traction.",
    why: "Another data point that restrictive relicensing can backfire when credible open forks exist.",
    entities: [["Driftwood Data", "company"], ["Licensing", "topic"], ["Open source", "topic"]],
  },
  {
    h: 70, cat: "bigtech", imp: 6, sources: 3,
    title: "Orbital cuts 6% of staff as it shifts investment toward AI infrastructure",
    summary: "Orbital announced layoffs affecting about 6% of employees, saying savings will fund data-center expansion and AI model development.",
    why: "Big Tech is reallocating headcount budgets to compute — a pattern shaping hiring across the industry.",
    entities: [["Orbital", "company"], ["Layoffs", "topic"], ["Data centers", "topic"]],
  },
  {
    h: 84, cat: "cloud", imp: 5, sources: 2,
    title: "Stratus Cloud launches serverless GPUs billed per second",
    summary: "Stratus Cloud made serverless GPU functions generally available, with per-second billing and cold starts under two seconds for common model sizes.",
    why: "Spiky inference workloads no longer need always-on GPU instances, lowering costs for smaller teams.",
    entities: [["Stratus Cloud", "company"], ["Serverless", "topic"], ["GPUs", "technology"]],
  },
  {
    h: 96, cat: "software", imp: 5, sources: 2, points: 430,
    title: "Next.js adds stable partial prerendering and a new caching model",
    summary: "The framework's latest release makes partial prerendering stable and replaces implicit fetch caching with explicit, composable cache directives.",
    why: "Explicit caching resolves a long-standing source of confusion and stale-data bugs for React teams.",
    entities: [["Next.js", "framework"], ["React", "framework"], ["Vercel", "company"]],
  },
  {
    h: 110, cat: "ai", imp: 6, sources: 3,
    title: "Study finds AI coding assistants raise output but also review burden",
    summary: "A survey of 4,000 engineers reports higher merged-PR counts with AI assistants alongside longer code review times and more reverted changes.",
    why: "Teams adopting AI coding tools need to invest in review and testing capacity to realise net gains.",
    entities: [["AI agents", "topic"], ["Copilot", "product"], ["LLMs", "topic"]],
  },
  {
    h: 130, cat: "hardware", imp: 6, sources: 3, points: 520,
    title: "RISC-V laptop with 16 cores ships to developers",
    summary: "A developer-focused RISC-V laptop began shipping with a 16-core processor and upstream Linux support, priced for early adopters.",
    why: "A usable RISC-V daily driver accelerates software porting and ecosystem maturity.",
    entities: [["RISC-V", "technology"], ["Linux", "technology"]],
  },
  {
    h: 150, cat: "startups", imp: 5, sources: 2,
    title: "Tessera raises $40M seed for a Postgres-compatible serverless database",
    summary: "Fictional startup Tessera raised an unusually large seed round to build a serverless, Postgres-compatible database with branching for every pull request.",
    why: "Database branching is becoming a standard developer-experience expectation alongside preview deployments.",
    entities: [["Tessera", "company"], ["PostgreSQL", "technology"], ["Funding", "topic"]],
  },
  // ── 7–14 days ─────────────────────────────────────────────────────────────
  {
    h: 175, cat: "ai", imp: 7, sources: 4, points: 870,
    title: "Open protocol for AI tool integrations hits 1.0 with auth and streaming",
    summary: "The open protocol connecting AI assistants to external tools and data sources reached version 1.0, adding standard authentication and streaming results.",
    why: "A stable spec lets tool vendors build one integration that works across many AI clients.",
    entities: [["MCP", "technology"], ["AI agents", "topic"], ["Open source", "topic"]],
  },
  {
    h: 190, cat: "security", imp: 7, sources: 3,
    title: "Passkeys become default sign-in for a major password manager",
    summary: "A widely used password manager switched new accounts to passkey-first sign-in and added cross-device passkey syncing.",
    why: "Mainstream passkey defaults reduce phishing risk and push more sites to support WebAuthn.",
    entities: [["Passkeys", "technology"], ["Phishing", "topic"]],
  },
  {
    h: 205, cat: "cloud", imp: 6, sources: 3, points: 340,
    title: "WebAssembly component model lands in major serverless runtimes",
    summary: "Several edge and serverless platforms announced support for WebAssembly components, enabling polyglot functions with near-instant cold starts.",
    why: "Brings language-agnostic, sandboxed functions closer to mainstream production use.",
    entities: [["WebAssembly", "technology"], ["Serverless", "topic"]],
  },
  {
    h: 230, cat: "bigtech", imp: 7, sources: 4,
    title: "Orbital and Helix AI sign multi-year compute partnership",
    summary: "Orbital will supply data-center capacity to Helix AI under a multi-year agreement, with Helix models coming to Orbital's developer platform.",
    why: "Compute access is now the defining constraint for AI labs, driving alliances with hyperscalers.",
    entities: [["Orbital", "company"], ["Helix AI", "company"], ["Data centers", "topic"]],
  },
  {
    h: 255, cat: "opensource", imp: 5, sources: 2, points: 600,
    title: "Linux kernel 7.2 released with new scheduler and Rust drivers",
    summary: "The latest Linux kernel ships a revamped scheduler for heterogeneous CPUs and its first production network drivers written in Rust.",
    why: "Rust in the kernel is moving from experiment to production, with implications for driver safety.",
    entities: [["Linux", "technology"], ["Rust", "technology"], ["Open source", "topic"]],
  },
  {
    h: 280, cat: "startups", imp: 6, sources: 3,
    title: "AI code review startup Parallax raises $65M Series B",
    summary: "Fictional startup Parallax Systems, which builds AI agents that review pull requests, raised $65M as enterprise adoption grew.",
    why: "Code review is emerging as the next battleground for AI developer tools after code completion.",
    entities: [["Parallax Systems", "company"], ["AI agents", "topic"], ["Funding", "topic"]],
  },
  {
    h: 310, cat: "hardware", imp: 6, sources: 3,
    title: "Lumen Silicon wins hyperscaler order for custom inference chips",
    summary: "Lumen Silicon disclosed a multi-year order from a major cloud provider for custom inference accelerators.",
    why: "Custom silicon is eroding GPU dominance for inference, which may lower serving costs over time.",
    entities: [["Lumen Silicon", "company"], ["Semiconductors", "topic"], ["GPUs", "technology"]],
  },
  // ── 14–30 days ────────────────────────────────────────────────────────────
  {
    h: 360, cat: "ai", imp: 8, sources: 5, points: 1500,
    title: "Helix AI raises $3B as demand for open-weights models grows",
    summary: "Helix AI closed a $3B funding round to expand training compute, saying enterprise downloads of its models tripled this year.",
    why: "Signals strong investor belief that open-weights models can be a durable business.",
    entities: [["Helix AI", "company"], ["Funding", "topic"], ["LLMs", "topic"]],
  },
  {
    h: 400, cat: "security", imp: 7, sources: 3,
    title: "Kestrel Security uncovers botnet built from compromised home routers",
    summary: "Researchers mapped a botnet of more than 200,000 compromised consumer routers used to proxy credential-stuffing and DDoS traffic.",
    why: "End-of-life consumer hardware remains a large, unpatched attack surface.",
    entities: [["Kestrel Security", "company"], ["Malware", "topic"]],
  },
  {
    h: 450, cat: "software", imp: 6, sources: 3, points: 700,
    title: "Python 3.15 makes free-threaded builds officially supported",
    summary: "The Python steering council declared the no-GIL build officially supported, with major scientific libraries shipping compatible wheels.",
    why: "True multi-core parallelism in Python could reshape data and AI workloads that rely on multiprocessing.",
    entities: [["Python", "technology"], ["Open source", "topic"]],
  },
  {
    h: 500, cat: "cloud", imp: 6, sources: 3,
    title: "Kubernetes project deprecates legacy ingress in favour of Gateway API",
    summary: "Kubernetes maintainers announced a deprecation timeline for the legacy Ingress API, recommending migration to Gateway API.",
    why: "Platform teams need to plan migrations; tooling and controllers will follow the new standard.",
    entities: [["Kubernetes", "technology"]],
  },
  {
    h: 560, cat: "startups", imp: 7, sources: 4,
    title: "Corvid acquires developer analytics startup for $500M",
    summary: "Fictional software company Corvid agreed to buy a developer analytics startup to bolster its engineering productivity suite.",
    why: "Engineering-metrics tools are consolidating into broader platforms, raising questions about how productivity is measured.",
    entities: [["Corvid", "company"], ["Acquisitions", "topic"]],
  },
  {
    h: 620, cat: "bigtech", imp: 6, sources: 3,
    title: "Orbital unveils on-device assistant powered by a 3B-parameter model",
    summary: "Orbital previewed a rebuilt assistant that runs primarily on-device using a compact language model, falling back to the cloud for harder tasks.",
    why: "On-device AI improves privacy and latency, and sets expectations for what phones should do locally.",
    entities: [["Orbital", "company"], ["LLMs", "topic"]],
  },
  {
    h: 680, cat: "ai", imp: 6, sources: 2, points: 480,
    title: "Benchmark consortium launches contamination-resistant coding eval",
    summary: "A group of labs and universities released a coding benchmark refreshed monthly with new problems to prevent training-data contamination.",
    why: "More trustworthy evals help buyers compare models beyond marketing claims.",
    entities: [["LLMs", "topic"], ["AI safety", "topic"]],
  },
  // ── 30–90 days ────────────────────────────────────────────────────────────
  {
    h: 800, cat: "security", imp: 8, sources: 4,
    title: "Ransomware attack on hospital network forces ambulance diversions",
    summary: "A regional hospital system diverted ambulances and postponed procedures after ransomware encrypted clinical systems.",
    why: "Healthcare remains a top ransomware target, renewing calls for minimum security standards.",
    entities: [["Ransomware", "topic"], ["Data breach", "topic"]],
  },
  {
    h: 900, cat: "hardware", imp: 7, sources: 3,
    title: "Quantum startup demonstrates 100 logical qubits with error correction",
    summary: "A fictional quantum computing startup reported a 100-logical-qubit system with error rates below the fault-tolerance threshold.",
    why: "A meaningful step toward useful quantum computers, though practical applications remain years away.",
    entities: [["Quantum computing", "topic"]],
  },
  {
    h: 1000, cat: "ai", imp: 7, sources: 4, points: 950,
    title: "Helix AI open-sources its training data pipeline",
    summary: "Helix AI released the tooling and documentation used to filter and deduplicate its pretraining data, along with a 2-trillion-token dataset.",
    why: "Transparent data pipelines help researchers study model behaviour and reproduce results.",
    entities: [["Helix AI", "company"], ["Open source", "topic"], ["LLMs", "topic"]],
  },
  {
    h: 1150, cat: "cloud", imp: 6, sources: 3,
    title: "Stratus Cloud cuts egress fees by 60%",
    summary: "Stratus Cloud reduced data-transfer-out pricing sharply, citing competition and regulatory pressure on switching costs.",
    why: "Lower egress fees make multi-cloud and cloud exits more economical.",
    entities: [["Stratus Cloud", "company"], ["Antitrust", "topic"]],
  },
  {
    h: 1300, cat: "opensource", imp: 5, sources: 2, points: 390,
    title: "Popular JavaScript bundler joins open-source foundation",
    summary: "Maintainers of a widely used JavaScript bundler moved the project to a neutral foundation to secure long-term governance and funding.",
    why: "Foundation governance reduces single-vendor risk for critical build infrastructure.",
    entities: [["JavaScript", "technology"], ["Vite", "framework"], ["Open source", "topic"]],
  },
  {
    h: 1500, cat: "startups", imp: 6, sources: 3,
    title: "Agent infrastructure startups attract record quarterly funding",
    summary: "Funding for startups building AI agent infrastructure — orchestration, evaluation and sandboxes — hit a quarterly record, according to a demo market report.",
    why: "Capital is flowing to the picks-and-shovels layer of AI agents.",
    entities: [["AI agents", "topic"], ["Funding", "topic"]],
  },
  {
    h: 1700, cat: "software", imp: 5, sources: 2,
    title: "Major IDE ships built-in agent mode for multi-file edits",
    summary: "A widely used code editor added an agent mode that plans and applies changes across multiple files, with diffs reviewed before applying.",
    why: "Agentic editing is becoming a baseline feature rather than a differentiator.",
    entities: [["VS Code", "product"], ["AI agents", "topic"]],
  },
  {
    h: 1900, cat: "bigtech", imp: 6, sources: 3,
    title: "Regulators approve Orbital's acquisition of a mapping company with conditions",
    summary: "Competition authorities cleared Orbital's purchase of a mapping provider, requiring continued API access for rivals for ten years.",
    why: "Behavioural remedies are becoming the template for approving Big Tech acquisitions.",
    entities: [["Orbital", "company"], ["Antitrust", "topic"], ["Acquisitions", "topic"]],
  },
  {
    h: 2100, cat: "security", imp: 6, sources: 2,
    title: "Kestrel Security report: infostealer malware drives most account takeovers",
    summary: "An annual threat report attributes the majority of enterprise account takeovers to credentials and session cookies stolen by infostealer malware.",
    why: "Session-token theft bypasses MFA, pushing companies toward device-bound credentials.",
    entities: [["Kestrel Security", "company"], ["Malware", "topic"], ["Passkeys", "technology"]],
  },
];
