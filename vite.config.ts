import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

// Unit tests never reach a real Claude: without this, the Claude Code login on the machine would be used.
// It's set here, not in test.env, because SvelteKit reads the environment when this config loads.
if (process.env.VITEST) {
  process.env.CLAUDE_SIGN_IN = "api";
}

// The live tests' webhook catcher uses a certificate from this test-only authority. Node reads
// NODE_EXTRA_CA_CERTS when a process starts, so it's set here, before Vitest starts its workers.
const live = process.env.npm_lifecycle_event === "test:live";
if (live) {
  process.env.NODE_EXTRA_CA_CERTS ??= "docker/test-services/web/certs/ca.crt";
}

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
    // *.live.test.ts files call the services in compose.test.yaml, so only npm run test:live runs them.
    include: [live ? "src/**/*.live.test.ts" : "src/**/*.test.ts"],
    exclude: live ? [] : ["**/node_modules/**", "**/*.live.test.ts"],
    // Live test files share the servers (GitLab's main branch, for one), so they take turns.
    fileParallelism: !live,
    environment: "node",
    setupFiles: ["src/lib/testing/setup.ts"],
  },
});
