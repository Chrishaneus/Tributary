import type { Preset, RunEvent, Workflow } from "../shared/types";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => fetch("/api/health").then((r) => json<{ ok: boolean; defaultModel: string }>(r)),
  presets: () => fetch("/api/presets").then((r) => json<Preset[]>(r)),
  listWorkflows: () => fetch("/api/workflows").then((r) => json<Workflow[]>(r)),
  saveWorkflow: (wf: Workflow) =>
    fetch(`/api/workflows/${encodeURIComponent(wf.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(wf),
    }).then((r) => json<Workflow>(r)),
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
