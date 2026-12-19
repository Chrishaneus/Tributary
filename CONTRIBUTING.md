# Contributing

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Set `MOCK_CLAUDE=1` in `.env` to work without Claude credentials: Claude nodes then return fake text
(or sample JSON for JSON output), and nothing is billed.

## Checks

Run these before opening a pull request. CI runs the same ones.

| Command                           | What it checks                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`               | Types, with `svelte-check`                                                                                                                                                                                                                                    |
| `npm run lint`                    | ESLint, and Prettier formatting (`npm run format` fixes formatting)                                                                                                                                                                                           |
| `npm test`                        | Unit and API tests (Vitest)                                                                                                                                                                                                                                   |
| `npm run test:e2e`                | Browser tests (Playwright) against the production build, with Claude mocked                                                                                                                                                                                   |
| `npm run test:real-claude`        | Browser tests of the Claude, Agent and Classify nodes against real Claude: billed to the API key (a few cents a run) or counted against the Claude Code login's plan. Skipped unless run as `REAL_CLAUDE=1 npm run test:real-claude`, and without credentials |
| `npm run test:real-claude:docker` | The same tests against the app in a throwaway Docker container, with `ANTHROPIC_API_KEY` from `.env`; also needs `REAL_CLAUDE=1`                                                                                                                              |
| `npm run test:desktop`            | The Electron desktop app, driven by Playwright with its window hidden and Claude mocked                                                                                                                                                                       |

The first browser test run needs a browser: `npx playwright install chromium`. To use a Chromium
that's already installed, set `CHROMIUM_PATH` to its executable.

## Things that differ from most SvelteKit tutorials

This project uses **SvelteKit 3**, which changed a few things that older guides still show:

- **`#lib`, not `$lib`.** Shared code is imported through the subpath imports in `package.json`, with the
  file extension: `import { api } from "#lib/api.ts"`, `import Editor from "#lib/Editor.svelte"`.
- **Environment variables** are declared in `src/env.ts` with `defineEnvVars`, and read from
  `$app/env/private` (server) or `$app/env/public` (browser). Add a variable there before using it.
- **No `svelte.config.js`.** SvelteKit options go to `sveltekit({ ... })` in `vite.config.ts`.
- **`tsconfig.json` extends `$app/tsconfig`**, and its `types` must include `$app/types`.

## Where things go

- **Server-only code** goes in `src/lib/server/`. SvelteKit refuses to bundle it for the browser.
- **Browser-only code** goes in `src/lib/client/`, and reactive stores in `src/lib/client/state/`.
- **Code used by both sides** (types, validation, the graph helpers) goes in `src/lib/common/`. It must
  not import from `src/lib/server/` or `src/lib/client/`.
- **API endpoints** are `+server.ts` files under `src/routes/api/`. Endpoints that change data should
  read their body with `readJson` and parse workflows with `workflowOr400` from
  `#lib/server/request-body.ts`.
- **Names:** TypeScript modules use kebab-case (`run-session.svelte.ts`); Svelte components use
  PascalCase (`RunPanel.svelte`). Tests sit in a `__tests__` folder next to the code they cover.
- **UI components** from shadcn-svelte live in `src/lib/components/ui/`. They're generated: add or
  update them with `npx shadcn-svelte@latest add <name>` rather than editing them by hand.

## Adding a node kind

1. Add its settings type and kind name in `src/lib/common/types/nodes.ts`.
2. Add its defaults, title, color and icon in `src/lib/common/node-catalog.ts`, and add it to a category in
   `PALETTE` in the same file (a test fails if a kind is missing).
3. Put the work it does in `src/lib/server/nodes/`, and call it from `executeNode` in
   `src/lib/server/engine/execute-node.ts`.
4. Check its settings in `checkNodeSettings` in `src/lib/common/validation/node-checks.ts`, list text
   fields that take placeholders in `src/lib/common/validation/templated-text.ts`, and list any
   fixed-choice settings in `ALLOWED` in `src/lib/server/workflow-schema.ts`.
5. Add a settings component in `src/lib/components/inspector/settings/` and register it in `SETTINGS`
   in `src/lib/components/inspector/Inspector.svelte`.
6. Add tests in `src/lib/server/nodes/__tests__/`.
7. Optional: give it items of its own in its right-click menu (and the **⋯** menu in its settings). Add a
   file in `src/lib/client/editor/menu/nodes/` that returns them from a `NodeMenuContext`, and list it in
   `NODE_MENUS` in `menu/nodes/index.ts`; the type checks that the items get this kind's settings. Items
   change the workflow only through the context, so each change is one undo step. Add the kind's title to
   `WITH_OWN_ITEMS` in `tests/e2e/canvas-menus.spec.ts`.

Saved workflows from before the change keep working: missing settings are filled in from the defaults
when a workflow is saved or run.

## Commits

Keep each commit to one change, with a message that says what it does.
