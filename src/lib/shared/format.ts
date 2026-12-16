/** Time of day for an ISO timestamp, in the browser's locale. */
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString();

/** Date and time for an ISO timestamp, in the browser's locale. */
export const dateTimeOf = (iso: string) => new Date(iso).toLocaleString();
