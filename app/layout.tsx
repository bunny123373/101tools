import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import "./globals.css";

import { ThemeProvider, THEME_INIT_SCRIPT } from "@/components/layout/theme-provider";
import { LanguageProvider, LANGUAGE_INIT_SCRIPT } from "@/components/providers/LanguageProvider";
import { Navbar } from "@/components/layout/Navbar";
import { SiteAnnouncementBanner } from "@/components/layout/SiteAnnouncementBanner";
import { Footer } from "@/components/layout/Footer";
import { Toaster } from "@/components/ui/toaster";
import { ServiceWorker } from "@/components/layout/ServiceWorker";
import { OfflineIndicator } from "@/components/pwa/OfflineIndicator";
import { FloatingAgent } from "@/components/layout/FloatingAgent";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { FirebaseProvider } from "@/components/providers/FirebaseProvider";
import { PluginProvider } from "@/components/providers/PluginProvider";
import { AiPlatformProvider } from "@/components/providers/AiPlatformProvider";
import { AppSettingsEffects } from "@/components/user/AppSettingsEffects";
import { getAdsConfig } from "@/lib/billing/ads";
import { SITE } from "@/lib/site";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
  preload: true,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} — ${SITE.pitch}`,
    template: `%s | ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  keywords: [
    "online tools",
    "free tools",
    "browser based tools",
    "image compressor",
    "pdf tools",
    "video tools",
    "audio tools",
    "text tools",
    "developer tools",
    "no upload",
    "private tools",
  ],
  authors: [{ name: SITE.name, url: SITE.url }],
  creator: SITE.name,
  publisher: SITE.name,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: `${SITE.name} — ${SITE.pitch}`,
    description: SITE.description,
    url: SITE.url,
    locale: "en_US",
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: `${SITE.name} — ${SITE.pitch}` }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name} — ${SITE.pitch}`,
    description: SITE.description,
    images: ["/opengraph-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  category: "technology",
  formatDetection: { telephone: false, address: false, email: false },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/icons/favicon-32.png"],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: SITE.name,
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#050505" },
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const adsConfig = getAdsConfig();
  return (
    <html lang="en" data-theme="dark" data-scroll-behavior="smooth" suppressHydrationWarning className={inter.variable}>
      <head>
        {adsConfig.enabled && adsConfig.client ? (
          <script
            async
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsConfig.client)}`}
            crossOrigin="anonymous"
          />
        ) : null}
      </head>
      <body suppressHydrationWarning className="flex min-h-dvh flex-col font-sans antialiased">
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <Script id="lang-init" strategy="beforeInteractive">
          {LANGUAGE_INIT_SCRIPT}
        </Script>
        <Script id="pwa-install-capture" strategy="beforeInteractive">
          {`window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__baluDeferredInstallPrompt=e;},{once:true});`}
        </Script>
        <ThemeProvider>
          <LanguageProvider>
            <AuthProvider>
              <FirebaseProvider>
                <PluginProvider>
                  <AiPlatformProvider>
                    <a
                      href="#main"
                      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-brand-500 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
                    >
                      Skip to content
                    </a>
                    <SiteAnnouncementBanner />
                    <Navbar />
                    <main id="main" className="min-w-0 flex-1">
                      {children}
                    </main>
                    <Footer />
                    <Toaster />
                    <OfflineIndicator />
                    <ServiceWorker />
                    <AppSettingsEffects />
                    {/* Renders nothing unless a provider is configured, so no page ever
                        shows a chat button that cannot work. */}
                    <FloatingAgent />
                  </AiPlatformProvider>
                </PluginProvider>
              </FirebaseProvider>
            </AuthProvider>
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
