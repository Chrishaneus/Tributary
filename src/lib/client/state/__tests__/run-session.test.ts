import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
import { RunSession } from "#lib/client/state/run-session.svelte.ts";
import { runState } from "#lib/client/state/run-state.svelte.ts";
import type { RunEvent } from "#lib/common/types";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

interface Call {
  onEvent: (event: RunEvent) => void;
  signal: AbortSignal;
  end: () => void;
}

const calls = vi.hoisted(() => [] as unknown[]) as Call[];

vi.mock("#lib/client/api/endpoints.ts", () => ({
  runWorkflow: (options: Omit<Call, "end">) =>
    new Promise<void>((end) =>
      calls.push({
        ...options,
        end,
      }),
    ),
}));

beforeEach(() => void calls.splice(0));
afterEach(() => vi.useRealTimers());

const start = (nodeId: string): RunEvent => ({ type: "node-start", nodeId, input: "" });

const texts = (session: RunSession) => session.log.map(({ text }) => text);

it("keeps a run off the canvas of another workflow, and shows it when its own opens again", async () => {
  const session = new RunSession((id) => id);
  const mine = starterWorkflow();

  vi.useFakeTimers({ now: new Date("2027-01-03T10:00:00") });
  const run = session.start(mine, "");

  calls[0].onEvent(start("a"));
  const before = session.log;

  session.open("other");
  calls[0].onEvent(start("b"));
  expect(session.running).toBe(false);
  expect(session.log).toEqual([]);
  expect(runState).toEqual({});

  vi.setSystemTime(new Date("2027-01-03T11:00:00"));
  session.open(mine.id);
  expect(session.running).toBe(true);
  expect(texts(session)).toEqual(["Run started", "a started", "b started"]);
  expect(session.log.slice(0, 2)).toEqual(before);
  expect(runState.b.status).toBe("running");

  calls[0].end();
  await run;
  expect(session.running).toBe(false);
});

it("runs two workflows at once, and stops only the one that's open", async () => {
  const session = new RunSession((id) => id);
  const first = session.start(starterWorkflow(), "");
  const second = starterWorkflow();

  session.open(second.id);
  void session.start(second, "");

  calls[0].onEvent(start("a"));
  calls[0].end();
  await first;
  expect(session.running).toBe(true);
  expect(texts(session)).toEqual(["Run started"]);

  session.stop();
  expect(calls.map(({ signal }) => signal.aborted)).toEqual([false, true]);
});
