import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "每日外刊",
        short_name: "每日外刊",
        description: "个人英文外刊精读、跟读与生词管理工具",
        lang: "zh-CN",
        theme_color: "#9b2c2c",
        background_color: "#f5f0e8",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" }
        ]
      },
      workbox: {
        navigateFallback: "/index.html",
        runtimeCaching: [],
        globPatterns: ["**/*.{js,css,html,png,woff2}"],
        globIgnores: ["og.png", "assets/pdfjs-*.js", "assets/heic-*.js"]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("heic-to")) return "heic-converter";
          if (id.includes("pdfjs-dist")) return "pdfjs-reader";
          if (id.includes("react") || id.includes("lucide-react")) return "ui-vendor";
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" }
  }
});
