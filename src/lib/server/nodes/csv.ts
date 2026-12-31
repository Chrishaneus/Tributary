import { valueAsText } from "#lib/common/json.ts";
import type { CsvConfig } from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import { listOutput, parseList } from "#lib/server/nodes/data.ts";

const MAX_ROWS = 50_000;

/** Parses CSV into rows of fields. Handles quoted fields with delimiters, line breaks and doubled quotes. */
export function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, ""); // byte-order mark from spreadsheet exports

  for (let i = 0; i < src.length; i++) {
    const character = src[i];
    if (quoted) {
      if (character === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field === "") {
      quoted = true;
    } else if (src.startsWith(delimiter, i)) {
      row.push(field);
      field = "";
      i += delimiter.length - 1;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length > MAX_ROWS) throw new Error(`The CSV has more than ${MAX_ROWS} rows.`);
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The CSV has a quoted field that never ends.");

  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }

  // Blank lines (often at the end) aren't rows.
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/** Quotes a field when it contains the delimiter, quotes or line breaks. */
function csvField(value: unknown, delimiter: string): string {
  const text = valueAsText(value);
  return text.includes(delimiter) || /["\r\n]/.test(text) || /^\s|\s$/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

/** CSV text → JSON list (objects keyed by the header row, or lists of fields), or a JSON list → CSV text. */
export function convertCsv(config: CsvConfig, input: string): NodeResult {
  const delimiter = config.delimiter === "\\t" ? "\t" : config.delimiter || ",";

  if (config.direction === "parse") {
    const rows = parseCsvRows(input, delimiter);
    if (!config.header) return { output: listOutput(rows), meta: { rows: rows.length } };

    const [head = [], ...body] = rows;
    const keys = head.map((k, i) => k.trim() || `column${i + 1}`);
    const items = body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
    return { output: listOutput(items), meta: { rows: items.length, columns: keys } };
  }

  const items = parseList(input, "CSV");
  if (items.every((i) => Array.isArray(i))) {
    const lines = (items as unknown[][]).map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter));
    return { output: lines.join("\n"), meta: { rows: lines.length } };
  }

  if (!items.every((i) => typeof i === "object" && i !== null && !Array.isArray(i))) {
    throw new Error("To make CSV, the input must be a JSON list of objects, or of lists.");
  }

  // Columns: every key that appears, in the order first seen.
  const keys = [...new Set((items as Record<string, unknown>[]).flatMap((i) => Object.keys(i)))];
  const lines = (items as Record<string, unknown>[]).map((i) =>
    keys.map((k) => csvField(i[k], delimiter)).join(delimiter),
  );
  const head = config.header ? [keys.map((k) => csvField(k, delimiter)).join(delimiter)] : [];
  return { output: [...head, ...lines].join("\n"), meta: { rows: lines.length, columns: keys } };
}
