import type { ReviewNote } from "#lib/common/types.ts";

/**
 * What to check in a generated workflow before running it: notes on nodes, and secrets that aren't set.
 * Shown on the canvas until the person is done, opens another workflow, or deletes the node.
 */
export const review = $state({
  notes: [] as ReviewNote[],
  missingSecrets: [] as string[],
});

export function setReview(
  notes: ReviewNote[],
  missingSecrets: string[],
): void {
  review.notes = notes;
  review.missingSecrets = missingSecrets;
}

export const clearReview = () => setReview([], []);

/** The notes on one node. */
export const notesFor = (id: string) => review.notes.filter((note) => note.node === id);
