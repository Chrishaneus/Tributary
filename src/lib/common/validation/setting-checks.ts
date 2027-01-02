import { SECRET_NAME } from "#lib/common/constants";
import type { Report } from "#lib/common/types";

export const filled = (value: string) => value.trim() !== "";

/** Whether a setting has placeholders, so what it will hold is only known during a run. */
export const templated = (value: string) => value.includes("{{");

/** Whether a file is given by its address, not as a path in the files folder. */
export const isAddress = (value: string) => /^https?:\/\//i.test(value.trim());

/** Reports a path that leads out of the files folder. */
export function checkFolderPath(
  value: string,
  at: Report,
): void {
  const path = value.trim();
  if (path.startsWith("/") || /^[a-z]:/i.test(path)) {
    at("error", "Use a path inside the files folder, not an absolute path.");
  }

  if (path.replace(/\\/g, "/").split("/").includes("..")) {
    at("error", 'Paths may not contain "..".');
  }
}

/** Checks the file a node sends: a path in the files folder, or an address. */
export function checkAttachment(
  value: string,
  at: Report,
): void {
  if (isAddress(value)) {
    return;
  }

  if (/^\w+:\/\//.test(value.trim())) {
    at("error", "Give the file as a path in the files folder, or an https:// address.");
  } else {
    checkFolderPath(value, at);
  }
}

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
