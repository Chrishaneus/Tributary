import { describe, expect, it } from "vitest";
import {
  DRAFT_MAX_AGE_MS,
  DraftStore,
  pendingDrafts,
  sameContent,
  savedSinceDraft,
} from "#lib/client/editor/drafts.ts";
import { starterWorkflow } from "#lib/client/workflow-factory.ts";
import type { Workflow } from "#lib/common/types.ts";

/** A Storage backed by a Map, since tests run in Node. */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

function setup(start = 1_000_000) {
  let time = start;
  const storage = memoryStorage();
  const store = new DraftStore(storage, () => time);
  return { storage, store, advance: (ms: number) => (time += ms) };
}

const makeWorkflow = (name = "Untitled workflow"): Workflow => ({ ...starterWorkflow(), name });

describe("DraftStore", () => {
  it("keeps a draft without the webhook token or save time", () => {
    const { store } = setup();
    const workflow = { ...makeWorkflow(), webhook: { token: "secret-token" }, updatedAt: "2026-01-01T00:00:00.000Z" };
    expect(store.save(workflow, "2026-01-01T00:00:00.000Z")).toBe(true);

    const draft = store.get(workflow.id)!;
    expect(draft.workflow.webhook).toBeUndefined();
    expect(draft.workflow.updatedAt).toBeUndefined();
    expect(draft.workflow.nodes).toHaveLength(3);
    expect(draft).toMatchObject({ savedAt: 1_000_000, baseUpdatedAt: "2026-01-01T00:00:00.000Z" });
  });

  it("lists drafts newest first and removes them", () => {
    const { store, advance } = setup();
    const a = makeWorkflow("A");
    const b = makeWorkflow("B");
    store.save(a);
    advance(1000);
    store.save(b);
    expect(store.list().map((d) => d.workflow.name)).toEqual(["B", "A"]);
    store.remove(b.id);
    expect(store.list().map((d) => d.workflow.name)).toEqual(["A"]);
  });

  it("drops drafts it can't read", () => {
    const { storage, store } = setup();
    storage.setItem("awa:draft:wf-x", "{not json");
    storage.setItem("awa:draft:wf-y", JSON.stringify({ workflow: { id: "other" }, savedAt: 1 }));
    storage.setItem("unrelated", "kept");
    expect(store.list()).toEqual([]);
    expect(storage.length).toBe(1);
  });

  it("deletes drafts older than 30 days", () => {
    const { store, advance } = setup();
    const old = makeWorkflow("Old");
    store.save(old);
    advance(DRAFT_MAX_AGE_MS - 1000);

    const recent = makeWorkflow("Recent");
    store.save(recent);
    advance(2000);
    store.prune();
    expect(store.list().map((d) => d.workflow.name)).toEqual(["Recent"]);
  });

  it("turning drafts off deletes them and keeps no more until turned on", () => {
    const { storage, store } = setup();
    store.save(makeWorkflow());
    store.setEnabled(false);
    expect(store.enabled).toBe(false);
    expect(store.list()).toEqual([]);
    expect(store.save(makeWorkflow())).toBe(false);

    // The choice is kept in the browser, so a new store (a reload) sees it.
    expect(new DraftStore(storage).enabled).toBe(false);
    store.setEnabled(true);
    expect(store.save(makeWorkflow())).toBe(true);
  });

  it("fails quietly without storage or when the browser refuses", () => {
    expect(new DraftStore(undefined).save(makeWorkflow())).toBe(false);
    expect(new DraftStore(undefined).list()).toEqual([]);

    const full = {
      ...memoryStorage(),
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    };

    expect(new DraftStore(full).save(makeWorkflow())).toBe(false);
  });
});

describe("comparing drafts with saved copies", () => {
  it("ignores key order, canvas-only fields, the webhook and the save time", () => {
    const workflow = makeWorkflow();

    // The same content with its keys in reverse order, as a server might send it back.
    const reverseKeys = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (!value || typeof value !== "object") return value;

      return Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([k, v]) => [k, reverseKeys(v)]),
      );
    };

    const reordered = reverseKeys(workflow) as Workflow;
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(workflow));

    const saved = {
      ...reordered,
      updatedAt: "2026-01-01T00:00:00.000Z",
      webhook: { token: "t" },
      nodes: reordered.nodes.map((n) => ({ ...n, selected: true })),
    };

    expect(sameContent(workflow, saved)).toBe(true);
    expect(sameContent(workflow, { ...saved, name: "Renamed" })).toBe(false);
  });

  it("offers drafts with changes and deletes the ones that match their saved copy", () => {
    const { store, advance } = setup();
    const savedWorkflow = { ...makeWorkflow("Saved"), updatedAt: "2026-01-01T00:00:00.000Z" };
    const neverSaved = makeWorkflow("Never saved");
    store.save(savedWorkflow, savedWorkflow.updatedAt); // same as the saved copy
    advance(1000);
    store.save(neverSaved);
    advance(1000);

    const changed = { ...makeWorkflow("Changed"), updatedAt: "2026-01-02T00:00:00.000Z" };
    store.save({ ...changed, name: "Changed, edited" }, changed.updatedAt);

    const pending = pendingDrafts(store, [savedWorkflow, changed]);
    expect(pending.map((d) => d.workflow.name)).toEqual(["Changed, edited", "Never saved"]);
    expect(store.get(savedWorkflow.id)).toBeUndefined();
    expect(pendingDrafts(store, [savedWorkflow, changed], neverSaved.id).map((d) => d.workflow.name)).toEqual([
      "Changed, edited",
    ]);
  });

  it("notices when the workflow was saved after the draft's changes started", () => {
    const { store } = setup();
    const workflow = { ...makeWorkflow(), updatedAt: "2026-01-01T00:00:00.000Z" };
    store.save({ ...workflow, name: "Edited" }, workflow.updatedAt);

    const draft = store.get(workflow.id)!;
    expect(savedSinceDraft(draft, [workflow])).toBe(false);
    expect(savedSinceDraft(draft, [{ ...workflow, updatedAt: "2026-01-03T00:00:00.000Z" }])).toBe(true);
    expect(savedSinceDraft(draft, [])).toBe(false);

    // A workflow that had never been saved when the draft was made, but has been saved since.
    const fresh = makeWorkflow();
    store.save({ ...fresh, name: "Edited" });
    expect(savedSinceDraft(store.get(fresh.id)!, [{ ...fresh, updatedAt: "2026-01-03T00:00:00.000Z" }])).toBe(true);
  });
});
