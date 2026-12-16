/** A field id unique to one node, so each label points at that node's input. */
export const fieldId = (nodeId: string, field: string) => `${nodeId}-${field}`;

/** The current text of the input that fired an event. */
export const inputValue = (e: Event) => (e.currentTarget as HTMLInputElement).value;
