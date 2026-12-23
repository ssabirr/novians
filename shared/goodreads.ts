import { toIsbn13 } from "./isbn";
import type { ImportRow, Shelf } from "./types";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function toShelf(name: string): Shelf {
  if (name === "read") return "finished";
  if (name === "currently-reading") return "reading";
  if (/dnf|did-?not-?finish|abandon|stopped/i.test(name)) return "dnf";
  return "want";
}

const toDate = (s: string) => (/^\d{4}\/\d{2}\/\d{2}$/.test(s) ? s.replaceAll("/", "-") : null);
const toInt = (s: string) => (/^\d+$/.test(s) && Number(s) > 0 ? Number(s) : null);

/** Reads the CSV file that Goodreads produces under My Books > Import and export. */
export function parseGoodreads(text: string): ImportRow[] {
  const [header, ...rows] = parseCsv(text);
  if (!header?.includes("Title") || !header.includes("Exclusive Shelf")) {
    throw new Error("This doesn't look like a Goodreads export file.");
  }
  return rows.flatMap((cells) => {
    const get = (name: string) => (cells[header.indexOf(name)] ?? "").trim();
    // Goodreads wraps ISBNs as ="978..." so spreadsheets keep the digits.
    const isbn = (name: string) => toIsbn13(get(name).replace(/[="]/g, ""));
    const title = get("Title");
    if (!title) return [];
    const stars = toInt(get("My Rating"));
    // Newer exports can hold half stars such as 3.5.
    const rating = stars ?? (Number(get("My Rating")) || 0);
    return [{
      title,
      author: get("Author"),
      isbn13: isbn("ISBN13") ?? isbn("ISBN"),
      my_rating: rating > 0 && rating <= 5 ? Math.max(1, Math.round(rating * 2)) : null,
      web_rating: Number(get("Average Rating")) || null,
      page_count: toInt(get("Number of Pages")),
      year: toInt(get("Original Publication Year")) ?? toInt(get("Year Published")),
      shelf: toShelf(get("Exclusive Shelf")),
      added_at: toDate(get("Date Added")),
      finished_at: toDate(get("Date Read")),
      notes: get("My Review").replace(/<br\s*\/?>/gi, "\n"),
    }];
  });
}
