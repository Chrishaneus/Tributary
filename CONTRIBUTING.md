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

| Command             | What it checks                                                              |
| ------------------- | --------------------------------------------------------------------------- |
| `npm run typecheck` | Types, with `svelte-check`                                                  |
| `npm run lint`      | ESLint, and Prettier formatting (`npm run format` fixes formatting)         |
| `npm test`          | Unit and API tests (Vitest)                                                 |
| `npm run test:e2e`  | Browser tests (Playwright) against the production build, with Claude mocked |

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
- **Code used by both sides** (types, validation, the graph helpers) goes in `src/lib/`. It must not
  import from `src/lib/server/`.
- **API endpoints** are `+server.ts` files under `src/routes/api/`. Endpoints that change data should
  read their body with `readJson` and parse workflows with `workflowOr400` from `#lib/server/http.ts`.
- **UI components** from shadcn-svelte live in `src/lib/components/ui/`. They're generated: add or
  update them with `npx shadcn-svelte@latest add <name>` rather than editing them by hand.

## Adding a node kind

1. Add its settings type and kind name in `src/lib/types.ts`.
2. Add its defaults, title, color and icon in `src/lib/defaults.ts`, and add it to the palette in
   `src/lib/components/Sidebar.svelte`.
3. Run it in `executeNode` in `src/lib/server/engine.ts`.
4. Check its settings in `src/lib/validate.ts`, and list any fixed-choice settings in `ALLOWED` in
   `src/lib/server/schema.ts`.
5. Add its fields to `src/lib/components/Inspector.svelte`.
6. Add tests in `src/lib/server/__tests__/engine.test.ts`.

Saved workflows from before the change keep working: missing settings are filled in from the defaults
when a workflow is saved or run.

## Commits

Keep each commit to one change, with a message that says what it does.
