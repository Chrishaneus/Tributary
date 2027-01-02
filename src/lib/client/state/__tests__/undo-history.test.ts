import { UndoHistory } from "#lib/client/state/undo-history.svelte.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

describe("UndoHistory", () => {
  it("undoes and redoes recorded states", () => {
    const history = new UndoHistory({ n: 0 });

    history.record({ n: 1 });
    history.record({ n: 2 });
    expect(history.undo()).toEqual({ n: 1 });
    expect(history.undo()).toEqual({ n: 0 });
    expect(history.undo()).toBeUndefined();
    expect(history.redo()).toEqual({ n: 1 });
    expect(history.canUndo && history.canRedo).toBe(true);
  });

  it("ignores states that didn't change and drops the redo list after a new change", () => {
    const history = new UndoHistory({ n: 0 });

    expect(history.record({ n: 0 })).toBe(false);
    history.record({ n: 1 });
    history.undo();
    history.record({ n: 5 });
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toEqual({ n: 0 });
  });

  it("keeps at most `limit` steps", () => {
    const history = new UndoHistory(0, 3);
    for (let i = 1; i <= 10; i++) {
      history.record(i);
    }

    let steps = 0;
    while (history.undo() !== undefined) {
      steps++;
    }

    expect(steps).toBe(3);
  });
});
