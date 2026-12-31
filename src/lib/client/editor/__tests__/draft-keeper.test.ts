import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "#lib/client/editor/__tests__/memory-storage.ts";
import { DraftKeeper } from "#lib/client/editor/draft-keeper.svelte.ts";
import { DraftStore } from "#lib/client/editor/drafts.ts";
import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import { starterWorkflow } from "#lib/client/workflow-factory.ts";
import type { Workflow } from "#lib/common/types.ts";

const EARLIER = "2026-01-01T00:00:00.000Z";
const LATER = "2026-01-02T00:00:00.000Z";

const makeWorkflow = (
  name: string,
  updatedAt = EARLIER,
): Workflow => ({ ...starterWorkflow(), name, updatedAt });

/** A keeper for an open workflow, where a test says whether it's dirty and what is saved. */
function setup({
  saved = [],
  opened = makeWorkflow("Open"),
}: {
  saved?: Workflow[];
  opened?: Workflow;
} = {}) {
  const store = new DraftStore(memoryStorage());
  const workflow = new OpenWorkflow(opened);
  const state = { dirty: false, saved };
  const keeper = new DraftKeeper({
    store,
    workflow,
    dirty: () => state.dirty,
    saved: () => state.saved,
  });

  return { store, workflow, state, keeper, opened };
}

describe("DraftKeeper", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps a draft while there are unsaved changes, and deletes it when there are none", () => {
    const { store, state, keeper, opened } = setup();

    state.dirty = true;
    keeper.writeSoon();
    vi.advanceTimersByTime(999);
    expect(store.get(opened.id)).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(store.get(opened.id)?.workflow.name).toBe("Open");

    state.dirty = false;
    keeper.write();
    expect(store.get(opened.id)).toBeUndefined();
  });

  it("writes right away when the page is hidden or closed, until it's stopped", () => {
    const { store, state, keeper, opened } = setup();
    const stop = keeper.start();

    state.dirty = true;
    window.dispatchEvent(new Event("pagehide"));
    expect(store.get(opened.id)).toBeDefined();

    store.remove(opened.id);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(store.get(opened.id)).toBeUndefined();
    Object.assign(document, { visibilityState: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(store.get(opened.id)).toBeDefined();

    stop();
    store.remove(opened.id);
    window.dispatchEvent(new Event("pagehide"));
    expect(store.get(opened.id)).toBeUndefined();
  });

  it("offers the newest draft of another workflow, then the next one when it's discarded", () => {
    const { store, keeper } = setup();

    vi.setSystemTime(1000);
    const older = makeWorkflow("Older");

    store.save(older);
    vi.setSystemTime(2000);
    const newer = makeWorkflow("Newer");

    store.save(newer);

    keeper.start();
    expect(keeper.offered?.workflow.name).toBe("Newer");
    expect(keeper.others.map((draft) => draft.workflow.name)).toEqual(["Newer", "Older"]);

    keeper.discard(newer.id);
    expect(keeper.offered?.workflow.name).toBe("Older");
    keeper.discard(older.id);
    expect(keeper.offered).toBeNull();
  });

  it("offers the draft of a workflow that opens, and doesn't overwrite it meanwhile", () => {
    const { store, state, keeper, opened } = setup();

    store.save(
      {
        ...opened,
        name: "Edited",
      },
      EARLIER,
    );
    state.saved = [{ ...opened, updatedAt: LATER }];
    keeper.opening(opened, { offer: true });
    expect(keeper.offered?.workflow.name).toBe("Edited");
    expect(keeper.offeredSavedSince).toBe(true);

    state.dirty = true;
    keeper.write();
    keeper.changesDiscarded();
    expect(store.get(opened.id)?.workflow.name).toBe("Edited");

    keeper.restoring(keeper.offered!);
    expect(keeper.offered).toBeNull();
  });

  it("drops a draft with the same content as the workflow that opens", () => {
    const { store, keeper, opened } = setup();

    store.save(opened);
    keeper.opening(opened, { offer: true });
    expect(keeper.offered).toBeNull();
    expect(store.get(opened.id)).toBeUndefined();
  });

  it("notes which saved copy a draft's changes started from", () => {
    const opened = makeWorkflow("Open");
    const { store, state, keeper } = setup({
      opened,
      saved: [opened],
    });
    const base = () => {
      keeper.write();
      return store.get(opened.id)?.baseUpdatedAt;
    };

    state.dirty = true;
    keeper.opening(opened, { offer: false });
    expect(base()).toBe(EARLIER);

    // Turning the webhook on saves the file again, but only follows when nothing else was saved since.
    keeper.fileTouched(LATER);
    expect(base()).toBe(LATER);
    keeper.fileTouched("2026-01-03T00:00:00.000Z");
    expect(base()).toBe(LATER);

    keeper.workflowSaved({
      ...opened,
      updatedAt: EARLIER,
    });
    expect(store.get(opened.id)).toBeUndefined();
    expect(base()).toBe(EARLIER);
  });

  it("deletes every draft when it's turned off", () => {
    const { store, state, keeper, opened } = setup();

    store.save(makeWorkflow("Other"));
    keeper.start();
    keeper.setOn(false);
    expect(keeper.on).toBe(false);
    expect(keeper.offered).toBeNull();
    expect(keeper.others).toEqual([]);
    expect(store.list()).toEqual([]);

    state.dirty = true;
    keeper.write();
    expect(store.list()).toEqual([]);
    keeper.setOn(true);
    expect(store.get(opened.id)).toBeDefined();
  });
});
