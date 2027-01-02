import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

const order = vi.hoisted(() => [] as string[]);

vi.mock("$app/env/private", () => ({ APP_PASSWORD: "", NO_SCHEDULES: false }));
vi.mock("$app/env", () => ({ building: false }));
vi.mock("#lib/server/engine/scheduler.ts", () => ({ startScheduler: vi.fn(async () => order.push("scheduler")) }));
vi.mock("#lib/server/messages/message-triggers.ts", () => ({
  startMessageTriggers: vi.fn(async () => order.push("messages")),
}));
vi.mock("#lib/server/shutdown.ts", () => ({ closeOnShutdown: vi.fn(() => order.push("shutdown")) }));
vi.mock("#lib/server/security/secrets.ts", async (original) => ({
  ...(await original<object>()),
  ensureEnvLoaded: vi.fn(() => order.push("env")),
}));

const { init } = await import("../hooks.server");

describe("server start", () => {
  it("loads .env before the scheduler and the message triggers read the workflows folder", async () => {
    await init();
    expect(order).toEqual(["env", "shutdown", "scheduler", "messages"]);
  });
});
