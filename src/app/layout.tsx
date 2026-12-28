import type { Metadata, Viewport } from "next";
import "@fontsource/anton/latin-400.css";
import "@fontsource-variable/archivo/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@fontsource/fraunces/latin-700.css";
import "./globals.css";
import { AppProviders } from "@/lib/hooks/provider";
import { ThemeProvider } from "@/components/theme";
import { AndroidBackHandler } from "@/components/android-back-handler";
import { AppUpdater } from "@/components/app-updater";
import { ProfileOnboardingPrompt } from "@/components/profile/profile-onboarding-prompt";
import { InstallAppPrompt, OfflineBanner } from "@/components/pwa";

export const metadata: Metadata = {
  title: {
    default: "Quorum — Plan together. Split fairly. Bend, don't break.",
    template: "%s · Quorum",
  },
  description:
    "Quorum is a group trip planner: a shared day-by-day itinerary, idea voting, fair expense splitting, private budgets, a Plan B engine for when plans go wrong, and an offline field guide for the day itself.",
  applicationName: "Quorum",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Quorum", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#17171d" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
      </head>
      <body className="min-h-dvh antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-xl focus:border-2 focus:border-line focus:bg-lime focus:px-4 focus:py-2 focus:font-semibold focus:text-lime-foreground focus:shadow-hard"
        >
          Skip to content
        </a>
        <ThemeProvider>
          <AppProviders>
            <AndroidBackHandler />
            <OfflineBanner />
            {children}
            <ProfileOnboardingPrompt />
            <InstallAppPrompt />
            <AppUpdater />
          </AppProviders>
        </ThemeProvider>
      </body>
    </html>
  );
}
