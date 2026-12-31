import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

// Unit tests never reach a real Claude: without this, the Claude Code login on the machine would be used.
// It's set here, not in test.env, because SvelteKit reads the environment when this config loads.
if (process.env.VITEST) {
  process.env.CLAUDE_SIGN_IN = "api";
}

const REAL_PROVIDERS = "src/lib/server/providers/__tests__/real-providers.test.ts";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      // SvelteKit adds nonces or hashes for its own inline scripts. Svelte and Svelte Flow position things
      // with inline style attributes, which style-src-attr allows.
      csp: {
        mode: "auto",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self", "unsafe-inline"],
          "style-src-attr": ["unsafe-inline"],
          "img-src": ["self", "data:", "blob:"],
          "connect-src": ["self"],
          "font-src": ["self"],
          "object-src": ["none"],
          "base-uri": ["self"],
          "form-action": ["self"],
          "frame-ancestors": ["none"],
        },
      },
    }),
  ],
  test: {
    environment: "node",
    // npm run test:coverage. The scripts and the desktop app are listed though the browser, Docker and
    // desktop tests are what run them, so a new file without unit tests shows up.
    coverage: {
      include: ["src/**/*.{ts,svelte}", "scripts/**/*.js", "electron/**/*.js"],
      exclude: ["**/__tests__/**", "**/__live__/**", "src/lib/testing/**", "src/lib/components/ui/**"],
      reporter: ["text-summary", "html"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["**/node_modules/**", "**/*.live.test.ts", REAL_PROVIDERS],
          globalSetup: ["src/lib/testing/setup-run.ts"],
          setupFiles: ["src/lib/testing/setup.ts"],
        },
      },
      {
        // Calls the services in compose.test.yaml.
        extends: true,
        test: {
          name: "live",
          include: ["src/**/*.live.test.ts"],
          globalSetup: ["src/lib/testing/setup-run.ts"],
          setupFiles: ["src/lib/testing/setup.ts"],
          // The test files share the servers (GitLab's main branch, for one), so they take turns.
          fileParallelism: false,
          // The webhook catcher's certificate is from this test-only authority.
          env: {
            NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || "docker/test-services/web/certs/ca.crt",
          },
        },
      },
      {
        // Calls the providers set up in this checkout's own providers.json, so it doesn't get the
        // temporary folders of the other tests. Skipped without REAL_PROVIDERS=1.
        extends: true,
        test: {
          name: "real-providers",
          include: [REAL_PROVIDERS],
          env: { PROVIDERS_CONFIG: process.env.PROVIDERS_CONFIG || "data/providers.json" },
        },
      },
    ],
  },
});
