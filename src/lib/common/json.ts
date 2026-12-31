/** Reads a dot-separated path ("a.b.0") from parsed JSON. Returns undefined if any step is missing. */
export function getPath(
  value: unknown,
  path: string,
): unknown {
  let current = value;
  for (const key of path.split(".").filter(Boolean)) {
    if (current === null || typeof current !== "object") {
      return undefined;
    }

    current = (current as Record<string, unknown>)[key];
  }

  return current;
}

/** A JSON value as text: empty when it's missing, and lists and objects as JSON. */
export function valueAsText(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Parses a JSON Schema from text and checks the basics structured outputs need. Returns problems found. */
export function checkJsonSchema(text: string): {
  schema?: Record<string, unknown>;
  problems: string[];
} {
  let schema: unknown;
  try {
    schema = JSON.parse(text);
  } catch {
    return { problems: ["The JSON schema is not valid JSON."] };
  }

  if (
    typeof schema !== "object" ||
    schema === null ||
    Array.isArray(schema)
  ) {
    return { problems: ["The JSON schema must be a JSON object."] };
  }

  const problems: string[] = [];
  if ((schema as Record<string, unknown>).type !== "object") {
    problems.push('The JSON schema\'s top level must be {"type": "object", ...}.');
  }

  return { schema: schema as Record<string, unknown>, problems };
}
