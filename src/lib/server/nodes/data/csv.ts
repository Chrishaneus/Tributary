import { valueAsText } from "#lib/common/json.ts";
import type { CsvConfig } from "#lib/common/types";
import type { NodeResult } from "#lib/server/engine/types.ts";
import { listOutput, parseList } from "#lib/server/nodes/data/data.ts";

const MAX_ROWS = 50_000;

/** Parses CSV into rows of fields. Handles quoted fields with delimiters, line breaks and doubled quotes. */
export function parseCsvRows(
  text: string,
  delimiter: string,
): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, ""); // byte-order mark from spreadsheet exports

  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (quoted) {
      if (character === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field === "") {
      quoted = true;
    } else if (source.startsWith(delimiter, i)) {
      row.push(field);
      field = "";
      i += delimiter.length - 1;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[i + 1] === "\n") {
        i++;
      }

      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length > MAX_ROWS) {
        throw new Error(`The CSV has more than ${MAX_ROWS} rows.`);
      }
    } else {
      field += character;
    }
  }

  if (quoted) {
    throw new Error("The CSV has a quoted field that never ends.");
  }

  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }

  // Blank lines (often at the end) aren't rows.
  return rows.filter((row) => !(row.length === 1 && row[0] === ""));
}

/** Quotes a field when it contains the delimiter, quotes or line breaks. */
function csvField(
  value: unknown,
  delimiter: string,
): string {
  const text = valueAsText(value);
  return text.includes(delimiter) || /["\r\n]/.test(text) || /^\s|\s$/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

/** CSV text → JSON list (objects keyed by the header row, or lists of fields), or a JSON list → CSV text. */
export function convertCsv(
  config: CsvConfig,
  input: string,
): NodeResult {
  const delimiter = config.delimiter === "\\t" ? "\t" : config.delimiter || ",";

  if (config.direction === "parse") {
    const rows = parseCsvRows(input, delimiter);
    if (!config.header) {
      return { output: listOutput(rows), meta: { rows: rows.length } };
    }

    const [head = [], ...body] = rows;
    const keys = head.map((name, i) => name.trim() || `column${i + 1}`);
    const items = body.map((cells) => Object.fromEntries(keys.map((name, i) => [name, cells[i] ?? ""])));

    return { output: listOutput(items), meta: { rows: items.length, columns: keys } };
  }

  const items = parseList(input, "CSV");
  if (items.every((item) => Array.isArray(item))) {
    const lines = (items as unknown[][]).map((row) => row.map((cell) => csvField(cell, delimiter)).join(delimiter));
    return { output: lines.join("\n"), meta: { rows: lines.length } };
  }

  if (!items.every((item) => typeof item === "object" && item !== null && !Array.isArray(item))) {
    throw new Error("To make CSV, the input must be a JSON list of objects, or of lists.");
  }

  // Columns: every key that appears, in the order first seen.
  const keys = [...new Set((items as Record<string, unknown>[]).flatMap((item) => Object.keys(item)))];
  const lines = (items as Record<string, unknown>[]).map((item) =>
    keys.map((key) => csvField(item[key], delimiter)).join(delimiter),
  );
  const head = config.header ? [keys.map((key) => csvField(key, delimiter)).join(delimiter)] : [];

  return { output: [...head, ...lines].join("\n"), meta: { rows: lines.length, columns: keys } };
}
