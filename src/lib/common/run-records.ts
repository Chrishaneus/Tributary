import type { ToolCallRecord } from "#lib/common/types.ts";

/** Runs kept per workflow by default; older ones are deleted. RUNS_KEEP_PER_WORKFLOW changes it. */
export const MAX_RUNS_PER_WORKFLOW = 200;

/** Node inputs longer than this are shortened in run events and history. */
export const INPUT_PREVIEW_CHARACTERS = 20_000;

export const previewOf = (text: string) =>
  text.length > INPUT_PREVIEW_CHARACTERS
    ? `${text.slice(0, INPUT_PREVIEW_CHARACTERS)}\n… (${text.length - INPUT_PREVIEW_CHARACTERS} more characters)`
    : text;

/** Tool call arguments and results longer than this are shortened in run events and history. */
export const TOOL_PREVIEW_CHARACTERS = 4_000;

const shorten = (text: string) =>
  text.length > TOOL_PREVIEW_CHARACTERS
    ? `${text.slice(0, TOOL_PREVIEW_CHARACTERS)}\n… (${text.length - TOOL_PREVIEW_CHARACTERS} more characters)`
    : text;

export function toolCallRecord({
  name,
  ok,
  input,
  result,
}: {
  name: string;
  ok: boolean;
  input: unknown;
  result: string;
}): ToolCallRecord {
  return { name, ok, input: shorten(JSON.stringify(input ?? {}, null, 2)), result: shorten(result) };
}
