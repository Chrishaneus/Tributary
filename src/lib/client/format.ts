/** Time of day for an ISO timestamp, in the browser's locale. */
export const timeOf = (time: string) => new Date(time).toLocaleTimeString();

/** Date and time for an ISO timestamp, in the browser's locale. */
export const dateTimeOf = (time: string) => new Date(time).toLocaleString();
