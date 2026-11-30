import { expect, test } from "@jest/globals";
import { createRenderer, fitColumnWidths, formatTable, type TableColumn } from "../render.js";

interface Row {
  id: string;
  name?: string;
  status: string;
}
const COLUMNS: TableColumn<Row>[] = [
  { header: "id", value: (r) => r.id },
  { header: "name", value: (r) => r.name },
  { header: "status", value: (r) => r.status },
];
const ROWS: Row[] = [
  { id: "amzn1.alexa.endpoint.0000000000000000000000", name: "Kitchen light", status: "online" },
  { id: "short", status: "offline" },
];

test("formatTable aligns a header row and rows, with - for empty cells and no trailing spaces", () => {
  const id = ROWS[0]!.id;
  const line = (a: string, b: string, c: string) =>
    `${a.padEnd(id.length)}  ${b.padEnd("Kitchen light".length)}  ${c}`;
  expect(formatTable(COLUMNS, ROWS)).toBe(
    [
      line("id", "name", "status"),
      line(id, "Kitchen light", "online"),
      line("short", "-", "offline"),
    ].join("\n"),
  );
});

test("formatTable truncates the widest columns with an ellipsis to fit the width", () => {
  const lines = formatTable(COLUMNS, ROWS, { width: 40 }).split("\n");
  expect(lines.every((l) => l.length <= 40)).toBe(true);
  expect(lines[1]).toContain("\u2026");
  expect(lines[1]).toContain("online");
  expect(lines[0]).toContain("status");
});

test("formatTable --wide ignores the width and keeps full values", () => {
  const out = formatTable(COLUMNS, ROWS, { width: 20, wide: true });
  expect(out).toContain("amzn1.alexa.endpoint.0000000000000000000000");
  expect(out).not.toContain("\u2026");
});

test("formatTable has no escape codes unless color is on, then only the header is bold", () => {
  expect(formatTable(COLUMNS, ROWS)).not.toContain("\u001b");
  const colored = formatTable(COLUMNS, ROWS, { color: true }).split("\n");
  expect(colored[0]).toContain("\u001b[1m");
  expect(colored[1]).not.toContain("\u001b");
});

test("fitColumnWidths never shrinks below the header or the minimum", () => {
  expect(fitColumnWidths([50, 10, 6], [2, 4, 6], 30)).toEqual([10, 10, 6]);
  expect(fitColumnWidths([50, 10, 6], [2, 4, 6], 5)).toEqual([6, 6, 6]);
});

test("renderer.table prints in human mode only", () => {
  const out: string[] = [];
  createRenderer({ json: true, write: (t) => void out.push(t) }).table(COLUMNS, ROWS);
  expect(out).toEqual([]);
  createRenderer({ json: false, write: (t) => void out.push(t) }).table(COLUMNS, ROWS);
  expect(out.join("")).toContain("Kitchen light");
});
