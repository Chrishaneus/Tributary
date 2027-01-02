# Tributary

Tributary is a visual editor for AI workflows. Drag nodes onto a canvas, connect them, and run the
result: each node passes its output to the next. Claude is the default AI step.

> **Status:** early development. Runs locally; there is no authentication or multi-user support yet.

## Features

- **Node canvas**: drag and drop nodes, connect them, pan and zoom, and pick a node to edit its settings.
- **Sidebar**: the **Nodes** tab lists every node, with a search; drag one onto the canvas or click to add
  it. The **Workflows** tab lists your saved workflows and the presets, with a search. The sidebar remembers
  which tab was open.
- **Right-click menus**: on a node (rename, duplicate, copy, add a node after it, what happens if it fails, disconnect,
  delete, and items of its own, such as a Claude node's model and effort, an HTTP node's "Copy as
  curl", or "Send a test message" on messaging nodes, which sends a fixed message
  with the node's settings after asking), on a selection (align, duplicate, delete), on a connection (insert a node into it) and on empty
  canvas (add a node or paste where you clicked). A node's own items are also behind the **⋯** button in
  its settings. Saved workflows and drafts in the **Workflows** tab have menus too (open, duplicate,
  export, delete or discard), and so do runs in **History** (show it, run again with its input, copy its
  input or error).
- **Claude nodes**: prompt templates, an optional system prompt, a model picker (Claude Opus 5.5 by
  default), an effort level, and a max-token limit. Output streams into the canvas as it is written. A Claude
  node can also return JSON that matches a schema you give it (structured outputs), and can use web search
  and web fetch, which run on Anthropic's servers.
- **Other nodes**: triggers, HTTP, Git, Slack, a browser, branching, lists and more. See [Nodes](#nodes).
- **Live runs**: each node shows whether it is running, done, skipped or failed, with a preview of its output.
  The connections show the path the run took: the one whose data a node is working on moves, the ones
  data went down turn green, and the rest (such as the branch an If didn't take) are dimmed. Final
  results show up in the side panel, ready to copy.
- **Presets**: ready-made workflows to start from (see below).
- **Saving**: workflows are saved as JSON files in `data/workflows/`. **Export** downloads one as a file;
  **Import** opens a file as a new workflow.
- **Unsaved drafts**: while a workflow has unsaved changes, a copy is kept in your browser, so reloading
  the page, a crash or restarting the server doesn't lose them. Next time, a bar offers to **Restore** or
  **Discard** them, and says if the workflow was saved again since. The **Workflows** tab marks saved
  workflows that have a draft, and lists drafts of workflows never saved under **Unsaved drafts**.
  Saving deletes the draft. Turn drafts
  off under **Workflow → Keep unsaved drafts**, which also deletes the ones kept so far.
- **MCP**: use the tools, resources and prompts of any MCP server in workflows (an MCP tool node, or an
  Agent's tools), and run saved workflows from MCP clients such as Claude Code and Claude Desktop, over
  HTTP or stdio. See [MCP](#mcp).
- **Run history**: the last 200 runs of each saved workflow (from the editor, webhooks, schedules, messages or MCP;
  `RUNS_KEEP_PER_WORKFLOW` changes how many) are kept in an SQLite database, `data/runs/history.sqlite`.
  Open one from **History** to see its results, and the path it took, on the canvas. A run that went on without a
  failed step has a "!" and the step's name, one still going has a "…", and one that a crash cut off says so. History kept as JSON
  files by earlier versions is moved into the database the first time it opens, and the old files are
  kept in `data/runs/before-sqlite/`.

## Nodes

| Node               | What it does                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Start**          |                                                                                                                                        |
| Manual trigger     | Starts a run with the run input, or its sample input                                                                                   |
| **AI**             |                                                                                                                                        |
| Claude             | Asks Claude; text or JSON output, web search and fetch, thinking summaries                                                             |
| Agent              | Claude works on a task over several turns with tools: HTTP, a browser, read-only git, MCP, web search                                  |
| Classify           | Claude picks one of your categories (or "other"); the run takes that category's branch                                                 |
| Embeddings         | Finds the items of a list most like a query, with an OpenAI-compatible or Gemini provider                                              |
| **Connect**        |                                                                                                                                        |
| HTTP request       | Calls a URL; can convert HTML to readable text                                                                                         |
| Git                | GitHub, GitLab or Phabricator: files, issues, comments; open, update and merge pull requests                                           |
| Local repository   | Changes code on this machine: prepares a branch in a worktree, tests, shows the diff, commits and pushes                               |
| Browser            | Opens a page in headless Chromium and reads its text, HTML, matching elements or links                                                 |
| RSS feed           | Reads the newest items of an RSS or Atom feed as a JSON list                                                                           |
| MCP tool           | Calls a tool, reads a resource or gets a prompt from an MCP server; arguments can use placeholders                                     |
| Database           | Runs a read-only SQL query on Postgres or SQLite (30 seconds at most) and returns the rows as JSON                                     |
| File               | Reads, writes, appends to or lists files inside the files folder, as text or in base64                                                 |
| AWS                | Reads, writes or lists files in S3, calls a Lambda function, or sends an SQS message                                                   |
| Google Cloud       | Reads, writes or lists Cloud Storage files, calls a Cloud Run service or function, or publishes to Pub/Sub                             |
| Azure              | Reads, writes or lists Blob Storage files, calls an Azure Function, or sends a Service Bus message                                     |
| **Messaging**      |                                                                                                                                        |
| Slack message      | Posts to a Slack channel through an incoming webhook, then passes its input on                                                         |
| Discord message    | Posts a message, with a file if you like, to a Discord channel through a webhook, then passes its input on                             |
| Teams message      | Posts to a channel through a webhook; or, as a Microsoft account, posts, replies, chats or reads                                       |
| Telegram           | Sends a message, photo, file or voice message as a bot, or reads the messages the bot got lately (to find chat ids)                    |
| WhatsApp           | Sends text, a file or an approved template from a business number (Cloud API)                                                          |
| Messenger          | Messages someone who wrote to a Facebook Page, or lists its conversations                                                              |
| Viber              | Sends a message as a bot to one subscriber, or broadcasts it to up to 300                                                              |
| Email              | Sends an email, with an attachment if you like, through the SMTP server in the secret `SMTP_URL`                                       |
| **Social**         |                                                                                                                                        |
| Facebook           | Posts to a Page (text with a link, photo or video), reads a post's comments, or replies to one                                         |
| Instagram          | Publishes a photo or a reel on a business or creator account, reads a post's comments, or replies to one                               |
| X                  | Posts or replies to a post, with an image or video if you like, or reads recent mentions, as a connected account                       |
| Reddit             | Submits a text, link or picture post, comments on a post or comment, or reads a subreddit's newest posts or a post's comments          |
| LinkedIn           | Posts text, with an image if you like, or comments on a post or comment, as the connected member, or as a company page they administer |
| TikTok             | Posts a video from the files folder or a public address; only privately until TikTok has reviewed the app                              |
| **Logic**          |                                                                                                                                        |
| If                 | Sends its input down the true or false branch                                                                                          |
| Switch             | Sends its input down the branch of the first matching case, or `default`                                                               |
| Approval           | Pauses the run until a person approves or rejects, then takes that branch                                                              |
| Call workflow      | Runs another saved workflow as one step; its Output results become this step's output                                                  |
| Merge              | Combines several inputs into one                                                                                                       |
| Wait               | Pauses before passing its input on                                                                                                     |
| Code               | Runs a JavaScript snippet in a sandbox, with a memory and time limit                                                                   |
| Template           | Builds text from placeholders                                                                                                          |
| **Lists and data** |                                                                                                                                        |
| Split              | Turns text into a JSON list                                                                                                            |
| Filter             | Keeps the list items that match                                                                                                        |
| Sort               | Sorts a list, optionally by a field                                                                                                    |
| Limit              | Keeps the first or last items of a list                                                                                                |
| Aggregate          | Counts, sums, averages, finds the minimum or maximum, or lists distinct values, optionally grouped                                     |
| JSON               | Picks a field from JSON                                                                                                                |
| Extract            | Pulls emails, links, numbers or a pattern out of text                                                                                  |
| CSV                | Turns CSV into a JSON list, or a list into CSV                                                                                         |
| Date and time      | Takes the current time or a date from the input, shifts it and formats it                                                              |
| **Finish**         |                                                                                                                                        |
| Output             | Collects a result                                                                                                                      |

**Sending files.** Messaging and social media nodes have a **File** setting: a path in the files folder (`photos/today.jpg`) or an
`https://` address, with placeholders if you like. Files can be up to 50 MB, and each service has lower limits of its
own. The run's history keeps the file's name and size, not the file.

- **To send what another node made**, such as a picture from S3, save it first: read it with **Content as** set to
  Base64, write it with a File node (also Base64), and give its path in the message.
- **Viber** and **Instagram photos** take only a public address, because the service fetches the file itself.
  **Teams** takes images only, as a connected account, and **Slack**'s webhooks take no files.
- **Messenger** and **Viber** can't always show text with a file, so the text follows as a second message.
- **X** accounts connected before the app could upload files need reconnecting under Settings.
- **Reddit** doesn't document its picture uploads; they work as in PRAW, the usual Python library for Reddit.

**Answering comments.** Facebook, Instagram and Reddit nodes read a post's comments as a JSON list, and reply to one by its
id. To answer each, give the list to a **Call workflow** node set to run once per item with the input `{{item}}`, whose workflow writes the reply
and sends it (with an **Approval** step between, if you like).

- Each comment says how many `replies` it has. **Filter** the list to those with 0 first, or a scheduled workflow answers
  the same comments again each time.
- **Facebook** needs the `pages_manage_engagement` permission: add it to your Meta app, then reconnect accounts that were
  connected before.
- **LinkedIn** comments on a post or replies to a comment by its address, but can't list comments: LinkedIn gives few
  apps the permission to read them. It may also ask for more than `w_member_social` to comment.
- **X** reads mentions and replies to posts. **TikTok** nodes only post videos.

**Git node.** Tokens are [secrets](#secrets): `GITHUB_TOKEN`, `GITLAB_TOKEN` and `PHABRICATOR_TOKEN` by default. Reading public repositories works without a token; anything that changes the
server needs one.

- **Provider: From the address** works with any of them: enter the address of a repository, issue, pull request or CI run,
  and the node finds the provider, server, number and token. It knows github.com and gitlab.com; list your own servers
  under **Settings › Git servers**, one per line, or in `GIT_SERVERS` in `.env`, separated by `;`. Each has its address, its provider, and
  optionally its token secret's name and API address:

  ```
  GIT_SERVERS="git.example.com gitlab WORK_GITLAB_TOKEN; phab.example.com phabricator"
  ```

  Any other server is refused, so an address in a run's input can't send a token somewhere else. `owner/name` without a
  server is on the first one listed, or else on github.com. If SSH addresses use another host name, list that too, with the
  API address of the real one: `ssh.phab.example.com phabricator https://phab.example.com`.

- **Create a pull request** (a merge request on GitLab) opens one from a branch that already exists. Leave
  **Merge into** empty for the default branch. Its output has the new request's `number` and `url`, for
  later nodes such as a Slack message.
- **Get an issue** reads its text, labels, up to 100 comments, and the pull requests that mention it.
- **Update a pull request** changes the title, description, target branch, or closes or reopens it.
  Fields left empty stay as they are.
- **Comment on a pull request** posts to its conversation. On GitLab this is a merge request's own
  comments; **Comment on an issue** posts to issues only.
- **Merge a pull request** merges it with a merge commit, as one squashed commit, or (GitHub only) rebased
  onto the target, with an optional commit message. On GitLab the project's merge method decides between a
  merge commit, semi-linear or fast-forward. Put an **Ask a person** step before it to approve each merge.
  A request that can't be merged yet (conflicts, a draft, checks or approvals still due) fails the node.
- **List merged pull requests** gives up to 100 that were merged after a day, with their text. Phabricator only tells when a
  revision last changed, so older ones that changed since are listed too.
- **Get a CI run** reads a GitHub Actions run or GitLab pipeline: its result, branch, and failed jobs with the end of the first
  three logs.
- **Create a release** makes one for a tag, as a draft if you like. GitLab has no drafts, and its tag must exist already.
- **Phabricator** (and Phorge, its community fork) needs the server's address and a Conduit API token.
  Revisions stand in for pull requests and tasks for issues: list open tasks, get a revision with its
  diff, create a task, comment on a task or revision (`T12`, `D34`), create a revision, and update one
  (abandon or reclaim it). Phabricator makes revisions from a raw diff rather than a branch: give
  **Create a revision** the output of `git diff` (for example `{{input}}`), a test plan (servers require
  one unless `differential.require-test-plan-field` is off), and optionally the repository's short name, callsign or PHID. It can't read files, CI runs or releases, or merge: revisions are landed from a working copy with
  `arc land`.

**Local repository node.** Works on a copy of a repository on this machine, where the Git node only talks to a
server. It needs `git`, which the Docker image doesn't have. Add repositories under **Settings → Repositories** first: a name,
a folder you already have or an address to clone (or both), and the commands that set it up, test it and, for dependency updates, refresh its lock files. **Check** tries
the address and suggests commands from the repository's files. They are kept in `data/repositories.json`.

- **List the repositories** gives the ones that are set up, for a model or a later step to choose from.
- **Prepare a branch** makes a new branch in a folder of its own (a git worktree), from the newest commit of the
  default branch or of **Start from**, and runs the setup commands. Your own folder's files, branch and uncommitted
  changes stay as they are. Without a branch name it makes a copy to read, which can't be committed. Its output has the `workspace`, which the other actions take.
- **In a container:** without one, the commands run as you, with your files and network, on code a model may have written.
  Give the repository a **container image** with the tools they need, such as `node:24`, and they run in Docker
  containers that get the worktree, a home folder of their own, and nothing else of this machine. Tests have no
  network unless you allow it; setup and update commands do, to download dependencies, which also lets them reach your local
  network. The worktree's `.git` can't be changed in there, and git itself doesn't work, so tests that call git need
  to run without a container. Node's image has `npm`; for other tools, such as `pnpm`, use an image that has them.
- **Run its tests** runs the test commands and reports whether they `passed`, with their output. Failing tests
  don't fail the node, so a later step can decide. Files the tests leave behind are put back.
- **Show its changes**, **Commit its changes** and **Push its branch** do what they say. Pushing never forces, never
  goes to the default branch, and never overwrites a branch someone else made. Open the pull request with a Git node.
  For Phabricator, which takes a diff instead, it can leave out the push.
- **Remove its worktree** deletes the folder, and the branch too when everything on it was pushed. Worktrees left behind
  by failed or rejected runs are removed once nothing has used them for 14 days: what wasn't committed is committed to their
  branch first, and a branch that wasn't pushed stays in the repository.
- **To let an Agent change the code**, give the worktree to its **Work in a repository** setting. It can then list, search and read
  files there, change them and run the tests if you allow it, and commit when it's done.
- **With several repositories**, run the nodes once per item: each item goes on with what the node found added to it, such as
  `workspace`, `tests` or `commit`. These nodes take one item at a time, in the list's order, so a branch can start
  from an earlier one.

**AWS node.** The keys are [secrets](#secrets): `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` by default, or other names set in the node, plus an optional session token
for temporary credentials. Make a key for the workflow alone, allowed only what it does: for example an
IAM user whose policy allows `s3:GetObject` on one bucket, or `sqs:SendMessage` on one queue. Every call
goes through the same network rules as HTTP nodes.

- **S3** files can be up to 5 MB, as text or in base64. **List a folder** lists the objects and folders directly
  under a prefix as a JSON list, like the File node. Writing marks JSON as `application/json` and passes
  the input on.
- **Lambda** calls a function and waits for its result. The event is the node's content; text that isn't
  JSON is sent as a JSON string. A function that throws fails the node with its error.
- **SQS** sends the content as a message to a queue, by its URL, and passes the input on.
- **Endpoint** sends every call to another address instead, such as an S3-compatible service (MinIO,
  Cloudflare R2) or a local test server.

**Google Cloud node.** It signs in as a service account, with the account's JSON key as the [secret](#secrets) `GCP_SERVICE_ACCOUNT` (or another name set in the node): the file's text, or the file
in base64 (`base64 -w0 key.json`). Make an account for the workflow alone and give it only the roles it
needs on the resources it uses, such as Storage Object Viewer on one bucket, Pub/Sub Publisher on one
topic, or Cloud Run Invoker on one service. Every call goes through the same network rules as HTTP nodes.

- **Cloud Storage** files can be up to 5 MB, as text or in base64. **List a folder** lists the objects and folders
  directly under a prefix as a JSON list, like the File node. Writing passes the input on.
- **Call a Cloud Run service or function** sends a GET or POST to its URL with the account's ID token, so
  services that require sign-in work, and returns the reply.
- **Pub/Sub** publishes the content to a topic and passes the input on. A topic's name alone means one in
  the key's project; otherwise give `projects/<project>/topics/<name>`.
- **Endpoint** sends Cloud Storage and Pub/Sub calls to another address, such as an emulator.

**Azure node.** Each service has its own [secret](#secrets):

- **Blob Storage** uses the storage account's connection string (`AZURE_STORAGE_CONNECTION_STRING` by default). With an account key, requests are signed with it and the key never leaves the app; a
  connection string with a SAS token (`BlobEndpoint=…;SharedAccessSignature=…`) is better, since it can be
  limited to one container, to reading, and to a time. Files can be up to 5 MB, as text or in base64, and **List a
  folder** works like the File node's. A `BlobEndpoint` such as `http://127.0.0.1:10000/devstoreaccount1`
  points it at Azurite, the local emulator.
- **Call an Azure Function** sends a GET or POST to the function's URL, with its function key from a
  secret when one is set, and returns the reply.
- **Service Bus** sends the content to a queue or topic, using the namespace's connection string
  (`AZURE_SERVICEBUS_CONNECTION_STRING`); use a shared access policy that can only send. It passes
  the input on.

Secret parts of connection strings and keys (an account key, a SAS signature, a private key) are hidden
on their own too, wherever a run reports text.

An **Agent** node's read-only Git tool reads GitHub and GitLab, and also a Phabricator server when one is
set in its settings (open tasks, and revisions with their diffs), with its own Conduit token secret.

**An Agent's limits.** Under **Limits on HTTP requests and pages**, an Agent's HTTP and page tools can be held to certain hosts
(exact names and ports, or `*.example.com`), kept off paths, and limited to some methods, a number of requests in total,
and a number per second. They apply to redirects and to everything a page loads, and only narrow `HTTP_ALLOWED_HOSTS`. Pages that
redirect aren't followed then; the agent opens the new address itself. **Test accounts** are secrets that hold a whole sign-in header:
the agent names one and the app adds the header, without showing it to the model. Web search, web fetch, the Git tool and MCP
servers aren't covered.

## Getting started

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env
```

Connect Claude with **one** of these:

- `ant auth login`: browser sign-in to a Claude Console account (no key needed),
- enter an API key under **Settings › Providers**, or set `ANTHROPIC_API_KEY` in `.env` (create a key at
  <https://platform.claude.com>), or
- sign in to Claude Code on this machine (run `claude`, then `/login`). Without API credentials, Claude
  nodes run through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk) and that login,
  so they count against your Claude plan instead of an API bill.

`CLAUDE_SIGN_IN` chooses: `auto` (the default) uses the Claude API when it has credentials and the Claude
Code login otherwise; `api` or `claude-login` uses only that one. With the Claude Code login:

- Claude Code runs with none of this machine's Claude Code settings, CLAUDE.md files, MCP servers or
  tools. The only tools it gets are a node's own tools and the web tools the node switches on.
- It never sees `SECRET_*` values or API keys. An Agent node's tools still run in this app, with its
  network rules and secrets.
- Web fetch runs on this machine instead of on Anthropic's servers, so it follows `HTTP_BLOCK_PRIVATE`
  and `HTTP_ALLOWED_HOSTS` like HTTP nodes.
- The model list is the built-in one, and costs shown are Claude Code's estimates at API prices.
- When an Agent node reaches its turn limit, the run fails; with the API, Claude gives its answer on the
  last turn.

For Browser nodes, install Chromium once with `npx playwright-core install chromium`, or set `CHROMIUM_PATH`
to a Chromium you already have. The Docker image doesn't include a browser.

Then start the app:

```bash
npm run dev
```

Open <http://localhost:5173>.

| Script              | What it does                              |
| ------------------- | ----------------------------------------- |
| `npm run dev`       | Starts the app with live reload           |
| `npm run build`     | Builds a Node server into `build/`        |
| `npm start`         | Runs the build on <http://localhost:3000> |
| `npm run typecheck` | Type-checks the app with `svelte-check`   |

`npm start` reads `.env` and defaults to `HOST=127.0.0.1` and `PORT=3000`. The app works under whichever
address you open it at, such as `localhost` or `127.0.0.1`. Behind a reverse proxy, set `ORIGIN` to the
public address (for example `https://workflows.example.com`). A request, such as a run's input, can be up to 10 MB;
`BODY_SIZE_LIMIT` changes that.

## Secrets

Tokens, keys and passwords are kept apart from workflows, which only hold their names, so a workflow can be exported or
shared. Enter a value where it's used (a node's settings, a provider, a connected account, a message trigger), or under
**Settings › Secrets**, which lists them all. It works from the next run on, without a restart.

- A value can be replaced or deleted, but not shown again. In run logs and errors it's replaced by its name.
- They're kept in `secrets.json` next to the workflows folder (`data/secrets.json`; `SECRETS_FILE` picks another place).
  Only your user can read the file, but it isn't encrypted, so keep it out of backups that others can open. The desktop app
  does encrypt them, with the system's keychain (on Linux, when there's a keyring such as GNOME Keyring or KWallet).
- Secrets in the environment or `.env` work too, with `SECRET_` in front: `SECRET_GITHUB_TOKEN` is the secret
  `GITHUB_TOKEN`. Where both have a value, the environment's is used, and the settings say so.
- They can only be changed on the machine the app runs on, at a localhost address, or with `APP_PASSWORD` set.

## Desktop app

The same app runs as an Electron desktop app, with its server inside the app:

| Command                   | What it does                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run desktop`         | Builds the app and opens it in a desktop window                                                |
| `npm run desktop:package` | Builds a runnable app folder in `out/`                                                         |
| `npm run desktop:make`    | Builds installable packages in `out/make`: a zip, a .deb on Linux, and an installer on Windows |

- **Settings:** File → Open Settings File creates and opens a `.env` in the app's user-data folder.
  Most settings, keys and tokens are easier to change under **Settings** in the app; the file is for the rest, such as `CLAUDE_SIGN_IN`, and needs a restart. An `ant auth login`
  profile works too, and without either the app uses the Claude Code login on the computer.
- **Data:** workflows, run history and the File node's folder live in the user-data folder (File →
  Open Data Folder), not in the project. The folder is named `Tributary`; a folder from before the
  rename, named `AI Workflow Automation`, is still used when it exists.
- **Security:** the server listens only on `127.0.0.1` and asks for a password that is made up at each
  launch. It reuses the last launch's port when that's free, so unsaved drafts (which the window keeps
  per address) are still there after a restart. The window signs itself in, so other programs on the machine can't use the
  server. Links to other sites open in your default browser.
- Schedules run while the app is open.

## Docker

```bash
docker build -t ai-workflow-automation .
docker run --init -p 3000:3000 -v workflow-data:/app/data \
  -e APP_PASSWORD=choose-a-password -e ANTHROPIC_API_KEY=your-key \
  ai-workflow-automation
```

`--init` adds a small first process that cleans up after the programs the app starts, such as MCP servers; Node
doesn't do that itself. The image has a health check, so `docker ps` shows whether the app is answering.

The image leaves out Claude Code, so a container signs in with `ANTHROPIC_API_KEY` (or
`ANTHROPIC_AUTH_TOKEN`), never a Claude Code login. Workflows and run history live in the `/app/data` volume. Inside the container the server listens on all
interfaces, so the image turns on `HTTP_BLOCK_PRIVATE` by default; set `APP_PASSWORD` before exposing the
port anywhere others can reach. Without a password a container's settings can't be changed, since it can't tell your
browser from others.

## Keyboard shortcuts

| Keys                              | Action                                   |
| --------------------------------- | ---------------------------------------- |
| Ctrl+Enter                        | Run the workflow                         |
| Ctrl+S                            | Save                                     |
| Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) | Undo / redo                              |
| Ctrl+C / Ctrl+V                   | Copy / paste the selected nodes          |
| Ctrl+D                            | Duplicate the selected nodes             |
| Ctrl+A                            | Select all nodes                         |
| F2                                | Rename the selected node                 |
| Menu key or Shift+F10             | Open the selected nodes' menu            |
| Delete or Backspace               | Delete the selected nodes or connections |
| Escape                            | Deselect                                 |

On a Mac, use Cmd instead of Ctrl.

## How workflows run

Each node runs as soon as everything that feeds into it has finished, so independent branches run at the
same time. If a node fails, the nodes still running are stopped and the run ends. **If it fails** in the node's
settings (or its right-click menu) can change that:

- **Go on with the error as its output:** the next nodes run as usual and read the error message in place of the
  result, for one of several sources or checks that the rest can do without. With "Run once per item", the other
  items go on and only those that failed have their error. The run log's last line names the nodes that failed.
  Nodes that pick a branch don't have this choice: an approval that ran out of time must not count as approved.
- **Go down an error branch:** the error message goes down the node's `error` output, and the other outputs are
  skipped.

Text fields accept placeholders:

- `{{input}}`: the output of all connected upstream nodes, joined by blank lines.
- `{{inputs.<name>}}`: the output of one connected node, by its name (or id), such as
  `{{inputs.Read the feed}}`: for a node with several inputs. Case doesn't matter. Renaming that node
  shows an error until the placeholder matches again; the settings list the selected node's inputs.
- `{{node.<id>}}`: the output of a specific earlier node. A node's id is shown in its settings panel.

Claude, Agent, HTTP, Git, Template, Call workflow and Local repository nodes can **run once per item** of a JSON list, such as the output of
a Split node. Inside such a node, `{{item}}` is the current item, `{{item.title}}` one of its fields and `{{index}}`
its position. Up to three items run at a time, and the node outputs a JSON list of the results. Agent, Git and Local repository
nodes run one item at a time, and output the items with their results added as fields.

An **If** node sends its input to either the `true` or the `false` handle. It can test the text
(contains, equals, regex) or one field of a JSON input, for example `urgency` from a Claude node with JSON
output. Nodes on the branch that isn't
taken are skipped. Loops are not allowed.

Claude nodes use adaptive thinking, with the effort setting controlling how much the model thinks. For the
models that support it, a request Claude declines is retried on a fallback model on the server
(`fallbacks: "default"`).

### Models

Claude, Classify and Agent nodes each have a **Model**. Its first choice, **Workflow default**, follows
the **Default model** in the workflow's settings (shown when no node is selected), which in turn falls
back to the server's, `DEFAULT_CLAUDE_MODEL`. New nodes start on the workflow default, so changing it
changes every node that hasn't picked its own model.

The editor checks models against the list the account is offered (from the Models API, refreshed
hourly). A model that isn't offered, such as a retired one, a typo or one from an imported workflow, or one
being retired, gets a marker on its node and a problem in the list, with a suggested replacement from the
same line. Settings the model doesn't support, such as an effort level, more max tokens than it allows,
thinking or web tools, are errors. An OpenAI or Gemini model that doesn't take the effort runs with the
nearest one it takes, with a warning. Without API credentials the built-in list is used, and unknown models
aren't flagged.

A node's settings follow the model it runs with: only the effort levels it takes are offered, max tokens
stops at its limit, and thinking and web tools are hidden when it can't use them. The run's cost estimate
knows the list prices of current and recent models.

A **Fallback model** is tried when the node's model is overloaded, not found or no longer offered, after
the node's own retries. Other errors, such as a bad request or a missing key, don't switch models. The run
log says when the fallback was used, and the node's result, in History too, says which model answered.

A model can also come from a placeholder: choose **Other model id…** and enter, for example,
`{{input.model}}`, so a webhook or MCP caller picks the model in its JSON (`{"model": "claude-haiku-5-5",
…}`). Model fields also accept a field of an earlier node's JSON output, as `{{node.<id>.<field>}}`. The
model is checked against the account's list when the node runs (with only the built-in list known, it must
at least look like a model id); an empty field means the default.

### Providers

**Settings › Providers** lists where Claude, Classify and Agent nodes send their requests, and a
**Provider** setting on those nodes picks one (empty: the default provider chosen there, or
**Automatic**, which follows `CLAUDE_SIGN_IN`). The Claude API and the Claude Code login are always there;
add others with **Add a provider** and check them with **Test**:

| Kind                        | Settings                                                                                  | Notes                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Claude on Amazon Bedrock    | Region; a Bedrock API key, AWS keys, or neither (the usual AWS credentials)               | No web tools. Nodes keep Anthropic's model ids, sent as Bedrock's (`anthropic.…`)                                                    |
| Claude on Google Vertex AI  | Project id, region (`global`); a service account key, or Google's ADC                     | Web search, but not web fetch                                                                                                        |
| Claude on Microsoft Foundry | Resource name (or a deployment's address) and API key                                     | Models are deployment names; web search and fetch in their basic versions                                                            |
| OpenAI-compatible API       | Address (such as `http://localhost:11434/v1` for Ollama), optional API key, default model | OpenAI, Ollama, LM Studio, vLLM, OpenRouter. Text, JSON output and the Agent's tools; effort and thinking summaries on OpenAI itself |
| Google Gemini               | API key (Google AI Studio), default model                                                 | Text, JSON output, the Agent's tools, effort and thinking summaries                                                                  |

Keys are [secrets](#secrets): a provider only names the one that holds its key, and has a field for the value. Providers are kept in `data/providers.json` (`PROVIDERS_CONFIG`), never in a
workflow, and can only be changed on the machine the app runs on or with `APP_PASSWORD` set, since a provider
decides where prompts and its key are sent. A server you set up there on this machine or network, such as
Ollama, is allowed even with `HTTP_BLOCK_PRIVATE`.

A node's settings follow its provider: features it doesn't offer (web tools for other model
makers, effort and thinking summaries on other OpenAI-compatible servers, web fetch on Vertex AI) are hidden,
and errors if still switched on. On other model makers' providers, an empty model means the provider's
default model, and the effort is hidden, and not sent, for models that take none or that the app doesn't
know. On the clouds, a request Claude declines is sent
once more through the SDK, since server-side fallbacks are only on the Claude API: to Claude Opus 4.8, or
to the model chosen in the provider's **When Claude declines a request** (on Foundry, one of your
deployments), or not at all. Run history
records the provider with the model; the cost estimate uses Anthropic's list prices for the Claude API and
Foundry, and OpenAI's and Google's standard prices for their own APIs, including the higher rate for long
prompts. It shows tokens only for Bedrock, Vertex AI and OpenAI-compatible servers, which bill their own.

OpenAI itself (`https://api.openai.com/v1`) is called through its Responses API, with storing switched off;
other servers through Chat Completions. OpenAI may ask an organization to verify itself before it sends
thinking summaries.

`REAL_PROVIDERS=1 npm run test:real-providers` sends each provider in `providers.json` a request of a few
tokens (`REAL_PROVIDERS_ONLY=ollama,aws` picks some), and an embedding request to those that make them.

## Workflow generator

Describe a workflow and a model builds it: **Workflow › New from description…** (also in the sidebar's
Workflows tab and the empty canvas's right-click menu). Choose the provider and model in the dialog; they
default to the app's. The model gets your description, what each kind of node does and its settings, two
example workflows, and the names (never the values) of your secrets.

- When the description leaves out something it can't sensibly choose, the model asks; answer and
  continue.
- Its reply is checked like an import and against the checks before running; problems go back to the
  model to fix, up to twice, and anything left shows as the usual markers.
- The result lists what to check before running: settings the model left empty or guessed, nodes that
  send or write without an Approval step before them, and secrets that aren't set yet.
- It opens as a new, unsaved workflow. Nothing is saved or run until you do it. What to check stays
  in a **Check before running** bar on the canvas, and those nodes are marked; a note takes you to its
  node, and **Done** clears them.
- The dialog shows what the generator is doing and, as it arrives, the model's reply.
- **Short instructions** describe in full only the kinds of node the description seems to need (with a
  line for each of the others), for models with a small context. It's on by default for an
  OpenAI-compatible server other than OpenAI's, such as Ollama.

**Workflow › Change with a description…** sends the open workflow with your request; the dialog lists
the nodes and connections the change adds, removes and changes before **Apply**, which is one undo step.
**Explain this workflow** asks for a plain-language summary, which can become the workflow's
description.

Any model can do it, inside the app or outside it:

- **Copy instructions for an LLM** copies the format (every node kind, the rules and examples, without
  your secret names) to paste into any chat with your description; import its reply with **Import…**.
  The same text is at `GET /api/workflow-format`.
- With `MCP_TOKEN` set, the app's MCP server also offers `get_workflow_format` and `create_workflow`, so an
  MCP client (Claude Code, Claude Desktop, Cursor…) builds a workflow with its own model. It's checked and
  saved, never switched on for webhooks, schedules, messages or MCP; problems go back to the client to fix.

## Webhooks

A saved workflow can be started from another system. Open **Webhook** in the side panel and turn it on to
get a URL and a secret token:

```bash
curl -X POST http://localhost:5173/api/hooks/<workflow-id> \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"input": "Hello"}'
```

The `input` field becomes the run input; a body without one is passed in as JSON text. The reply comes
when the run finishes, with each output's result under its label. **New token** replaces the token, and
**Turn off** disables the URL.

## Messages

A saved workflow can run for every message a Telegram bot, a WhatsApp number, a Facebook Page (Messenger) or a Viber bot
gets, and answer it. Open **Messages** in the side panel, tick **Run for each message**, choose the service, fill in
what it asks for and save. The panel then says whether it's connected.

- **Who can start runs.** Only the chats you list. Write a message, and your chat shows up in the panel to allow. The
  other choice, anyone who writes, lets strangers run the workflow as often as they like.
- **The run.** The message's text (or a photo's caption) is the run input. `{{message.chat}}`, `{{message.id}}` and
  `{{message.from}}` hold the chat's id, the message's id and the sender's name, for a Telegram node for example.
- **The answer.** The run's result goes back to the chat, in up to five messages when it's long. When a run fails, the
  chat only hears that something went wrong; **History** has the reason.

New messages are passed over while 20 runs of the workflow are still going. `SCHEDULED_RUN_TIMEOUT_MINUTES` limits these
runs too.

### Telegram

Create a bot by messaging `@BotFather` on Telegram and enter its token under the bot token's name in the panel. It works
on a local machine too: the app asks Telegram for new messages, so it needs no public address.

Messages sent while the server is off are passed over. Workflows can share a bot, but only one running copy of the app
can listen to it, and not while the bot has a webhook set. In a group, a bot only sees commands and replies to it unless
you turn off its privacy mode at `@BotFather`.

### WhatsApp, Messenger and Viber

These send their messages to the app, so it needs a public address that starts with `https://`, with a certificate that
isn't self-signed. Set `WEBHOOK_ORIGIN` in `.env` to that address, such as a tunnel's, or leave it out when `ORIGIN` is
already right. Only `/api/hooks/` has to be reachable there. If the rest of the app is too, set `APP_PASSWORD`.

- **WhatsApp.** Enter the access token, the Meta app's secret (**App settings › Basic**) and the phone number id in the panel. Save, then copy the callback URL
  and verify token that the panel shows to the app's **WhatsApp › Configuration**, and subscribe to `messages` there.
- **Messenger.** Connect the Facebook account **with Messenger** (see [Connected accounts](#connected-accounts)), and choose it and the Page. Save,
  then copy the callback URL and verify token to the app's Messenger webhook settings, and subscribe to `messages`.
  The app asks for the Page's messages itself.
- **Viber.** Enter the bot's token in the panel. On saving, the app points the bot at its own address,
  so the bot's messages no longer go to another program that had them.

Each message is only taken with the service's signature, made with the Meta app's secret or the bot's token. The
services send a message again when the app couldn't be reached; each runs a workflow once, and one that is more than ten
minutes old is passed over. Meta lets a business answer freely for 24 hours after a person wrote. Turning a trigger off
doesn't change anything at the service: what it still sends is refused.

## MCP

[MCP](https://modelcontextprotocol.io) (Model Context Protocol) is the open standard for giving AI apps
tools. Tributary works with it both ways.

**Using MCP servers.** Add them under **Settings** (the gear at the top right, `/settings`, or File →
Settings in the desktop app), which lists its groups on the left and can be searched at the top. **Paste JSON** takes a server's settings as its README shows them, or a
whole `mcpServers` file from another app; **Test** connects and lists the tools, before or after saving.
The settings page keeps the servers in `data/mcp.json` (or the file `MCP_CONFIG` names), in the format
Claude Desktop and Claude Code use, so you can also edit that file:

```json
{
  "mcpServers": {
    "files": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/srv/shared"] },
    "issues": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer {{secret.ISSUES_TOKEN}}" } }
  }
}
```

A server with `command` runs on this machine and talks over stdio; one with `url` is remote (streamable
HTTP). Header and `env` values can use `{{secret.NAME}}`, which reads `SECRET_NAME` from `.env`. The file
is read again when it changes. The settings page doesn't show header values, or env values whose names
look like keys (such as `API_TOKEN`), unless they only use `{{secret.NAME}}`; leaving the dots in place
keeps the saved value. Then:

- the **MCP tool** node picks a server and an action:
  - **Call a tool** with JSON arguments. Text values can hold placeholders; a value that is only a
    placeholder, such as `"{{input}}"`, becomes a number, true/false, a list or an object when the tool
    expects one. **Fill in from the tool** starts the arguments from the tool's parameters.
  - **Read a resource** by URI, picked from the server's list or typed, with placeholders (resource
    templates such as `file:///{path}` are filled in by hand).
  - **Get a prompt**: its messages as text, ready for a Claude node, with text arguments.
- an **Agent** node can use every tool of the servers ticked in its settings, named `<server>__<tool>`,
  and `<server>__read_resource` for servers with resources. This works with the Claude API and with the
  Claude Code login. Tick **Ask a person before each call** under a server to pause the run at each of
  its tool calls, with the arguments, until someone approves or rejects it under **Approvals** (a
  rejection is passed to Claude; no answer within an hour stops the run).

Each call, from either node, shows in the run log and in the node's last run with its arguments and
result (opened from the log line), and stays in **History**.

**Servers that need a sign-in.** Remote servers that use OAuth have a **Sign in** button in the settings.
Their sign-in page opens in a new tab (in the desktop app, your default browser) and comes back to
`/api/mcp-oauth/callback`. The tokens are kept in `mcp-oauth.json` next to the servers file, only readable
by you and never sent to the browser, and are refreshed as needed. When a sign-in runs out, runs fail with
a message to sign in again.

Most servers let Tributary register itself the first time you sign in. For one that needs an app you
register with it yourself, fill in **OAuth app** in the server's form: its
client ID, its client secret if it has one, and the scopes to ask for if the server needs them. Register
the redirect URL the form shows (`<this app's address>/api/mcp-oauth/callback`) with the app. In
`mcp.json` that's an `oauth` entry, with the same `clientId` key as Claude Code's `.mcp.json`:

```json
"tracker": {
  "type": "http",
  "url": "https://tracker.example.com/mcp",
  "oauth": { "clientId": "my-app-id", "clientSecret": "{{secret.TRACKER_CLIENT_SECRET}}", "scope": "read write" }
}
```

The secret is hidden on the settings page like header values, unless it uses `{{secret.NAME}}`, and it is
never written to `mcp-oauth.json`. Changing the client ID asks for a new sign-in.

**Running workflows from MCP clients.** Make a token under **Settings › Access for clients**, or set `MCP_TOKEN` in `.env` and restart: `/mcp` becomes an MCP
server. Open **MCP** in a saved workflow's side panel, tick **Offer to MCP clients** and save; the
workflow becomes a tool named after it (`Summarize text` → `summarize_text`), whose `input` is the run
input and whose result is the run's output. Add the server to Claude Code with:

```bash
claude mcp add --transport http tributary http://localhost:3000/mcp --header "Authorization: Bearer $MCP_TOKEN"
```

Runs started this way show as `mcp` in **History**. Each offered workflow is also a resource,
`tributary://workflows/<tool>`, that says what it does and how its last run went, and a prompt that
asks the model to run it (Claude Code lists it as `/mcp__tributary__<tool>`). The desktop app makes up
a new password at each launch, but `/mcp` only needs the token, so it works
there too.

**Over stdio**, an MCP client starts Tributary itself, with no port or token to set up. For Claude
Desktop's `claude_desktop_config.json`, with the desktop app installed:

```json
{ "mcpServers": { "tributary": { "command": "tributary", "args": ["--mcp-stdio"] } } }
```

(use the full path to the app's executable if it isn't on your `PATH`), or from this project, after
`npm run build`:

```json
{ "mcpServers": { "tributary": { "command": "node", "args": ["/path/to/project/scripts/mcp-stdio.js"] } } }
```

or from the Docker image, with the volume that holds your workflows:

```json
{
  "mcpServers": {
    "tributary": {
      "command": "docker",
      "args": [
        "run",
        "-i",
        "--rm",
        "--init",
        "--no-healthcheck",
        "-v",
        "workflow-data:/app/data",
        "-e",
        "ANTHROPIC_API_KEY",
        "ai-workflow-automation",
        "node",
        "scripts/mcp-stdio.js"
      ],
      "env": { "ANTHROPIC_API_KEY": "your-key" }
    }
  }
}
```

The desktop app's way uses its workflows and settings file and runs next to an open window; the
project's way uses the project's `.env` and `data` folder. In every case, schedules keep running only in
the app you opened (`NO_SCHEDULES`).

## Connected accounts

The social media nodes, the Messenger node, and the Teams node when it sends as a person, act as an account
connected under **Settings › Connected accounts**. Each service needs an app you register with it (Meta
for Facebook, Instagram and Messenger; X; Reddit; LinkedIn; TikTok; Microsoft Entra ID for Teams):

1. Register an app with the network, and add `<this app's address>/api/accounts/callback` (shown in the
   settings) as its redirect address.
2. Enter the app's ID and secret beside the network, or set them in `.env` as `SECRET_<NETWORK>_CLIENT_ID` and
   `SECRET_<NETWORK>_CLIENT_SECRET` (`META`, `X`, `REDDIT`, `LINKEDIN`, `TIKTOK`, `MICROSOFT`), and
   restart. For Microsoft, also set `MICROSOFT_TENANT` to your directory's id or domain; otherwise any
   work or school account can sign in.
3. Click **Connect**, sign in on the network's page, and allow the app. For LinkedIn company pages, use
   **Connect with company pages**, which also asks for `w_organization_social` (LinkedIn must have
   approved the app for it). For Messenger, use **Connect with Messenger** on the Meta row, which also
   asks for `pages_messaging` (again only once Meta has approved the app).

Tokens are kept in `data/accounts.json` (readable only by its owner, and encrypted in the desktop app like [secrets](#secrets)) and never sent to the browser.
They're renewed by themselves where the network allows it (X, Reddit, TikTok, Microsoft); Meta's last about 60 days
(Page tokens don't expire) and LinkedIn's 60 days, after which the settings ask you to reconnect. A run
that needs a new sign-in fails saying so.

## Schedules

Open **Schedule** in the side panel to run a saved workflow on a cron pattern, such as `0 9 * * 1-5`
(9:00 on weekdays), with a fixed input. The panel shows the next run times as you type. Schedules use
the server's time zone and only run while the server is running. Results go to the workflow's
**History**. A run still going at the next time is left to finish, and that time is skipped (the log says so).
Changing or turning off a schedule, or deleting the workflow, stops its run under way. Set
`SCHEDULED_RUN_TIMEOUT_MINUTES` to stop scheduled runs that take longer (none by default, since a run can
wait days at an Approval step).

When the server stops, scheduled runs under way are stopped and recorded; other runs get `SHUTDOWN_TIMEOUT`
seconds (5 by default) to finish first.

## Presets

| Preset                   | What it does                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| Summarize text           | Text → summary with key points and action items                                                           |
| Blog post pipeline       | Topic → outline → draft → social posts                                                                    |
| Product descriptions     | One product per line → a description for each, written in parallel                                        |
| Support ticket triage    | Classifies a ticket, then drafts a reply or an escalation note                                            |
| Web page digest          | Fetches a URL and extracts the main points                                                                |
| Code review              | Reviews a snippet for bugs, then suggests fixed code                                                      |
| Pull request review      | Checks a pull request for bugs, security and compatibility, then posts a comment once approved            |
| Issue triage             | Rates open issues, suggests labels and likely duplicates, then posts a digest to Slack                    |
| Ticket to pull requests  | Reads an issue or task, plans, makes and tests the changes on this machine, and opens draft pull requests |
| Fix failing CI           | Reads a failed CI run, fixes and tests the cause on this machine, and opens a draft pull request          |
| Dependency updates       | Opens tested draft pull requests for outdated or unsafe dependencies, the risky ones apart                |
| Docs check               | Finds documentation that no longer matches the code, and opens a draft pull request that corrects it      |
| Add missing tests        | Opens draft pull requests with tests for important code that has none                                     |
| Code security review     | Reviews a repository for security problems, rechecks each finding, and writes a report                    |
| Penetration test         | Tests a web app you're authorized to test, in four areas and within a checked scope, and writes a report  |
| Security advisory watch  | Posts GitHub's newest security advisories that affect what you use to Slack                               |
| Release notes            | Turns merged pull requests into a changelog, and saves it as a release once approved                      |
| Meeting notes to tickets | Finds action items in meeting notes, and opens an issue for each once approved                            |
| Weekly data report       | Runs a SQL query, explains what changed, and emails the report                                            |
| Translate and localize   | Translates text, then checks the translation in a second pass                                             |

The presets that work with a Git server take addresses from GitHub, GitLab and Phabricator alike, with the server's own token
(`SECRET_GITHUB_TOKEN`, `SECRET_GITLAB_TOKEN` or `SECRET_PHABRICATOR_TOKEN`). For your own servers, add them under **Settings › Git servers** (see **Git
node** under [Nodes](#nodes)). "Pull request" also means a merge request on GitLab and a revision on Phabricator. What differs:

- **On Phabricator**, changes are sent for review as a diff. Nothing is pushed, and the branch stays on this machine. Revisions
  aren't drafts: reviewers see them right away.
- **Fix failing CI** reads GitHub Actions and GitLab pipelines. Phabricator keeps no CI logs.
- **Release notes** saves a draft on GitHub. On GitLab the release is published once you approve it, and its tag must exist
  already. Phabricator has no releases, so there the notes stay in the run.
- **Issue triage** on Phabricator takes the server's address, and looks at its newest open tasks, which aren't kept by
  repository.
- **Security advisory watch** reads GitHub's public advisory database, wherever your code is. It needs no token.

**Pull request review** takes a pull request's address. Public repositories can be read without a token; posting the
comment needs the token. It sees the diff, not the rest of the repository.

**Issue triage** takes a repository's address (or `owner/name`) and posts through `SECRET_SLACK_WEBHOOK_URL`. It looks at the 30 newest
open entries, which on GitHub include pull requests (left out of the digest), and rates issues by title and labels, not
their text. It only suggests labels. To get it every week, put the repository in the trigger's sample input, save, and add
a [schedule](#schedules).

**Ticket to pull requests** takes the address of an issue or task. The code may be on another server than the ticket. Before the first run, add the repositories it may work on under
**Settings → Repositories**, with their test commands, and set the token. It uses your own copy of a repository when
the settings have its folder, and otherwise clones it. To choose the repositories yourself, add their names or folders
below the address, one per line.

- It stops with questions when the ticket doesn't say what should change.
- The plan is one change unless there's a reason to split it: code in several repositories, backwards compatibility,
  database steps, deploy order, refactoring, generated files, risk, owners or size. Changes that build on each other get
  stacked branches, and steps that must wait for a release are listed for later.
- When the Agent has a reason not to make one of the changes, the others go on, and the approval says what was left out and why.
- You approve the plan before anything is changed, and the diffs, with reviews and test results, before anything is pushed.
  Failed and missing tests come first, and failures that were there before are marked.
- It opens draft pull requests and comments on the ticket with the order to merge them. It never merges.
- The tests run code that the Agent wrote before you've seen it. Only use tickets from people you trust (see
  [Security notes](#security-notes)).

**Penetration test** takes the scope as JSON: exact targets, excluded paths, dates, who authorized the test and where that's
written down. Only test what you have written permission for.

- A missing authorization, a date outside the test window or a target with `*` stops it before anything is sent. You then
  confirm the authorization, and later approve the test plan before anything active is sent. Both answers stay in the history.
- The app holds the agents to the targets, excluded paths, 5 requests per second each, and a total each (see **An
  Agent's limits** under [Nodes](#nodes)). That they do no denial of service, guess no passwords and stop at the smallest
  proof is only in their instructions, so it isn't guaranteed: prefer a staging system, and watch the run.
- For tests between two accounts, set `SECRET_PENTEST_USER_A` and `SECRET_PENTEST_USER_B` to each account's whole sign-in
  header, such as `Authorization: Bearer …`. Use test accounts only.
- To try it, start the practice target: `docker compose -f compose.test.yaml --profile pentest up -d --wait juice-shop`. The
  sample input points at it.
- It's a first look, not a replacement for a tester: finding nothing doesn't mean there's nothing.

**Fix failing CI** takes the address of a failed run, pipeline or job, and **Dependency updates**, **Docs check** and **Add missing
tests** take a repository's name, folder or `owner/name`. They need the same settings as Ticket to pull requests, and work the
same way from there: you approve the diffs before anything is pushed, and the same warning about tests applies.

- Fix failing CI only explains the failure when the code isn't the cause. It refuses runs of a fork's branch, because its
  logs and code can come from anyone. Reading logs needs the token.
- Dependency updates needs the repository's **update commands** in its settings. Its pull requests may conflict in the lock
  file: after you merge one, the others may need an update.
- Add missing tests and Docs check are told not to change other files, but nothing stops them, so look at the diff.

**Code security review** takes a repository the same way, and changes nothing. It sends the names and versions of the
dependencies to [osv.dev](https://osv.dev), as Dependency updates also does, along with the package registries.

**Security advisory watch** takes the packages and software you use, in any form, and posts through
`SECRET_SLACK_WEBHOOK_URL`. Put your list in the trigger's sample input and [schedule](#schedules) it daily. It looks at the 90
newest advisories of the last two days, so one may be posted twice. It doesn't replace a scanner that reads your lock files.

**Release notes** takes three lines: the repository, the day of the last release and the new version. It reads up to 100 pull
requests merged after that day, and needs the token.

**Meeting notes to tickets** takes the repository on the first line and the notes below it, and needs the token.

**Weekly data report** takes the addresses to send to. Its query is an example for an `orders` table: put your own in the
**Your numbers** node. It uses the Database and Email nodes' secrets. The rows go to the model, so leave personal data out.

Open a preset from the sidebar's **Workflows** tab. It loads a copy; save it to keep your changes. Presets are defined in
[src/lib/server/presets/](src/lib/server/presets/).

## Project structure

The app is a single [SvelteKit](https://svelte.dev/docs/kit) project. The page and the API are served by
the same Node server.

```
src/
  routes/                     Pages and API endpoints (+page.svelte, api/**/+server.ts)
  lib/
    common/                   Used by the browser and the server
      types/                  Node, workflow and run types (import them from "#lib/common/types")
      messaging/              Recipients, message triggers and test messages
      models/                 Which model and effort a node gets, and what runs cost
      repositories/           Checks of repository settings and their commands
      runs/                   Schedules, what a run records, and why an output was cut
      providers/              The AI providers, their abilities and checks
      validation/             Checks a workflow before it runs (limits, setting and model checks)
      nodes/                  Everything about nodes and their connections: run order (graph.ts), branches,
                              Tidy up layout, comparing workflows, connection checks
        specs/                Each node kind's placeholders, choices, abilities and checks
      constants/              Limits, formats, models, prices, and each node kind's defaults, title,
                              color and icon (node-catalog.ts), one file per topic
    client/                   Browser only
      api/                    Calls to the API (endpoints.ts), streamed replies and the replies' types
      nodes/                  Everything about nodes on the canvas: making them, canvas actions, copy and
                              paste, placeholders that follow renames, the path a run took
      editor/                 The open workflow (open-workflow), opening and saving (documents),
                              import and export (workflow-files), drafts, keyboard shortcuts, and the
                              right-click menus (menu/, with each node kind's own items in menu/nodes/)
      state/                  Reactive stores: run state, problems, model list, undo history
    components/
      editor/                 Editor, TopBar, Sidebar, SidePanel, menus and dialogs
      nodes/                  A node and a connection on the canvas
      inspector/              Node settings: one component per kind in settings/, shared ones
                              in fields/
      run/                    Run panel and history; what starts a workflow (schedule, messages, MCP) in
                              triggers/
      settings/               The settings page (MCP servers, providers, repositories, accounts)
      controls/               Shared controls: labelled fields, Choice, Section, Dialog
      ui/                     shadcn-svelte components (generated; not linted or reformatted)
    server/                   Server only
      engine/                 Runs workflows: schedules, approvals, retries, per-item runs, templates
      node-runners/           Calls the code of each node kind with its settings filled in
      nodes/                  The work each node kind does, by topic: ai/, logic/, data/, files/, database/,
                              web/, git/, cloud/, messaging/, social/
      repositories/           Repositories on this machine: their settings, worktrees, git and test commands
      claude/                 Anthropic SDK client, mock mode, model list, error messages
      mcp/                    MCP servers file (and the settings page's changes to it), MCP client
                              connections, and /mcp's request handling
      http/                   Reads request bodies and other services' replies; error answers
      security/               Sign-in, network rules, secrets
      storage/                Saved workflows (JSON files) and run history (SQLite)
      presets/                One file per preset workflow
      messages/               Runs workflows for the messages that bots, numbers and Pages get
      shutdown.ts             Closes connections and the database when the server stops
      workflow-schema.ts      Checks request bodies
    testing/                  Set-up and builders for the unit tests
  styles/                     Theme, layout, canvas and panel stylesheets (imported by app.css)
  env.ts                      Declares the environment variables the server reads
  hooks.server.ts             Sign-in and cross-site checks; starts the scheduler
tests/                        Browser, desktop, Docker and screenshot tests (Playwright)
tools/                        The project's own ESLint rules and Prettier plugin
scripts/start.js              Production start with local-only defaults
scripts/read-sqlite.js        Runs a Database node's SQLite query in a process of its own, so a slow one can be stopped
electron/main.js              The desktop app: starts the server inside Electron and opens the window
forge.config.js               Desktop packaging (Electron Forge)
data/workflows/, data/runs/   Saved workflows, and the run history database (git-ignored)
```

Modules in `src/lib` are imported as `#lib/...`, the subpath imports declared in `package.json`.

The interface uses [shadcn-svelte](https://www.shadcn-svelte.com) components with Tailwind CSS 4. Add more
with `npx shadcn-svelte@latest add <component>`; `components.json` already points them at `#lib`. The
theme colors are the CSS variables in `src/styles/theme.css`.

## Security notes

`npm start` only listens on `127.0.0.1` by default, and so does `npm run dev`. Set `APP_PASSWORD` to
require a password for the editor and the API; webhooks keep using their own tokens. Sessions last 30
days, and changing the password signs everyone out. After ten wrong passwords, an address has to wait 15 minutes; behind a
reverse proxy, set `ADDRESS_HEADER` (such as `x-forwarded-for`) so visitors are told apart.

Without a password, the app only answers at `localhost`, an IP address, a name without a dot, or a `.local` name, since
another website could point its own hostname at this machine (DNS rebinding). To open it at another name, set
`APP_PASSWORD`, or `ORIGIN` to that address.

HTTP request nodes can reach anything the machine running the server can reach, except cloud metadata
addresses (such as `169.254.169.254`), which are always refused. Before others can reach the app:

- block this machine's network under **Settings › Web access**, or set `HTTP_BLOCK_PRIVATE=1`, to refuse loopback and private-network addresses (hostnames are resolved and
  checked, and so is every redirect);
- optionally list allowed hosts there, or in `HTTP_ALLOWED_HOSTS` (comma-separated), to allow only those hosts and their subdomains.

Secret values (`SECRET_*`, six characters or longer) are replaced with `[secret NAME]` in everything a
run reports: the live view, history, the server log, approvals, and webhook and MCP replies. That
includes a server's reply or error that quotes what it was sent; a URL secret's password is also hidden
on its own. Nodes still pass each other the real text, and Claude's text streams to the open editor as
it's written, so a secret split across two pieces of that stream isn't caught until the node finishes.
Only a `{{secret.NAME}}` written in a node's settings is filled in: one that arrives in the input, such
as from a webhook, or in another node's output stays as text.

The app sends a Content Security Policy that only allows its own scripts and connections, and stops other
sites from framing it. When a redirect leaves the original site, only harmless headers (such as `Accept`) go along, never a token.
Everything a Browser node's page loads follows the same rules as HTTP nodes, redirects and WebSockets included.
Hostnames are checked by the address they resolve to, and the request goes to that same address, so a name can't
pass the check and then point somewhere else (DNS rebinding). The mail and Postgres servers that
Email and Database nodes connect to are checked the same way. Keep API keys in `.env`, which is git-ignored, as are
`data/mcp.json`, `data/mcp-oauth.json` and `data/repositories.json`.

MCP servers in `mcp.json` with a `command` run as programs on the server's machine, with the server's
permissions, so only add ones you trust. Without `APP_PASSWORD`, the settings only change for a browser on the same
machine that opens the app at `localhost` or `127.0.0.1`, so neither others on the network nor a page that points its own
hostname at this machine (DNS rebinding) can add one; testing settings before saving them runs their command, so it
follows the same rule. Commands can only come from that file, never from a workflow, so importing a
workflow can't start a program. Remote MCP servers, and their OAuth sign-ins, follow the same network
rules as HTTP nodes. The sign-in callback works without the app's password (the desktop app opens sign-in
pages in the default browser), but only finishes a sign-in started from the settings, within ten
minutes. MCP tools can change things, so an Agent with MCP servers ticked can do whatever those servers
allow; tick **Ask a person before each call** for servers whose tools shouldn't run unchecked. What a
server's tools return is passed to Claude as data. `/mcp` is off until it has a token, only offers
workflows that are switched on, and refuses cross-site requests from browsers. Over stdio, the app's
server listens on a random loopback port, with a token and a password made up for that run.

Setup and test commands of repositories also run as programs with the server's permissions, on code that an Agent may
have just written: reading the diff afterwards doesn't undo what the tests already did. Use repositories you trust, and
tasks (such as tickets) from people you trust; otherwise switch off the Agent's **Run the repository's tests** and leave testing
to the repository's CI. Commands only come from `repositories.json`, never from a workflow, and the settings page follows
the same rule as for MCP servers. They run without a shell, and don't get the app's secrets or API keys, but can read what you can
read on this machine. Git runs without the repository's hooks, commits aren't signed, and a token is only sent to the
repository's own server.

Unsaved drafts are kept in the browser's `localStorage`, in plain text, with the same content a saved
workflow has (but not its webhook token). Values passed as `{{secret.NAME}}` stay placeholders there, but a
token typed straight into a field, such as an HTTP node's `Authorization` header, would be stored in the
browser too. Use `{{secret.NAME}}` for those, or turn drafts off on a shared computer.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the checks to run, and the SvelteKit 3 conventions this
project follows.

## License

Tributary is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): free to use,
change and share for any noncommercial purpose, such as personal projects, study, research, hobbies, and
use by charities, schools, public research and government organizations. Commercial use, including use
inside a company and selling it or access to it, isn't allowed under this license; for a commercial
license, open an issue on [GitHub](https://github.com/Chrishaneus/Tributary).

The Docker image and the desktop app include the [Claude Agent
SDK](https://github.com/anthropics/claude-agent-sdk-typescript), whose use is governed by Anthropic's
[Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms), not this license. The
other dependencies keep their own licenses, almost all MIT, Apache-2.0, ISC or BSD.
