import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  accountId: "9a7c1841febaacf658f40042bcb44b69",
  worker: {
    name: "references-validation-proxy",
    entrypoint: "./src/index.ts",
    compatibilityDate: "2026-12-14",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    env: {
      ALLOWED_ORIGINS: bindings.text(
        "https://zabbonat.github.io,http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"
      ),
      POLITE_USER_AGENT: bindings.text(
        "CheckIfExist/2.0 (+https://zabbonat.github.io/References-Validation/; mailto:diletta.abbonato@unimib.it)"
      ),
    },
  },
});
