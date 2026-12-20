import type { PendingApproval, RunEvent, RunRecord, RunSummary, Workflow } from "#lib/common/types.ts";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

/** An MCP server from the MCP servers file. */
export interface McpServerInfo {
  name: string;
  type: "stdio" | "http";
}

/** A tool an MCP server offers. */
export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: {
    type: "object";
    properties?: Record<string, { type?: string; description?: string }>;
    required?: string[];
  };
}

export const api = {
  listMcpServers: () =>
    fetch("/api/mcp").then((r) =>
      json<{ file: string; servers: McpServerInfo[]; serving: boolean; error?: string }>(r),
    ),
  listMcpTools: (server: string) =>
    fetch(`/api/mcp/${encodeURIComponent(server)}/tools`).then((r) => json<McpToolInfo[]>(r)),
  listWorkflows: () => fetch("/api/workflows").then((r) => json<Workflow[]>(r)),
  saveWorkflow: (wf: Workflow) =>
    fetch(`/api/workflows/${encodeURIComponent(wf.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(wf),
    }).then((r) => json<Workflow>(r)),
  setWebhook: (id: string, enabled: boolean) =>
    fetch(`/api/workflows/${encodeURIComponent(id)}/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }).then((r) => json<{ webhook: { token: string } | null; updatedAt?: string }>(r)),
  listRuns: (id: string) => fetch(`/api/workflows/${encodeURIComponent(id)}/runs`).then((r) => json<RunSummary[]>(r)),
  getRun: (id: string, runId: string) =>
    fetch(`/api/workflows/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`).then((r) => json<RunRecord>(r)),
  importWorkflow: (raw: unknown) =>
    fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(raw),
    }).then((r) => json<Workflow>(r)),
  listApprovals: () => fetch("/api/approvals").then((r) => json<PendingApproval[]>(r)),
  decideApproval: (id: string, approved: boolean, note = "") =>
    fetch(`/api/approvals/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved, note }),
    }).then((r) => json<{ ok: true }>(r)),
  deleteWorkflow: async (id: string) => {
    const res = await fetch(`/api/workflows/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  },
};

/** Starts a run and calls `onEvent` for each streamed event until the run ends. */
export async function runWorkflow(
  workflow: Workflow,
  input: string,
  onEvent: (event: RunEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workflow, input }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`Run failed to start: ${res.status} ${res.statusText}`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as RunEvent);
    }
  }
}
