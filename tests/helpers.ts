import { readFileSync } from "fs";
import path from "path";
import { parseCsv } from "../src/lib/csv";
import { decodeText, normaliseLayout } from "../src/lib/layout";
import { suggestAll } from "../src/lib/suggest";

export const SAMPLES = path.join(__dirname, "..", "public", "samples");
export const FIXTURES = path.join(__dirname, "fixtures");

/** The same steps the importer runs: decode → straighten the layout → profile → detect. */
export function load(dir: string, file: string) {
  const layout = normaliseLayout(decodeText(readFileSync(path.join(dir, file))));
  const csv = parseCsv(layout.text);
  return { layout, csv, ...suggestAll(csv, file, layout.hint) };
}
