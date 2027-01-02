
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "www",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: "index.html",
        privacy: "privacy.html",
        terms: "terms.html",
        license: "license.html",
        security: "security.html",
        api: "api.html",
        confirmDelete: "confirm-delete.html"
      }
    }
  }
});

