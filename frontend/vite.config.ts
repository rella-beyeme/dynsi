import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En développement, l'API tourne sur :3001 ; en production nginx fait le relais.
const proxy = { "/api": "http://localhost:3001", "/auth": "http://localhost:3001" };

export default defineConfig({
  base: "./",
  plugins: [react()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  server: { port: 8080, proxy },
  preview: { port: 8080, proxy },
  build: { chunkSizeWarningLimit: 4000, sourcemap: false },
});
