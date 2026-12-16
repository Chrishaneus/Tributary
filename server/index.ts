import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { DEFAULT_MODEL } from "../shared/defaults";
import type { RunEvent, Workflow } from "../shared/types";
import { runWorkflow } from "./engine";
import { PRESETS } from "./presets";
import { deleteWorkflow, getWorkflow, InvalidIdError, listWorkflows, saveWorkflow } from "./storage";

if (existsSync(".env")) process.loadEnvFile(".env");

const app = express();
app.use(express.json({ limit: "5mb" }));

const PORT = Number(process.env.PORT ?? 3001);
// Local-only by default: HTTP nodes can reach anything this machine can.
const HOST = process.env.HOST ?? "127.0.0.1";

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, defaultModel: process.env.DEFAULT_CLAUDE_MODEL ?? DEFAULT_MODEL });
});

app.get("/api/presets", (_req, res) => {
  res.json(PRESETS);
});

app.get("/api/workflows", async (_req, res, next) => {
  try {
    res.json(await listWorkflows());
  } catch (err) {
    next(err);
  }
});

app.get("/api/workflows/:id", async (req, res, next) => {
  try {
    const workflow = await getWorkflow(req.params.id);
    if (!workflow) return void res.status(404).json({ error: "Workflow not found" });
    res.json(workflow);
  } catch (err) {
    next(err);
  }
});

app.put("/api/workflows/:id", async (req, res, next) => {
  try {
    const body = req.body as Workflow;
    if (!body?.name || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) {
      return void res.status(400).json({ error: "A workflow needs a name, nodes and edges." });
    }
    res.json(await saveWorkflow({ ...body, id: req.params.id }));
  } catch (err) {
    next(err);
  }
});

app.delete("/api/workflows/:id", async (req, res, next) => {
  try {
    await deleteWorkflow(req.params.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

/** Runs a workflow and streams RunEvents back as newline-delimited JSON. */
app.post("/api/run", async (req, res) => {
  const { workflow, input } = req.body as { workflow: Workflow; input?: string };
  if (!workflow || !Array.isArray(workflow.nodes)) {
    return void res.status(400).json({ error: "Missing workflow" });
  }

  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });

  const emit = (event: RunEvent) => {
    if (!res.writableEnded) res.write(JSON.stringify(event) + "\n");
  };

  emit({ type: "run-start", runId: crypto.randomUUID() });
  try {
    await runWorkflow(workflow, input, emit, controller.signal);
  } catch (err) {
    emit({ type: "run-end", ok: false, outputs: {}, error: (err as Error).message });
  }
  res.end();
});

// In production, serve the built web app.
const dist = path.resolve("dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof InvalidIdError) return void res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: err.message });
});

app.listen(PORT, HOST, () => {
  console.log(`API listening on http://${HOST}:${PORT}`);
});
