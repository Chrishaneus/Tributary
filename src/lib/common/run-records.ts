import { INPUT_PREVIEW_CHARACTERS, TOOL_PREVIEW_CHARACTERS } from "#lib/common/constants/runs.ts";
import type { ToolCallRecord } from "#lib/common/types.ts";

export const previewOf = (text: string) =>
  text.length > INPUT_PREVIEW_CHARACTERS
    ? `${text.slice(0, INPUT_PREVIEW_CHARACTERS)}\n… (${text.length - INPUT_PREVIEW_CHARACTERS} more characters)`
    : text;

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
