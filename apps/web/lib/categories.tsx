import { Building2, Cloud, Code2, Cpu, GitBranch, Rocket, ShieldAlert, Sparkles, type LucideIcon } from "lucide-react";
import type { CategoryId } from "@interval/shared";

export const CATEGORY_ICONS: Record<CategoryId, LucideIcon> = {
  ai: Sparkles,
  software: Code2,
  opensource: GitBranch,
  security: ShieldAlert,
  hardware: Cpu,
  startups: Rocket,
  cloud: Cloud,
  bigtech: Building2,
};

/** CSS custom property carrying a category's hue, consumed via `var(--c)`. */
export function categoryStyle(id: CategoryId): React.CSSProperties {
  return { ["--c" as string]: `var(--cat-${id})` } as React.CSSProperties;
}
