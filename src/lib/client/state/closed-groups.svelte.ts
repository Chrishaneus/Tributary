/**
 * Which groups of a list are folded, remembered in this browser under `key`. Groups are open unless closed.
 * Call load() once the page has rendered, so the server-rendered page and the browser agree.
 */
export class ClosedGroups {
  #key: string;
  #closed = $state<string[]>([]);

  constructor(key: string) {
    this.#key = key;
  }

  load() {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.#key) ?? "[]");
      if (Array.isArray(saved)) {
        this.#closed = saved.filter((name): name is string => typeof name === "string");
      }
    } catch {
      // Storage can be blocked or hold something else; every group open is a fine default.
    }
  }

  isOpen(name: string): boolean {
    return !this.#closed.includes(name);
  }

  setOpen(
    name: string,
    open: boolean,
  ) {
    const others = this.#closed.filter((closed) => closed !== name);

    this.#closed = open ? others : [...others, name];

    try {
      localStorage.setItem(this.#key, JSON.stringify(this.#closed));
    } catch {
      // Not remembering is harmless.
    }
  }
}
