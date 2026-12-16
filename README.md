# ai-workflow-automation

A visual editor for AI workflows. Drag nodes onto a canvas, connect them, and run the result: each node
passes its output to the next. Claude is the default AI step.

> **Status:** early development. Runs locally; there is no authentication or multi-user support yet.

## Features

- **Node canvas**: drag and drop nodes, connect them, pan and zoom, and pick a node to edit its settings.
- **Claude nodes**: prompt templates, an optional system prompt, a model picker (Claude Opus 5.5 by
  default), an effort level, and a max-token limit. Output streams into the canvas as it is written.
- **Other nodes**: manual trigger, HTTP request, text template, if/else branch, and output.
- **Live runs**: each node shows whether it is running, done, skipped or failed, with a preview of its output.
  Final results show up in the side panel, ready to copy.
- **Presets**: ready-made workflows to start from (see below).
- **Saving**: workflows are saved as JSON files in `data/workflows/`.

## Getting started

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env
```

Connect Claude with **one** of these:

- `ant auth login`: browser sign-in to a Claude Console account (no key needed), or
- set `ANTHROPIC_API_KEY` in `.env` (create a key at <https://platform.claude.com>).

Then start the app:

```bash
npm run dev
```

Open <http://localhost:5173>. The API server runs on port 3001, and Vite forwards `/api` requests to it.

| Script | What it does |
| --- | --- |
| `npm run dev` | Starts the API server and the web app with live reload |
| `npm run build` | Type-checks, then builds the web app into `dist/` |
| `npm start` | Runs the server in production mode and serves `dist/` |
| `npm run typecheck` | Type-checks everything |

## How workflows run

Nodes run one at a time, each after everything that feeds into it. Text fields accept placeholders:

- `{{input}}`: the output of all connected upstream nodes, joined by blank lines.
- `{{node.<id>}}`: the output of a specific earlier node. A node's id is shown in its settings panel.

An **If** node sends its input to either the `true` or the `false` handle. Nodes on the branch that isn't
taken are skipped. Loops are not allowed.

Claude nodes use adaptive thinking, with the effort setting controlling how much the model thinks. For the
models that support it, a request Claude declines is retried on a fallback model on the server
(`fallbacks: "default"`).

## Presets

| Preset | What it does |
| --- | --- |
| Summarize text | Text → summary with key points and action items |
| Blog post pipeline | Topic → outline → draft → social posts |
| Support ticket triage | Classifies a ticket, then drafts a reply or an escalation note |
| Web page digest | Fetches a URL and extracts the main points |
| Code review | Reviews a snippet for bugs, then suggests fixed code |
| Translate and localize | Translates text, then checks the translation in a second pass |

Opening a preset loads a copy. Save it to keep your changes. Presets are defined in
[server/presets.ts](server/presets.ts).

## Project structure

```
server/         Express API: workflow engine, Claude client, storage, presets
  index.ts      Routes; POST /api/run streams run events as newline-delimited JSON
  engine.ts     Runs a workflow graph in order
  claude.ts     Anthropic SDK calls
src/            Svelte 5 web app (Svelte Flow canvas)
shared/         Types and node defaults shared by the server and the web app
data/workflows/ Saved workflows (git-ignored)
```

## Security notes

The server only listens on `127.0.0.1` by default. HTTP request nodes can reach anything the machine
running the server can reach, so don't expose the server publicly without adding authentication and URL
restrictions. Keep API keys in `.env`, which is git-ignored.

## License

_No license chosen yet._
