/** Time of day for an ISO timestamp, in the browser's locale. */
export const timeOf = (time: string) => new Date(time).toLocaleTimeString();

/** Date and time for an ISO timestamp, in the browser's locale. */
export const dateTimeOf = (time: string) => new Date(time).toLocaleString();

/** "14:05" for today, otherwise the date and time, in the user's locale. */
export function shortTime(
  time: string | number,
  now = Date.now(),
): string {
  const at = new Date(time);
  const sameDay = at.toDateString() === new Date(now).toDateString();

  return sameDay
    ? at.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : at.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
}
