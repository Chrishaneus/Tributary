/** Waits `ms`, or rejects as soon as the run is cancelled (including when it already was). */
export function sleep(
  ms: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      return reject(new Error("Run cancelled."));
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Run cancelled."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal.addEventListener("abort", onAbort, { once: true });
  });
}
