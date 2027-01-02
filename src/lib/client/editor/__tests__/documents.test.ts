import { api } from "#lib/client/api/endpoints.ts";
import { memoryStorage } from "#lib/client/editor/__tests__/memory-storage.ts";
import { Documents } from "#lib/client/editor/documents.svelte.ts";
import { DraftStore } from "#lib/client/editor/drafts.ts";
import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
import { review } from "#lib/client/state";
import type { Preset, Workflow } from "#lib/common/types";
import { namedWorkflow } from "#lib/testing/editor-builders.ts";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const EARLIER = "2026-01-01T00:00:00.000Z";
const LATER = "2026-01-02T00:00:00.000Z";

/** Documents with one saved workflow, and a new one open. */
function setup() {
  const workflow = new OpenWorkflow(starterWorkflow());
  const store = new DraftStore(memoryStorage());
  const messages: string[] = [];
  const onopen = vi.fn();
  const fitView = vi.fn();
  const saved = namedWorkflow("Saved one", EARLIER);
  const documents = new Documents({
    workflow,
    saved: [saved],
    draftStore: store,
    flash: (text) => messages.push(text),
    onopen,
    fitView,
  });

  return { workflow, store, messages, onopen, fitView, saved, documents };
}

describe("Documents", () => {
  const confirm = vi.fn<(question: string) => boolean>();

  beforeEach(() => {
    confirm.mockReset().mockReturnValue(true);
    vi.stubGlobal("confirm", confirm);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens a saved workflow without asking when nothing changed", async () => {
    const { workflow, saved, documents, onopen, fitView } = setup();

    expect(documents.isSaved).toBe(false);
    await documents.open(saved);
    expect(confirm).not.toHaveBeenCalled();
    expect(workflow.meta.name).toBe("Saved one");
    expect(documents.isSaved).toBe(true);
    expect(documents.dirty).toBe(false);
    expect(onopen).toHaveBeenCalledOnce();
    expect(fitView).toHaveBeenCalledOnce();
  });

  it("asks before throwing away changes, and deletes their draft only when they're thrown away", async () => {
    const { workflow, store, saved, documents } = setup();
    const { id } = workflow.meta;

    workflow.meta.name = "Changed";
    documents.drafts.write();
    expect(store.get(id)).toBeDefined();

    confirm.mockReturnValue(false);
    await documents.open(saved);
    expect(confirm).toHaveBeenCalledWith('Discard the unsaved changes to "Changed"?');
    expect(workflow.meta.name).toBe("Changed");
    expect(store.get(id)).toBeDefined();

    confirm.mockReturnValue(true);
    await documents.open(saved);
    expect(workflow.meta.name).toBe("Saved one");
    expect(store.get(id)).toBeUndefined();
  });

  it("opens a preset as a new workflow", async () => {
    const { workflow, messages, documents } = setup();
    const preset = { ...namedWorkflow("Triage", EARLIER), category: "Support" } as unknown as Preset;

    await documents.openPreset(preset);
    expect(workflow.meta.name).toBe("Triage");
    expect(workflow.meta.id).not.toBe(preset.id);
    expect(workflow.meta).not.toHaveProperty("category");
    expect(messages).toEqual(['Loaded preset "Triage". Save to keep your changes.']);
  });

  it("copies a workflow without its webhook and MCP offer, with its schedule and message trigger off", async () => {
    const { workflow, saved, documents } = setup();
    const source = {
      ...saved,
      webhook: { token: "t" },
      mcp: { enabled: true },
      schedule: { enabled: true, cron: "0 9 * * *" },
      messages: { enabled: true, chats: "42" },
    } as unknown as Workflow;

    await documents.duplicate(source);
    expect(workflow.meta.name).toBe("Saved one (copy)");
    expect(workflow.meta.id).not.toBe(saved.id);
    expect(workflow.meta.webhook).toBeUndefined();
    expect(workflow.meta.mcp).toBeUndefined();
    expect(workflow.meta.messages).toEqual({
      enabled: false,
      chats: "42",
    });
    expect(workflow.meta.schedule).toMatchObject({
      enabled: false,
      cron: "0 9 * * *",
    });
  });

  it("copies the open workflow with its unsaved changes, without asking", async () => {
    const { workflow, saved, documents } = setup();

    await documents.open(saved);
    workflow.meta.name = "Changed";
    await documents.duplicate(saved);
    expect(confirm).not.toHaveBeenCalled();
    expect(workflow.meta.name).toBe("Changed (copy)");
  });

  it("saves the open workflow, puts it first in the list and deletes its draft", async () => {
    const { workflow, store, messages, documents } = setup();

    vi.spyOn(api, "saveWorkflow").mockImplementation(async (sent) => ({ ...sent, updatedAt: LATER }));
    workflow.meta.name = "Mine";
    documents.drafts.write();
    await documents.save();
    expect(documents.saved.map((workflow) => workflow.name)).toEqual(["Mine", "Saved one"]);
    expect(documents.dirty).toBe(false);
    expect(store.list()).toEqual([]);
    expect(messages).toEqual(["Saved"]);
  });

  it("keeps what's typed while saving as unsaved, with a draft", async () => {
    const { workflow, store, documents } = setup();

    vi.spyOn(api, "saveWorkflow").mockImplementation(async (sent) => {
      workflow.meta.name = "Typed later";
      return { ...sent, updatedAt: LATER };
    });
    workflow.meta.name = "Mine";
    await documents.save();
    expect(documents.saved[0].name).toBe("Mine");
    expect(documents.dirty).toBe(true);
    expect(store.get(workflow.meta.id)).toMatchObject({
      workflow: { name: "Typed later" },
      baseUpdatedAt: LATER,
    });
  });

  it("leaves a workflow opened during a save or a webhook change as it is", async () => {
    const { workflow, saved, documents } = setup();
    const other = namedWorkflow("Other", EARLIER);

    vi.spyOn(api, "saveWorkflow").mockImplementation(async (sent) => {
      await documents.open(saved);
      return { ...sent, updatedAt: LATER };
    });
    await documents.save();
    expect(documents.saved).toHaveLength(2);
    expect(documents.dirty).toBe(false);

    vi.spyOn(api, "setWebhook").mockImplementation(async () => {
      await documents.open(other);
      return { webhook: { token: "t" }, updatedAt: LATER };
    });
    await documents.setWebhook(true);
    expect(workflow.meta.name).toBe("Other");
    expect(workflow.meta.webhook).toBeUndefined();
    expect(documents.find(saved.id)?.webhook).toEqual({ token: "t" });
  });

  it("keeps the changes unsaved when saving fails", async () => {
    const { workflow, messages, documents } = setup();

    vi.spyOn(api, "saveWorkflow").mockRejectedValue(new Error("disk full"));
    workflow.meta.name = "Mine";
    await documents.save();
    expect(documents.dirty).toBe(true);
    expect(messages).toEqual(["Save failed: disk full"]);
  });

  it("deletes a workflow after asking, and keeps it in the list when that fails", async () => {
    const { saved, messages, documents } = setup();
    const deleteWorkflow = vi.spyOn(api, "deleteWorkflow").mockRejectedValueOnce(new Error("no access"));

    confirm.mockReturnValueOnce(false);
    await documents.remove(saved);
    expect(deleteWorkflow).not.toHaveBeenCalled();

    await documents.remove(saved);
    expect(documents.saved).toHaveLength(1);
    expect(messages).toEqual([`Couldn't delete "Saved one": no access`]);

    deleteWorkflow.mockResolvedValue(undefined);
    await documents.remove(saved);
    expect(documents.saved).toEqual([]);
  });

  it("turns the webhook on without marking the workflow as changed", async () => {
    const { workflow, saved, documents } = setup();

    vi.spyOn(api, "setWebhook").mockResolvedValue({
      webhook: { token: "t" },
      updatedAt: LATER,
    });
    await documents.open(saved);
    await documents.setWebhook(true);
    expect(workflow.meta.webhook).toEqual({ token: "t" });
    expect(documents.find(saved.id)).toMatchObject({
      webhook: { token: "t" },
      updatedAt: LATER,
    });
    expect(documents.dirty).toBe(false);
  });

  it("restores a draft of a saved workflow as one step on top of the saved copy", async () => {
    const { workflow, store, saved, documents } = setup();

    store.save(
      {
        ...saved,
        name: "Edited",
      },
      EARLIER,
    );
    await documents.open(saved);
    expect(workflow.meta.name).toBe("Saved one");

    await documents.restoreDraft(documents.drafts.offered!);
    expect(workflow.meta.name).toBe("Edited");
    expect(documents.dirty).toBe(true);
    expect(documents.drafts.offered).toBeNull();

    workflow.undo();
    expect(workflow.meta.name).toBe("Saved one");
    expect(documents.dirty).toBe(false);
  });

  it("restores a draft of a workflow that was never saved as unsaved", async () => {
    const { workflow, store, documents } = setup();
    const draft = namedWorkflow("Never saved", EARLIER);

    store.save(draft);
    await documents.restoreDraft(store.get(draft.id)!);
    expect(workflow.meta.name).toBe("Never saved");
    expect(documents.dirty).toBe(true);
  });

  it("opens a generated workflow as unsaved, with its notes, which another workflow clears", async () => {
    const { saved, documents } = setup();
    const { id: _id, ...generated } = namedWorkflow("Generated", EARLIER);

    await documents.openGenerated(generated, [], ["SLACK_TOKEN"]);
    expect(documents.dirty).toBe(true);
    expect(review.missingSecrets).toEqual(["SLACK_TOKEN"]);

    await documents.open(saved);
    expect(review.missingSecrets).toEqual([]);
  });

  it("says why a file couldn't be imported", async () => {
    const { messages, documents } = setup();

    await documents.importFile(new File(["not json"], "a.json"));
    expect(messages).toEqual(["Import failed: the file isn't JSON"]);
  });

  it("keeps the unsaved changes and their draft when a file can't be imported", async () => {
    const { workflow, store, documents } = setup();

    workflow.meta.name = "Edited";
    documents.drafts.write();
    expect(store.list()).toHaveLength(1);

    await documents.importFile(new File(["not json"], "a.json"));
    vi.spyOn(api, "importWorkflow").mockRejectedValue(new Error("nodes must be a list."));
    await documents.importFile(new File(["{}"], "b.json"));

    expect(confirm).not.toHaveBeenCalled();
    expect(workflow.meta.name).toBe("Edited");
    expect(store.list()).toHaveLength(1);
  });
});
