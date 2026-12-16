import { describe, expect, it, vi } from "vitest";
import { shortcutHandler, type ShortcutActions } from "#lib/client/editor/keyboard.ts";

function setup(overrides: Partial<ShortcutActions> = {}) {
  const actions: ShortcutActions = {
    save: vi.fn(),
    run: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    copy: vi.fn(() => true),
    paste: vi.fn(() => true),
    deselect: vi.fn(),
    ...overrides,
  };
  return { actions, handle: shortcutHandler(actions) };
}

/** A key event on a plain element, or on a text field when `inField` is true. */
function press(key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}, inField = false) {
  const target = { closest: (selector: string) => (inField && selector.includes("input") ? {} : null) };
  return {
    key,
    ctrlKey: mods.ctrl ?? false,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
    target,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe("shortcutHandler", () => {
  it("saves and runs, even from a text field", () => {
    const { actions, handle } = setup();
    const save = press("s", { ctrl: true }, true);
    handle(save);
    handle(press("Enter", { meta: true }, true));
    expect(actions.save).toHaveBeenCalledOnce();
    expect(actions.run).toHaveBeenCalledOnce();
    expect(save.preventDefault).toHaveBeenCalled();
  });

  it("undoes and redoes, but leaves text fields their own undo", () => {
    const { actions, handle } = setup();
    handle(press("z", { ctrl: true }));
    handle(press("Z", { ctrl: true, shift: true }));
    handle(press("y", { ctrl: true }));
    handle(press("z", { ctrl: true }, true));
    expect(actions.undo).toHaveBeenCalledOnce();
    expect(actions.redo).toHaveBeenCalledTimes(2);
  });

  it("only takes over copy and paste when there's something to do", () => {
    const { handle } = setup({ copy: () => false, paste: () => false });
    const copy = press("c", { ctrl: true });
    handle(copy);
    expect(copy.preventDefault).not.toHaveBeenCalled();

    const busy = setup();
    const paste = press("v", { ctrl: true });
    busy.handle(paste);
    expect(busy.actions.paste).toHaveBeenCalled();
    expect(paste.preventDefault).toHaveBeenCalled();
  });

  it("deselects with Escape outside text fields", () => {
    const { actions, handle } = setup();
    handle(press("Escape", {}, true));
    handle(press("Escape"));
    expect(actions.deselect).toHaveBeenCalledOnce();
  });
});
