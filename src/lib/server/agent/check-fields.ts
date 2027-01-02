/** Checks that `input` is an object whose fields have the expected types; optional fields may be missing. */
export function checkFields(
  input: unknown,
  fields: Record<
    string,
    {
      type: "string" | "object" | "boolean";
      required?: boolean;
      oneOf?: readonly string[];
    }
  >,
) {
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input)
  ) {
    return { ok: false as const, error: "The input must be a JSON object." };
  }

  const value = input as Record<string, unknown>;
  for (const [name, rule] of Object.entries(fields)) {
    const entry = value[name];
    if (entry === undefined || entry === null) {
      if (rule.required) {
        return { ok: false as const, error: `"${name}" is required.` };
      }

      continue;
    }

    const actual = Array.isArray(entry) ? "array" : typeof entry;
    if (actual !== rule.type) {
      return { ok: false as const, error: `"${name}" must be a ${rule.type}.` };
    }

    if (rule.oneOf && !rule.oneOf.includes(entry as string)) {
      return { ok: false as const, error: `"${name}" must be one of: ${rule.oneOf.join(", ")}.` };
    }
  }

  return { ok: true as const, value };
}
