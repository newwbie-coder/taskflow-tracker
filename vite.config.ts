import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import basicSsl from "@vitejs/plugin-basic-ssl";
import path from "path";

export default defineConfig(({ mode }) => ({
  // Web hosting needs absolute asset URLs. The Android WebView needs relative ones.
  base: mode === "capacitor" ? "./" : "/",
  server: {
    host: "::",
    port: 8080,
    // HTTPS so iOS Safari allows mic/camera on LAN IPs (not only localhost)
    https: true,
  },
  plugins: [react(), basicSsl()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
