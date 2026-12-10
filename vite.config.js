import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "The Practice App",
        short_name: "Practice App",
        description: "Golf practice tracker with strokes gained analysis",
        theme_color: "#1C1C1A",
        background_color: "#1C1C1A",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        // Everything the app needs is bundled at build time and all data is local,
        // so a simple cache-everything strategy is enough for full offline use.
        globPatterns: ["**/*.{js,css,html,ico,png,svg}"],
        // Cloudflare redirects /index.html -> /, and Safari refuses a page the service worker serves from a
        // redirected response ("response served by service worker has redirections"). Precache "/" itself
        // (served directly, no redirect) and use it as the navigation fallback.
        manifestTransforms: [
          async (entries) => ({
            manifest: entries.map((e) => (e.url === "index.html" ? { ...e, url: "/" } : e)),
            warnings: [],
          }),
        ],
        navigateFallback: "/",
        // So /?checkout=success (return from Stripe) matches the precached page directly.
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^checkout$/],
      },
    }),
  ],
});
