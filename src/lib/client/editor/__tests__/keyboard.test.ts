import { shortcutHandler } from "#lib/client/editor/keyboard.ts";
import type { ShortcutActions } from "#lib/client/editor/types.ts";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

function setup(overrides: Partial<ShortcutActions> = {}) {
  const actions: ShortcutActions = {
    save: vi.fn(),
    run: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    copy: vi.fn(() => true),
    paste: vi.fn(() => true),
    duplicate: vi.fn(() => true),
    selectAll: vi.fn(),
    rename: vi.fn(() => true),
    openMenu: vi.fn(() => true),
    deselect: vi.fn(),
    ...overrides,
  };
  return { actions, handle: shortcutHandler(actions) };
}

/** A key event on a plain element, or on a text field when `inField` is true. */
function press(
  key: string,
  modifiers: {
    ctrl?: boolean;
    meta?: boolean;
    shift?: boolean;
  } = {},
  inField = false,
) {
  const target = { closest: (selector: string) => (inField && selector.includes("input") ? {} : null) };
  return {
    key,
    ctrlKey: modifiers.ctrl ?? false,
    metaKey: modifiers.meta ?? false,
    shiftKey: modifiers.shift ?? false,
    target,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe("shortcutHandler", () => {
  it("leaves keys that something else already used, such as an Escape that closed a menu", () => {
    const { actions, handle } = setup();

    handle({
      ...press("Escape"),
      defaultPrevented: true,
    });
    expect(actions.deselect).not.toHaveBeenCalled();
    handle(press("Escape"));
    expect(actions.deselect).toHaveBeenCalledOnce();
  });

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
    handle(
      press("Z", {
        ctrl: true,
        shift: true,
      }),
    );
    handle(press("y", { ctrl: true }));
    handle(press("z", { ctrl: true }, true));
    expect(actions.undo).toHaveBeenCalledOnce();
    expect(actions.redo).toHaveBeenCalledTimes(2);
  });

  it("only takes over copy and paste when there's something to do", () => {
    const { handle } = setup({
      copy: () => false,
      paste: () => false,
    });
    const copy = press("c", { ctrl: true });

    handle(copy);
    expect(copy.preventDefault).not.toHaveBeenCalled();

    const busy = setup();
    const paste = press("v", { ctrl: true });

    busy.handle(paste);
    expect(busy.actions.paste).toHaveBeenCalled();
    expect(paste.preventDefault).toHaveBeenCalled();
  });

  it("leaves Ctrl+C to the browser when text is selected", () => {
    const { actions, handle } = setup();
    const copy = press("c", { ctrl: true });

    vi.stubGlobal("getSelection", () => ({ isCollapsed: false }));
    handle(copy);
    vi.stubGlobal("getSelection", () => ({ isCollapsed: true }));
    expect(copy.preventDefault).not.toHaveBeenCalled();
    expect(actions.copy).not.toHaveBeenCalled();
    handle(copy);
    vi.unstubAllGlobals();
    expect(actions.copy).toHaveBeenCalledOnce();
  });

  it("deselects with Escape outside text fields", () => {
    const { actions, handle } = setup();

    handle(press("Escape", {}, true));
    handle(press("Escape"));
    expect(actions.deselect).toHaveBeenCalledOnce();
  });

  it("duplicates, selects all, renames and opens the menu, but not from a text field", () => {
    const { actions, handle } = setup();
    const duplicate = press("d", { ctrl: true });

    handle(duplicate);
    handle(press("a", { meta: true }));
    handle(press("F2"));
    handle(press("ContextMenu"));
    handle(press("F10", { shift: true }));
    expect(duplicate.preventDefault).toHaveBeenCalled();
    expect(actions.duplicate).toHaveBeenCalledOnce();
    expect(actions.selectAll).toHaveBeenCalledOnce();
    expect(actions.rename).toHaveBeenCalledOnce();
    expect(actions.openMenu).toHaveBeenCalledTimes(2);

    const { actions: inField, handle: handleInField } = setup();

    handleInField(press("a", { ctrl: true }, true));
    handleInField(press("F2", {}, true));
    expect(inField.selectAll).not.toHaveBeenCalled();
    expect(inField.rename).not.toHaveBeenCalled();
  });

  it("leaves Ctrl+D to the browser when nothing is selected", () => {
    const { handle } = setup({ duplicate: vi.fn(() => false) });
    const duplicate = press("d", { ctrl: true });

    handle(duplicate);
    expect(duplicate.preventDefault).not.toHaveBeenCalled();
  });
});
