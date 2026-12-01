export const CATEGORY_IDS = [
  "ai",
  "software",
  "opensource",
  "security",
  "hardware",
  "startups",
  "cloud",
  "bigtech",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  short: string;
  description: string;
}

export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
  ai: { id: "ai", label: "AI & ML", short: "AI", description: "Models, research, AI products and policy" },
  software: {
    id: "software",
    label: "Software Development",
    short: "Dev",
    description: "Languages, frameworks, tooling and engineering practice",
  },
  opensource: {
    id: "opensource",
    label: "Open Source",
    short: "OSS",
    description: "Releases, projects, licensing and community",
  },
  security: {
    id: "security",
    label: "Cybersecurity",
    short: "Sec",
    description: "Vulnerabilities, breaches, threat research",
  },
  hardware: { id: "hardware", label: "Hardware", short: "HW", description: "Chips, devices, robotics and compute" },
  startups: { id: "startups", label: "Startups", short: "Startups", description: "Funding, launches, acquisitions" },
  cloud: { id: "cloud", label: "Cloud", short: "Cloud", description: "Infrastructure, platforms and DevOps" },
  bigtech: { id: "bigtech", label: "Big Tech", short: "Big Tech", description: "Platform companies, regulation, strategy" },
};

export const CATEGORY_LIST: CategoryMeta[] = CATEGORY_IDS.map((id) => CATEGORIES[id]);

export function isCategoryId(value: unknown): value is CategoryId {
  return typeof value === "string" && (CATEGORY_IDS as readonly string[]).includes(value);
}
