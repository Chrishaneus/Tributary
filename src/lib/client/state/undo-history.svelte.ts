/**
 * Undo/redo over snapshots of the editor's content. Snapshots are compared as JSON, so recording the
 * same state twice (for example after only selecting a node) adds no step.
 */
export class UndoHistory<T> {
  #past: string[] = [];
  #future: string[] = [];
  #current: string;

  canUndo = $state(false);
  canRedo = $state(false);

  constructor(
    initial: T,
    private limit = 100,
  ) {
    this.#current = JSON.stringify(initial);
  }

  /** Records a new state. Returns false when nothing changed. */
  record(state: T): boolean {
    const json = JSON.stringify(state);
    if (json === this.#current) {
      return false;
    }

    this.#past.push(this.#current);
    if (this.#past.length > this.limit) {
      this.#past.shift();
    }

    this.#current = json;
    this.#future = [];
    this.#sync();

    return true;
  }

  undo(): T | undefined {
    const previous = this.#past.pop();
    if (previous === undefined) {
      return undefined;
    }

    this.#future.push(this.#current);
    this.#current = previous;
    this.#sync();

    return JSON.parse(previous) as T;
  }

  redo(): T | undefined {
    const next = this.#future.pop();
    if (next === undefined) {
      return undefined;
    }

    this.#past.push(this.#current);
    this.#current = next;
    this.#sync();

    return JSON.parse(next) as T;
  }

  /** Starts over from `state`, for example after opening another workflow. */
  reset(state: T) {
    this.#past = [];
    this.#future = [];
    this.#current = JSON.stringify(state);
    this.#sync();
  }

  #sync() {
    this.canUndo = this.#past.length > 0;
    this.canRedo = this.#future.length > 0;
  }
}
