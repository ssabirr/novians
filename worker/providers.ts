import { toIsbn13 } from "../shared/isbn";
import type { BookInfo } from "../shared/types";
import type { Env } from "./env";

const TIMEOUT = 8000;
const hasLatin = (s: string) => /[a-z]/i.test(s);

export function plainText(s: string | null | undefined): string | null {
  if (!s) return null;
  const text = s
    .replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    // Markdown links and emphasis
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/(\*{1,3})(?=\S)([^*]+?)(?<=\S)\1/g, "$2").replace(/\*{2,}/g, "")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim();
  return text || null;
}

/** Open Library summaries come in any language, so keep only the English ones. */
export function looksEnglish(text: string): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const common = words.filter((w) => /^(the|and|of|a|an|to|in|is|his|her|with|that|for|by)$/.test(w));
  return words.length > 0 && common.length / words.length > 0.12;
}

// ---------- Hardcover ----------

interface HcBook {
  id: number;
  slug: string | null;
  title: string;
  subtitle: string | null;
  description: string | null;
  rating: number | null;
  ratings_count: number | null;
  pages: number | null;
  release_year: number | null;
  image: { url: string | null } | null;
  contributions: { contribution: string | null; author: { name: string } | null }[];
}
interface HcEdition {
  title: string | null;
  pages: number | null;
  image: { url: string | null } | null;
  book: HcBook | null;
}

const HC_BOOK = `id slug title subtitle description rating ratings_count pages release_year
  image { url } contributions { contribution author { name } }`;

async function hardcover<T>(env: Env, query: string, variables: object): Promise<T> {
  const token = env.HARDCOVER_TOKEN!.replace(/^Bearer\s+/i, "").trim();
  const res = await fetch("https://api.hardcover.app/v1/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`Hardcover answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json<{ data?: T; errors?: { message: string }[] }>();
  if (!json.data) throw new Error(`Hardcover: ${json.errors?.[0]?.message ?? "no data"}`);
  return json.data;
}

function fromHardcover(b: HcBook, isbn13: string | null, edition?: HcEdition): BookInfo {
  const authors = b.contributions.filter((c) => !c.contribution || c.contribution === "Author");
  return {
    isbn13,
    source: "hardcover",
    source_key: String(b.id),
    source_url: b.slug ? `https://hardcover.app/books/${b.slug}` : null,
    title: edition?.title || b.title,
    subtitle: b.subtitle,
    author: (authors.length ? authors : b.contributions).flatMap((c) => c.author?.name ?? []).join(", "),
    description: plainText(b.description),
    cover_url: edition?.image?.url ?? b.image?.url ?? null,
    page_count: edition?.pages ?? b.pages,
    year: b.release_year,
    web_rating: b.ratings_count ? b.rating : null,
    web_ratings_count: b.ratings_count,
    web_rating_source: "Hardcover",
  };
}

async function hardcoverIsbn(env: Env, isbn: string): Promise<BookInfo | null> {
  const data = await hardcover<{ editions: HcEdition[] }>(
    env,
    `query ($isbn: String!) { editions(where: { isbn_13: { _eq: $isbn } }, limit: 1) {
      title pages image { url } book { ${HC_BOOK} } } }`,
    { isbn },
  );
  const e = data.editions[0];
  return e?.book ? fromHardcover(e.book, isbn, e) : null;
}

async function hardcoverSearch(env: Env, q: string): Promise<BookInfo[]> {
  const found = await hardcover<{ search: { ids: (string | number)[] } }>(
    env,
    `query ($q: String!) { search(query: $q, query_type: "Book", per_page: 12) { ids } }`,
    { q },
  );
  const ids = found.search.ids.map(Number);
  if (!ids.length) return [];
  const data = await hardcover<{ books: HcBook[] }>(
    env,
    `query ($ids: [Int!]!) { books(where: { id: { _in: $ids } }) { ${HC_BOOK} } }`,
    { ids },
  );
  return data.books.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map((b) => fromHardcover(b, null));
}

// ---------- Open Library ----------

interface OlDoc {
  key: string;
  title: string;
  author_name?: string[];
  author_alternative_name?: string[];
  first_publish_year?: number;
  number_of_pages_median?: number;
  ratings_average?: number;
  ratings_count?: number;
  cover_i?: number;
  editions?: { docs: { key: string; title: string; cover_i?: number; isbn?: string[] }[] };
}

const OL_FIELDS =
  "key,title,author_name,author_alternative_name,first_publish_year,number_of_pages_median,ratings_average,ratings_count,cover_i," +
  "editions,editions.key,editions.title,editions.cover_i,editions.isbn";

async function openLibrary<T>(path: string): Promise<T | null> {
  const res = await fetch(`https://openlibrary.org${path}`, {
    headers: { "user-agent": "personal-book-tracker/1.0" },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  return res.json<T>();
}

/** Prefers a name in Latin letters, e.g. "Mieko Kawakami" over its Japanese spelling. */
export function readableAuthor(names: string[] = [], alternatives: string[] = []): string {
  if (!names.length || names.some(hasLatin)) return names.slice(0, 3).join(", ");
  const full = alternatives.filter((n) => hasLatin(n) && n.includes(" "));
  // Catalogues also list "Kawakami Mieko". "Kawakami, Mieko" tells us which part is the surname.
  const inverted = full.find((n) => n.includes(","));
  if (inverted) return inverted.split(",").map((p) => p.trim()).reverse().join(" ");
  return full[0] ?? names[0]!;
}

function fromOpenLibrary(d: OlDoc, isbn13: string | null): BookInfo {
  const ed = d.editions?.docs[0];
  const cover = ed?.cover_i ?? d.cover_i;
  return {
    isbn13: isbn13 ?? ed?.isbn?.map(toIsbn13).find(Boolean) ?? null,
    source: "openlibrary",
    source_key: d.key,
    source_url: `https://openlibrary.org${d.key}`,
    title: ed?.title ?? d.title,
    subtitle: null,
    author: readableAuthor(d.author_name, d.author_alternative_name),
    description: null,
    cover_url: cover ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : null,
    page_count: d.number_of_pages_median ?? null,
    year: d.first_publish_year ?? null,
    web_rating: d.ratings_count ? (d.ratings_average ?? null) : null,
    web_ratings_count: d.ratings_count ?? null,
    web_rating_source: "Open Library",
  };
}

type OlText = string | { value: string } | undefined;

async function openLibraryDescription(workKey: string): Promise<string | null> {
  if (!/^\/works\/OL\d+W$/.test(workKey)) return null;
  const work = await openLibrary<{ description?: OlText }>(`${workKey}.json`);
  const text = plainText(typeof work?.description === "string" ? work.description : work?.description?.value);
  return text && looksEnglish(text) ? text : null;
}

async function openLibraryIsbn(isbn: string): Promise<BookInfo | null> {
  const [found, edition] = await Promise.all([
    openLibrary<{ docs: OlDoc[] }>(`/search.json?q=isbn:${isbn}&fields=${OL_FIELDS}&limit=1`),
    openLibrary<{ number_of_pages?: number; description?: OlText }>(`/isbn/${isbn}.json`).catch(() => null),
  ]);
  const doc = found?.docs[0];
  if (!doc) return null;
  const info = fromOpenLibrary(doc, isbn);
  info.page_count = edition?.number_of_pages ?? info.page_count;
  info.description = await openLibraryDescription(doc.key).catch(() => null);
  return info;
}

async function openLibrarySearch(q: string): Promise<BookInfo[]> {
  const found = await openLibrary<{ docs: OlDoc[] }>(
    `/search.json?q=${encodeURIComponent(q)}&fields=${OL_FIELDS}&limit=12&lang=en`,
  );
  return found?.docs.map((d) => fromOpenLibrary(d, null)) ?? [];
}

// ---------- Combined ----------

/** Uses Hardcover first. Open Library covers for it and fills in blanks. */
export async function lookupIsbn(env: Env, isbn: string): Promise<BookInfo | null> {
  let primary: BookInfo | null = null;
  if (env.HARDCOVER_TOKEN) {
    primary = await hardcoverIsbn(env, isbn).catch((e) => (console.error(String(e)), null));
    if (primary?.description && primary.cover_url && primary.page_count) return primary;
  }
  if (!primary) return openLibraryIsbn(isbn);
  const backup = await openLibraryIsbn(isbn).catch(() => null);
  return {
    ...primary,
    description: primary.description ?? backup?.description ?? null,
    cover_url: primary.cover_url ?? backup?.cover_url ?? null,
    page_count: primary.page_count ?? backup?.page_count ?? null,
  };
}

export async function searchBooks(env: Env, q: string): Promise<BookInfo[]> {
  if (env.HARDCOVER_TOKEN) {
    const found = await hardcoverSearch(env, q).catch((e) => (console.error(String(e)), []));
    if (found.length) return found;
  }
  return openLibrarySearch(q);
}

/** Search results from Open Library arrive without a summary. This fetches it. */
export async function describe(source: string, key: string): Promise<string | null> {
  return source === "openlibrary" ? openLibraryDescription(key) : null;
}
