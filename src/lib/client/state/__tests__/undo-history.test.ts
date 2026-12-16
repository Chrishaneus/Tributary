import { describe, expect, it } from "vitest";
import { UndoHistory } from "#lib/client/state/undo-history.svelte.ts";

describe("UndoHistory", () => {
  it("undoes and redoes recorded states", () => {
    const h = new UndoHistory({ n: 0 });
    h.record({ n: 1 });
    h.record({ n: 2 });
    expect(h.undo()).toEqual({ n: 1 });
    expect(h.undo()).toEqual({ n: 0 });
    expect(h.undo()).toBeUndefined();
    expect(h.redo()).toEqual({ n: 1 });
    expect(h.canUndo && h.canRedo).toBe(true);
  });

  it("ignores states that didn't change and drops the redo list after a new change", () => {
    const h = new UndoHistory({ n: 0 });
    expect(h.record({ n: 0 })).toBe(false);
    h.record({ n: 1 });
    h.undo();
    h.record({ n: 5 });
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toEqual({ n: 0 });
  });

  it("keeps at most `limit` steps", () => {
    const h = new UndoHistory(0, 3);
    for (let i = 1; i <= 10; i++) h.record(i);
    let steps = 0;
    while (h.undo() !== undefined) steps++;
    expect(steps).toBe(3);
  });
});
