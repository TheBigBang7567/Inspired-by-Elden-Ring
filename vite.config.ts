import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    allowedHosts: true,
  },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "babylon",
              test: /@babylonjs/,
              minSize: 20 * 1024,
              maxSize: 450 * 1024,
            },
          ],
        },
      },
    },
  },
});
