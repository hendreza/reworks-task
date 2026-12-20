export function parseCSV(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else cell += c;
    } else if (c === '"') {
      if (cell.trim() || closed) throw new Error("Invalid CSV quoting");
      quoted = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
      closed = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      cell = "";
      closed = false;
    } else {
      if (closed && !/\s/.test(c))
        throw new Error("Unexpected text after a CSV quote");
      if (!closed) cell += c;
    }
  }
  if (quoted) throw new Error("CSV has an unclosed quote");
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}
export function splitUpdates(input: string, format: "text" | "csv"): string[] {
  input = input.replace(/^\uFEFF/, "");
  let rows: string[];
  if (format === "csv") {
    const csv = parseCSV(input);
    const header = csv.shift() ?? [];
    const col = header.findIndex(
      (v) => v.trim().toLowerCase() === "eod update",
    );
    if (col < 0) throw new Error("CSV needs a header named EOD update");
    if (csv.some((r) => r.length !== header.length))
      throw new Error(
        "CSV column counts differ; quote updates containing commas",
      );
    rows = csv.map((r) => r[col].trim()).filter(Boolean);
  } else
    rows = input
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  if (!rows.length) throw new Error("Add at least one EOD update");
  if (rows.length > 50)
    throw new Error("A batch can contain at most 50 updates");
  if (rows.some((s) => s.length > 2000))
    throw new Error("Each update must be 2,000 characters or fewer");
  return rows;
}
