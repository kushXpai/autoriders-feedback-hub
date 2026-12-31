import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import tls from "tls";
import { devApi } from "./vite-dev-api";

// Office networks often re-sign HTTPS with their own certificate, which Windows
// trusts but Node doesn't by default. Trust both, for the /supabase proxy and the
// local /api functions; verification stays on. (Needs Node 22.19+.)
tls.setDefaultCACertificates?.([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const supabaseUrl = loadEnv(mode, process.cwd()).VITE_SUPABASE_URL;

  return {
  server: {
    // Mirrors the /supabase rewrite in vercel.json for local development
    proxy: supabaseUrl
      ? {
          "/supabase": {
            target: supabaseUrl,
            changeOrigin: true,
            rewrite: (p: string) => p.replace(/^\/supabase/, ""),
          },
        }
      : undefined,
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), devApi()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
};
});
