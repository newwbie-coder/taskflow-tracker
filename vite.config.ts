import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import basicSsl from "@vitejs/plugin-basic-ssl";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  // Required for Capacitor: absolute "/assets/..." URLs break in the Android WebView asset loader.
  base: "./",
  server: {
    host: "::",
    port: 8080,
    // HTTPS so iOS Safari allows mic/camera on LAN IPs (not only localhost)
    https: true,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), basicSsl(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
