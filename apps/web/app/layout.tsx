import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { indexingAllowed, siteUrl } from "@/lib/server-api";
import { Providers } from "@/components/layout/providers";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { Ticker } from "@/components/layout/ticker";
import { DemoBanner } from "@/components/layout/demo-banner";
import { CommandPaletteProvider } from "@/components/layout/command-palette";

const body = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono-face", display: "swap" });

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: "Interval — What did you miss in tech?", template: "%s · Interval" },
  description:
    "Catch up on everything that happened in technology over any time period: deduplicated, ranked and summarised from trusted sources.",
  icons: { icon: "/icon.svg" },
  openGraph: { type: "website", siteName: "Interval" },
  robots: indexingAllowed() ? { index: true, follow: true } : { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c0d0f" },
    { media: "(prefers-color-scheme: light)", color: "#f6f6f4" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${body.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only z-50 rounded bg-accent px-3 py-2 text-accent-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
        >
          Skip to content
        </a>
        <div className="ambient" aria-hidden />
        <Providers>
          <CommandPaletteProvider>
            <SiteHeader />
            <DemoBanner />
            <Ticker />
            <main id="main">{children}</main>
            <SiteFooter />
          </CommandPaletteProvider>
        </Providers>
      </body>
    </html>
  );
}
