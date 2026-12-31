import { SECRET_NAME } from "#lib/common/constants/secrets.ts";
import type { Issue } from "#lib/common/validation.ts";

/** Reports one problem on the node being checked. */
export type Report = (severity: Issue["severity"], message: string) => void;

export const filled = (value: string) => value.trim() !== "";

/** Whether a setting has placeholders, so what it will hold is only known during a run. */
export const templated = (value: string) => value.includes("{{");

/** Reports `message` when a setting is empty. */
export function required(
  value: string,
  message: string,
  at: Report,
): void {
  if (!filled(value)) {
    at("error", message);
  }
}

/** Checks the name of the secret that holds `what`, such as "webhook". */
export function secretName(
  what: string,
  name: string,
  at: Report,
): void {
  if (!SECRET_NAME.test(name)) {
    at("error", `The ${what} secret name may only contain letters, digits and _.`);
  }
}

/** Whether `value` is a whole number from `min` to `max`. */
export const wholeNumberInRange = (
  value: number,
  min: number,
  max = Infinity,
) => Number.isInteger(value) && value >= min && value <= max;

/** Whether `value` is a number from `min` to `max`. */
export const inRange = (
  value: number,
  min: number,
  max: number,
) => Number.isFinite(value) && value >= min && value <= max;

/** Whether a text is over a service's length limit. One with placeholders can't be measured yet. */
export const tooLong = (
  text: string,
  limit: number,
) => !templated(text) && [...text].length > limit;
