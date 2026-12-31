import type { NextConfig } from "next";

const appUrlHost = (() => {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL).hostname : null;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "*.run.app",
    "*.us-west2.run.app",
    "*.us-central1.run.app",
    "*.us-east1.run.app",
    "**.run.app",
    ...(appUrlHost ? [appUrlHost] : []),
  ],
  serverExternalPackages: ["@google/genai", "mongodb", "stripe"],
  typescript: {
    ignoreBuildErrors: process.env.SKIP_NEXT_TYPECHECK === "1",
  },
  productionBrowserSourceMaps: false,
  experimental: {
    // Keep Next 16 build workers and bundler memory well below container limits.
    cpus: 1,
    memoryBasedWorkersCount: true,
    preloadEntriesOnStart: false,
    staticGenerationMaxConcurrency: 1,
    staticGenerationMinPagesPerWorker: 1000,
    optimizePackageImports: ["lucide-react", "recharts"],
    turbopackMemoryEviction: "full",
    turbopackPluginRuntimeStrategy: "workerThreads",
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
  },
  webpack(config, { dev }) {
    if (!dev) {
      config.cache = false;
      config.parallelism = 1;
    }
    return config;
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  /**
   * Security headers.
   *
   * ffmpeg.wasm (opt-in, see docs) needs SharedArrayBuffer, which needs
   * COOP/COEP. Those stay conditional because enabling them site-wide applies
   * `require-corp` to every route and would break cross-origin fetches.
   */
  async headers() {
    const headers: {
      source: string;
      headers: { key: string; value: string }[];
    }[] = [];

    const crossOriginIsolated = process.env.NEXT_PUBLIC_CROSS_ORIGIN_ISOLATED === "true";
    if (crossOriginIsolated) {
      headers.push({
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      });
    } else {
      headers.push({
        source: "/(.*)",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }],
      });
    }

    const isProduction = process.env.NODE_ENV === "production";

    headers.push({
      source: "/(.*)",
      headers: [
        // Stop MIME sniffing turning a JSON/text response into an executable one.
        { key: "X-Content-Type-Options", value: "nosniff" },
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://apis.google.com https://accounts.google.com https://www.gstatic.com https://www.google.com https://checkout.razorpay.com https://pagead2.googlesyndication.com https://adservice.google.com https://www.googletagservices.com https://tpc.googlesyndication.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://securepubads.g.doubleclick.net",
            // Tailwind and Next inject styles at runtime.
            "style-src 'self' 'unsafe-inline'",
            // Canvas exports, object URLs, inline SVG, Google account avatars, and AdSense creatives.
            "img-src 'self' data: blob: https://*.googleusercontent.com https://*.google.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://securepubads.g.doubleclick.net",
            // Browser-processed audio and video previews (blob:/data: URLs).
            "media-src 'self' blob: data:",
            "font-src 'self' data:",
            // Allow browser tools (FFmpeg core, URL fetcher), Firebase Auth/Firestore, and dev websockets.
            "connect-src 'self' https: wss: ws: data: blob:",
            // ffmpeg.wasm runs its codec in a worker.
            "worker-src 'self' blob:",
            // Allow Stripe & Razorpay checkout, local blob: PDF previews, Google AdSense & GPT rewarded ad frames, and Firebase Auth / Google Sign-In popup/auth iframes.
            "frame-src 'self' blob: https://js.stripe.com https://hooks.stripe.com https://api.razorpay.com https://checkout.razorpay.com https://*.firebaseapp.com https://*.web.app https://accounts.google.com https://apis.google.com https://www.google.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://pagead2.googlesyndication.com https://ep2.adtrafficquality.google https://www.googleadservices.com https://securepubads.g.doubleclick.net",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join("; "),
        },
        // Do not leak full URLs (which can carry tokens) to third parties.
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Nothing on this site uses a camera, microphone or geolocation. The
        // geolocation mention in dev.ts is help text in the header-checker tool,
        // not an API call.
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=(), payment=(self), interest-cohort=()",
        },
        ...(isProduction
          ? [
              // Only meaningful over HTTPS, which is every production deployment
              // here. Sent only in production so it cannot be pinned in dev.
              {
                key: "Strict-Transport-Security",
                value: "max-age=63072000; includeSubDomains; preload",
              },
            ]
          : []),
      ],
    });

    headers.push(
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
    );

    return headers;
  },
  async redirects() {
    return [
      { source: "/image", destination: "/tools/image", permanent: true },
      { source: "/pdf", destination: "/tools/pdf", permanent: true },
      { source: "/video", destination: "/tools/video", permanent: true },
      { source: "/audio", destination: "/tools/audio", permanent: true },
      { source: "/text", destination: "/tools/text", permanent: true },
      { source: "/ai", destination: "/tools/ai", permanent: true },
      { source: "/developer", destination: "/tools/developer", permanent: true },
    ];
  },
};

export default nextConfig;
