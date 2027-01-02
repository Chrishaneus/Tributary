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

Run these before opening a pull request. CI (`.github/workflows/ci.yml`) runs them side by side, except
the ones that call real Claude, and GitLab's live tests run nightly (`live-gitlab.yml`).

| Command                           | What it checks                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`               | Types, with `svelte-check`                                                                                                                                                                                                                                    |
| `npm run lint`                    | ESLint, and Prettier formatting (`npm run format` fixes formatting)                                                                                                                                                                                           |
| `npm test`                        | Unit and API tests (Vitest)                                                                                                                                                                                                                                   |
| `npm run test:coverage`           | The same tests, and which lines they run: a summary, and a page per file in `coverage/index.html`                                                                                                                                                             |
| `npm run test:e2e`                | Browser tests (Playwright) against the production build, with Claude mocked, including accessibility checks with axe                                                                                                                                          |
| `npm run test:visual:docker`      | Screenshots of the editor, its menus and the settings page, compared with `tests/visual/__screenshots__`, in Playwright's Docker image (see below)                                                                                                            |
| `npm run test:real-claude`        | Browser tests of the Claude, Agent and Classify nodes against real Claude: billed to the API key (a few cents a run) or counted against the Claude Code login's plan. Skipped unless run as `REAL_CLAUDE=1 npm run test:real-claude`, and without credentials |
| `npm run test:real-claude:docker` | The same tests against the app in a throwaway Docker container, with `ANTHROPIC_API_KEY` from `.env`; also needs `REAL_CLAUDE=1`                                                                                                                              |
| `npm run test:docker`             | Builds the Docker image and starts it with Claude mocked and a password, then signs in, runs and saves a workflow, and finds it again after a restart; removes the container afterwards                                                                       |
| `npm run test:desktop`            | The Electron desktop app, driven by Playwright with its window hidden and Claude mocked                                                                                                                                                                       |
| `npm run test:live`               | Database, Email, Git, AWS, Google Cloud, Azure, HTTP, RSS, Browser and chat nodes, the Agent's Git tool and whole workflows, against the servers in `compose.test.yaml` (see below)                                                                           |

The first browser test run needs a browser: `npx playwright install chromium`. To use a Chromium
that's already installed, set `CHROMIUM_PATH` to its executable.

Tests never use `data/`, which has your own workflows and runs. Each unit test file gets a temporary folder
(`src/lib/testing/setup.ts`), with `testFolder` and `newFolder()` from `src/lib/testing/test-folder.ts` for files
of its own, and a test that would fall back to `data/` fails. The browser tests' servers have one too.

The Playwright suites share their settings in `tests/suite.ts`, and each has its own port (`tests/ports.js`) and
output folder, so they can run side by side. They all build the app into `build/`, though: to run several at once,
build it first and set `APP_BUILT=1`.

```bash
npm run build
APP_BUILT=1 npm run test:e2e
```

In browser tests, wait for something the page shows, or move the page's clock (`page.clock`), rather than for a
fixed time.

### Screenshots

Fonts and rendering differ from machine to machine, so the screenshot tests run only in Playwright's
Docker image (`mcr.microsoft.com/playwright`, the same version as `@playwright/test`), on your machine
and in CI. The comparison is strict: a slightly different gray fails it. After a change you meant to
make, update the screenshots and commit them with it:

```bash
npm run test:visual:docker -- --update-snapshots
```

On Linux the container runs as you, with the repository's `node_modules`. On Windows or macOS, let the
CI job's report show the differences instead. Both take the image's version from `@playwright/test`, so
upgrading that may need new screenshots.

### Test services

`compose.test.yaml` runs real servers to try nodes against, on `127.0.0.1` only:

| Service    | Address                                                              | For                                                                                                     |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Postgres   | `127.0.0.1:5433`                                                     | Database nodes; sample `customers` and `orders` tables, a read-only role                                |
| Mailpit    | SMTP `127.0.0.1:1025`, inbox [127.0.0.1:8025](http://127.0.0.1:8025) | Email nodes; catches every message                                                                      |
| Phorge     | [127.0.0.1:8090](http://127.0.0.1:8090)                              | Git nodes with the Phabricator provider; user `tester` with an API token                                |
| GitLab     | [127.0.0.1:8929](http://127.0.0.1:8929)                              | Git nodes with the GitLab provider; project `root/sandbox`, with `--profile gitlab`                     |
| AWS        | `127.0.0.1:5005`                                                     | AWS nodes with the Endpoint setting: S3 and SQS (moto, which takes any keys)                            |
| GCS        | `127.0.0.1:4443`                                                     | Google Cloud nodes with the Endpoint setting: Cloud Storage (fake-gcs-server)                           |
| Azurite    | `127.0.0.1:10000`                                                    | Azure nodes: Blob Storage, with the development account in `secrets.env` (it checks request signatures) |
| Web        | [127.0.0.1:8091](http://127.0.0.1:8091), HTTPS `127.0.0.1:8443`      | HTTP, RSS and Browser nodes (a sample site and feed); Slack, Discord and Teams nodes                    |
| Juice Shop | [127.0.0.1:3001](http://127.0.0.1:3001)                              | The Penetration test preset's practice target, insecure on purpose, with `--profile pentest`            |

```bash
docker compose -f compose.test.yaml up -d --wait                  # Postgres, Mailpit, Phorge, AWS, GCS, Azurite, web
docker compose -f compose.test.yaml --profile gitlab up -d --wait # and GitLab: ~4 GB of memory, minutes to start
docker compose -f compose.test.yaml --profile pentest up -d --wait juice-shop # only the practice target
npm run test:live
docker compose -f compose.test.yaml --profile gitlab down -v      # stop them and delete their data
```

`docker/test-services/secrets.env` has the `SECRET_` values that point nodes at them; copy the lines
into `.env` to use them from the editor. They're fixed test values, as are the services' passwords
(GitLab's `root` signs in with the one in `compose.test.yaml`), so never expose these services. The
live tests skip GitLab when it isn't running.

GitHub has no local stand-in, so its live tests use a real throwaway repository, and only when given
one: set `GITHUB_TEST_REPO=owner/name` and `SECRET_GITHUB_TEST_TOKEN` to a fine-grained token for that
repository alone (read and write on Contents, Issues and Pull requests). Each run opens and closes an
issue and two pull requests and merges one of them. The nightly workflow runs them when the repository
has a `TEST_GITHUB_REPO` variable and a `TEST_GITHUB_TOKEN` secret.

The web service's HTTPS side catches webhooks: the chat nodes post to `/hooks/<name>`, and
`/_requests/<name>` lists what arrived. Its certificate is signed by a test-only authority,
`docker/test-services/web/certs/ca.crt` (its private key was thrown away), which `npm run test:live`
trusts through `NODE_EXTRA_CA_CERTS`. To post to it from the editor, start the app with
`NODE_EXTRA_CA_CERTS=docker/test-services/web/certs/ca.crt`. The Browser node's live tests need
Chromium (`npx playwright install chromium`, or `CHROMIUM_PATH`).

## Things that differ from most SvelteKit tutorials

This project uses **SvelteKit 3**, which changed a few things that older guides still show:

- **`#lib`, not `$lib`.** Shared code is imported through the subpath imports in `package.json`, with the
  file extension: `import { api } from "#lib/api.ts"`, `import Editor from "#lib/Editor.svelte"`.
- **Folders with an `index.ts`** are imported by their folder: `import { PRICES } from "#lib/common/constants"`. Each has
  a line of its own under `imports` in `package.json`, since subpath imports don't look for an `index.ts` by themselves.
  A new file goes in its folder's `index.ts`; files inside the folder import from each other directly. The
  `local/folder-imports` rule checks both. `server/engine`, `claude`, `providers`, `nodes`, `mcp`, `storage` and
  `generator` have none on purpose: it would make import loops, or load SDKs where they aren't used.
- **Environment variables** are declared in `src/env.ts` with `defineEnvVars`, and read from
  `$app/env/private` (server) or `$app/env/public` (browser). Add a variable there before using it.
- **No `svelte.config.js`.** SvelteKit options go to `sveltekit({ ... })` in `vite.config.ts`.
- **`tsconfig.json` extends `$app/tsconfig`**, and its `types` must include `$app/types`.

## Where things go

- **Server-only code** goes in `src/lib/server/`. SvelteKit refuses to bundle it for the browser.
- **Browser-only code** goes in `src/lib/client/`, and reactive stores in `src/lib/client/state/`.
- **Code used by both sides** (types, validation) goes in `src/lib/common/`. It must
  not import from `src/lib/server/` or `src/lib/client/`.
- **Constants** shared by both sides (limits, formats, lists of choices) go in `src/lib/common/constants/`, one file
  per topic, and are imported from there.
- **Code only about nodes and their connections** goes in the `nodes/` directory of its side: `src/lib/common/nodes/`,
  `src/lib/client/nodes/`, `src/lib/components/nodes/` or `src/lib/server/nodes/`. Constants and types stay in
  `src/lib/common/constants/` and `src/lib/common/types/`.
- **The editor's state** is in `src/lib/client/editor/`: `open-workflow.svelte.ts` holds the workflow on the
  canvas, its selection and its undo steps, `documents.svelte.ts` opens, saves and deletes workflows,
  `canvas-commands.svelte.ts` changes the nodes, `editor-menus.svelte.ts` has the right-click menus,
  `workflow-checks.svelte.ts` finds problems and `workflow-runs.svelte.ts` runs the workflow. `Editor.svelte` only
  connects them to the page.
- **Settings fields** use `TextField`, `TextareaField` and `NumberField` from `src/lib/components/controls/`.
- **API endpoints** are `+server.ts` files under `src/routes/api/`. Endpoints that change data should
  read their body with `readJson` and parse workflows with `workflowOr400` from
  `#lib/server/request-body.ts`.
- **Names:** TypeScript modules use kebab-case (`run-session.svelte.ts`); Svelte components use
  PascalCase (`RunPanel.svelte`). Tests sit in a `__tests__` folder next to the code they cover.
- **UI components** from shadcn-svelte live in `src/lib/components/ui/`. They're generated: add or
  update them with `npx shadcn-svelte@latest add <name>` rather than editing them by hand.

## Code style

`npm run lint` checks these, and `npx eslint --fix .` followed by `npm run format` fixes some of them:

- Braces on every `if` and loop, also one-line guards.
- Two or more parameters each on their own line, and so are the fields of an object passed to a call, and the parts
  of an `if` with three or more conditions. Callbacks passed straight to a call, such as `sort((first, second) => …)`,
  stay as they are. `tools/prettier-plugin.js` and `tools/eslint-rules.js` do this for you.
- An import of three or more things has each on its own line, a default import counted too. The same two tools do this.
- Imports are in alphabetical order of the package or path they come from, which `npx eslint --fix` does. An import
  without names, such as a stylesheet, runs for its effects: it stays where it is, and nothing moves past it.
- A blank line after a block, and between declarations and the action or return that follows them.
- No nested ternaries. Use a small function with early returns, or a lookup table.
- Object types with one field per line. Name a type that's used more than once.
- Names written out, also in short callbacks: `response`, not `res`; `nodes.map((node) => node.id)`, not `n`. Very
  common abbreviations (`id`, `url`, `max`) are fine, and so are `i` for an index and `x` and `y` for positions.
- At most three parameters; beyond that, one options object, so the arguments are named: `send({ config, call, signal, policy })`.
  Tests are exempt.
- Functions of at most 80 lines, blank lines and comments apart. Give the steps of a longer one functions of their own.
  Templates (`src/lib/server/presets/`) and tests are exempt.
- Regex groups with names: `const [, kind, id] = match`, not `match[1]`.
- Exported types in the `types.ts` beside the code, or in `src/lib/common/types/` when the browser and the server
  share them. A type only one file uses stays next to its code, not exported.

These are up to you and the reviewer:

- One blank line between separate steps, and none between lines that belong together, such as a value and
  the `if` that checks it.
- One job per function. Return results rather than adding to a list the caller passed in.
- Names for limits, and for regexes and conditions that aren't obvious.

## Adding a node kind

1. Add its settings type to `src/lib/common/types/nodes.ts`, and list it in `NodeConfigMap` there. The type
   checks then point at every table below that still misses the kind.
2. Add its defaults, title, color and icon in `src/lib/common/constants/node-catalog.ts`, and add it to a category in
   `PALETTE` in the same file (a test fails if a kind is missing).
3. Describe it in `src/lib/common/nodes/specs/`, in its category's file: the settings that take placeholders,
   the ones with fixed choices, and the function that checks the settings.
4. Put the work it does in `src/lib/server/nodes/`, and call it from its category's file in
   `src/lib/server/node-runners/`.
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
