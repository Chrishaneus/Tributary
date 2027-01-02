/** The last piece of work for each key. */
const queues = new Map<string, Promise<unknown>>();

/** Work on the same thing, such as one file or repository, happens one piece after the other. */
export function inTurn<T>(
  key: string,
  work: () => Promise<T>,
): Promise<T> {
  const turn = (queues.get(key) ?? Promise.resolve()).then(work, work);
  const settled = turn.catch(() => {});

  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) {
      queues.delete(key);
    }
  });

  return turn;
}
