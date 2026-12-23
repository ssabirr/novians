import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { toIsbn13 } from "../shared/isbn";
import { SHELVES, type Book, type BookInfo, type ImportRow, type Shelf } from "../shared/types";
import { checkPassword, checkSession, createSession, SESSION_DAYS } from "./auth";
import type { Env } from "./env";
import { describe, lookupIsbn, searchBooks } from "./providers";

const COOKIE = "novians_session";
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60_000;

const app = new Hono<{ Bindings: Env }>().basePath("/api");

class BadInput extends Error {}

app.onError((err, c) => {
  if (err instanceof BadInput) return c.json({ error: err.message }, 400);
  console.error(err);
  return c.json({ error: "Something went wrong. Try again." }, 500);
});

app.use(async (c, next) => {
  c.header("cache-control", "no-store");
  if (c.req.method !== "GET") {
    // Only the app's own pages may change data.
    if (c.req.header("origin") !== new URL(c.req.url).origin) return c.json({ error: "Forbidden" }, 403);
  }
  if (c.req.path !== "/api/login" && !(await checkSession(c.env, getCookie(c, COOKIE)))) {
    return c.json({ error: "Please log in." }, 401);
  }
  await next();
});

// ---------- Login ----------

app.post("/login", async (c) => {
  if (!c.env.APP_PASSWORD || !c.env.SESSION_SECRET) {
    return c.json({ error: "Login has not been set up on the server yet." }, 503);
  }
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const since = Date.now() - FAILURE_WINDOW;
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?")
    .bind(ip, since).first<{ n: number }>();
  if ((row?.n ?? 0) >= MAX_FAILURES) return c.json({ error: "Too many tries. Wait 15 minutes." }, 429);

  const { password } = await c.req.json<{ password?: unknown }>();
  if (typeof password !== "string" || !(await checkPassword(c.env, password))) {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM login_failures WHERE at <= ?").bind(since),
      c.env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, Date.now()),
    ]);
    return c.json({ error: "That password isn't right." }, 401);
  }
  setCookie(c, COOKIE, await createSession(c.env), {
    path: "/", httpOnly: true, sameSite: "Strict",
    secure: new URL(c.req.url).protocol === "https:", maxAge: SESSION_DAYS * 86_400,
  });
  return c.json({ ok: true });
});

app.post("/logout", (c) => {
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

// ---------- Input checks ----------

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const textOrNull = (v: unknown, max: number) => text(v, max) || null;
const httpsOrNull = (v: unknown) => (typeof v === "string" && v.startsWith("https://") ? v.slice(0, 1000) : null);

function whole(v: unknown, min: number, max: number, name: string): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new BadInput(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return v;
}

function day(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new BadInput("That date isn't valid.");
  }
  return v;
}

function shelfOf(v: unknown): Shelf {
  if (!SHELVES.includes(v as Shelf)) throw new BadInput("Unknown shelf.");
  return v as Shelf;
}

const today = () => new Date().toISOString().slice(0, 10);

// ---------- Finding books ----------

function findOwned(db: D1Database, info: Pick<BookInfo, "isbn13" | "source" | "source_key">) {
  return db.prepare("SELECT * FROM books WHERE (isbn13 = ?1 AND ?1 IS NOT NULL) OR (source = ?2 AND source_key = ?3) LIMIT 1")
    .bind(info.isbn13, info.source, info.source_key).first<Book>();
}

app.get("/lookup/:isbn", async (c) => {
  const isbn = toIsbn13(c.req.param("isbn"));
  if (!isbn) return c.json({ error: "That isn't a book ISBN." }, 400);
  const owned = await c.env.DB.prepare("SELECT id FROM books WHERE isbn13 = ?").bind(isbn).first<{ id: string }>();
  if (owned) return c.json({ ownedId: owned.id, info: null });
  const info = await lookupIsbn(c.env, isbn);
  if (!info) return c.json({ error: "No match for this barcode. Try searching by title." }, 404);
  const same = await findOwned(c.env.DB, info);
  return c.json({ ownedId: same?.id ?? null, info });
});

app.get("/search", async (c) => {
  const q = text(c.req.query("q"), 200);
  return c.json(q ? await searchBooks(c.env, q) : []);
});

app.get("/describe", async (c) =>
  c.json({ description: await describe(c.req.query("source") ?? "", c.req.query("key") ?? "") }));

// ---------- Books ----------

app.get("/books", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM books ORDER BY updated_at DESC").all<Book>();
  return c.json(results);
});

app.get("/books/:id", async (c) => {
  const id = c.req.param("id");
  const book = await c.env.DB.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>();
  if (!book) return c.json({ error: "Book not found." }, 404);
  const quotes = await c.env.DB.prepare("SELECT id, book_id, text, page FROM quotes WHERE book_id = ? ORDER BY page IS NULL, page, created_at")
    .bind(id).all();
  return c.json({ book, quotes: quotes.results });
});

function insertBook(db: D1Database, b: Omit<Book, "id">, id: string) {
  return db.prepare(
    `INSERT INTO books (id, isbn13, source, source_key, source_url, title, subtitle, author, description, cover_url,
      page_count, year, web_rating, web_ratings_count, web_rating_source, shelf, my_rating, current_page, notes,
      added_at, started_at, finished_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, b.isbn13, b.source, b.source_key, b.source_url, b.title, b.subtitle, b.author, b.description, b.cover_url,
    b.page_count, b.year, b.web_rating, b.web_ratings_count, b.web_rating_source, b.shelf, b.my_rating, b.current_page,
    b.notes, b.added_at, b.started_at, b.finished_at, new Date().toISOString(),
  );
}

const ratingOrNull = (v: unknown) => (typeof v === "number" && v > 0 && v <= 5 ? v : null);

app.post("/books", async (c) => {
  const body = await c.req.json<{ info: Partial<BookInfo>; shelf: unknown; today?: unknown }>();
  const shelf = shelfOf(body.shelf);
  const now = day(body.today) ?? today();
  const i = body.info ?? {};
  const title = text(i.title, 500);
  if (!title) throw new BadInput("The book needs a title.");
  const pages = whole(i.page_count, 0, 100_000, "Pages") || null;
  const info: BookInfo = {
    isbn13: toIsbn13(text(i.isbn13, 20)),
    source: i.source === "hardcover" ? "hardcover" : "openlibrary",
    source_key: textOrNull(i.source_key, 100),
    source_url: httpsOrNull(i.source_url),
    title,
    subtitle: textOrNull(i.subtitle, 500),
    author: text(i.author, 500),
    description: textOrNull(i.description, 20_000),
    cover_url: httpsOrNull(i.cover_url),
    page_count: pages,
    year: whole(i.year, -5000, 3000, "Year"),
    web_rating: ratingOrNull(i.web_rating),
    web_ratings_count: whole(i.web_ratings_count, 0, 1e12, "Ratings"),
    web_rating_source: textOrNull(i.web_rating_source, 50),
  };
  const owned = await findOwned(c.env.DB, info);
  if (owned) return c.json({ id: owned.id });
  const id = crypto.randomUUID();
  await insertBook(c.env.DB, {
    ...info, shelf, my_rating: null, notes: "", added_at: now,
    current_page: shelf === "finished" ? (pages ?? 0) : 0,
    started_at: shelf === "reading" ? now : null,
    finished_at: shelf === "finished" ? now : null,
  }, id).run();
  return c.json({ id }, 201);
});

app.patch("/books/:id", async (c) => {
  const id = c.req.param("id");
  const book = await c.env.DB.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>();
  if (!book) return c.json({ error: "Book not found." }, 404);
  const p = await c.req.json<Record<string, unknown>>();
  const now = day(p.today) ?? today();

  if ("page_count" in p) book.page_count = whole(p.page_count, 1, 100_000, "Pages");
  if ("current_page" in p) book.current_page = whole(p.current_page, 0, 100_000, "Page") ?? 0;
  if (book.page_count) book.current_page = Math.min(book.current_page, book.page_count);
  if ("my_rating" in p) book.my_rating = whole(p.my_rating, 1, 10, "Rating");
  if ("notes" in p) book.notes = typeof p.notes === "string" ? p.notes.slice(0, 50_000) : "";
  if ("shelf" in p) {
    const next = shelfOf(p.shelf);
    if (next !== book.shelf) {
      // Starting a finished book again is a reread, so progress starts over.
      if (book.shelf === "finished") { book.current_page = 0; book.started_at = null; }
      if (next === "reading") book.started_at ??= now;
      if (next === "finished" && book.page_count) book.current_page = book.page_count;
      book.finished_at = next === "finished" ? now : null;
      book.shelf = next;
    }
  }
  if ("finished_at" in p && book.shelf === "finished") book.finished_at = day(p.finished_at);

  await c.env.DB.prepare(
    `UPDATE books SET shelf = ?, my_rating = ?, current_page = ?, page_count = ?, notes = ?, started_at = ?,
      finished_at = ?, updated_at = ? WHERE id = ?`,
  ).bind(book.shelf, book.my_rating, book.current_page, book.page_count, book.notes, book.started_at,
    book.finished_at, new Date().toISOString(), id).run();
  return c.json(book);
});

/** Fetches the summary, rating and cover again, leaving everything personal alone. */
app.post("/books/:id/refresh", async (c) => {
  const id = c.req.param("id");
  const book = await c.env.DB.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>();
  if (!book) return c.json({ error: "Book not found." }, 404);
  let info = book.isbn13 ? await lookupIsbn(c.env, book.isbn13) : null;
  if (!info && !book.isbn13) {
    const plain = book.title.replace(/\s*\(.*\)$/, "");
    info = (await searchBooks(c.env, `${plain} ${book.author}`))[0] ?? null;
    if (info && !info.title.toLowerCase().includes(plain.toLowerCase().split(":")[0]!)) info = null;
    if (info && !info.description && info.source_key) info.description = await describe(info.source, info.source_key);
  }
  if (!info) return c.json({ error: "No details found for this book." }, 404);
  await c.env.DB.prepare(
    `UPDATE books SET source = ?, source_key = ?, source_url = ?, description = COALESCE(?, description),
      cover_url = COALESCE(?, cover_url), page_count = COALESCE(page_count, ?), year = COALESCE(year, ?),
      web_rating_source = CASE WHEN ?8 IS NULL THEN web_rating_source ELSE ?9 END,
      web_ratings_count = CASE WHEN ?8 IS NULL THEN web_ratings_count ELSE ?10 END,
      web_rating = COALESCE(?8, web_rating) WHERE id = ?11`,
  ).bind(info.source, info.source_key, info.source_url, info.description, info.cover_url, info.page_count, info.year,
    info.web_rating, info.web_rating_source, info.web_ratings_count, id).run();
  return c.json(await c.env.DB.prepare("SELECT * FROM books WHERE id = ?").bind(id).first<Book>());
});

app.delete("/books/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM quotes WHERE book_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM books WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

// ---------- Quotes ----------

app.post("/books/:id/quotes", async (c) => {
  const body = await c.req.json<{ text?: unknown; page?: unknown }>();
  const quote = text(body.text, 5000);
  if (!quote) throw new BadInput("Write the quote first.");
  const page = whole(body.page, 1, 100_000, "Page");
  const bookId = c.req.param("id");
  const exists = await c.env.DB.prepare("SELECT 1 FROM books WHERE id = ?").bind(bookId).first();
  if (!exists) return c.json({ error: "Book not found." }, 404);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO quotes (id, book_id, text, page, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, bookId, quote, page, new Date().toISOString()).run();
  return c.json({ id, book_id: bookId, text: quote, page }, 201);
});

app.delete("/quotes/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM quotes WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---------- Goal, import, backup ----------

app.get("/goals", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT year, target FROM goals").all<{ year: number; target: number }>();
  return c.json(Object.fromEntries(results.map((g) => [g.year, g.target])));
});

app.put("/goals/:year", async (c) => {
  const year = whole(Number(c.req.param("year")), 1900, 3000, "Year");
  const target = whole((await c.req.json<{ target: unknown }>()).target, 1, 10_000, "Goal");
  if (!target) throw new BadInput("Enter a goal.");
  await c.env.DB.prepare("INSERT INTO goals (year, target) VALUES (?, ?) ON CONFLICT (year) DO UPDATE SET target = excluded.target")
    .bind(year, target).run();
  return c.json({ ok: true });
});

app.post("/import", async (c) => {
  const { rows } = await c.req.json<{ rows: ImportRow[] }>();
  if (!Array.isArray(rows) || rows.length > 100) throw new BadInput("Send up to 100 books at a time.");
  const nameKey = (title: string, author: string) => `${title}|${author}`.toLowerCase();
  const { results } = await c.env.DB.prepare("SELECT isbn13, title, author FROM books").all<Pick<Book, "isbn13" | "title" | "author">>();
  const isbns = new Set(results.map((b) => b.isbn13));
  const names = new Set(results.map((b) => nameKey(b.title, b.author)));

  const inserts: D1PreparedStatement[] = [];
  for (const r of rows) {
    const title = text(r.title, 500);
    const author = text(r.author, 500);
    const isbn13 = toIsbn13(text(r.isbn13, 20));
    if (!title || (isbn13 && isbns.has(isbn13)) || names.has(nameKey(title, author))) continue;
    if (isbn13) isbns.add(isbn13);
    names.add(nameKey(title, author));
    const shelf = shelfOf(r.shelf);
    const pages = whole(r.page_count, 1, 100_000, "Pages");
    const webRating = ratingOrNull(r.web_rating);
    inserts.push(insertBook(c.env.DB, {
      isbn13, source: "goodreads", source_key: null, source_url: null, title, subtitle: null, author,
      description: null,
      cover_url: isbn13 ? `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false` : null,
      page_count: pages, year: whole(r.year, -5000, 3000, "Year"),
      web_rating: webRating, web_ratings_count: null, web_rating_source: webRating ? "Goodreads" : null,
      shelf, my_rating: whole(r.my_rating, 1, 10, "Rating"),
      current_page: shelf === "finished" ? (pages ?? 0) : 0, notes: text(r.notes, 50_000),
      added_at: day(r.added_at) ?? today(), started_at: null,
      finished_at: shelf === "finished" ? day(r.finished_at) : null,
    }, crypto.randomUUID()));
  }
  if (inserts.length) await c.env.DB.batch(inserts);
  return c.json({ added: inserts.length, skipped: rows.length - inserts.length });
});

app.get("/export", async (c) => {
  const [books, quotes, goals] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT * FROM books ORDER BY added_at"),
    c.env.DB.prepare("SELECT * FROM quotes ORDER BY created_at"),
    c.env.DB.prepare("SELECT * FROM goals"),
  ]);
  c.header("content-disposition", 'attachment; filename="novians-backup.json"');
  return c.json({ books: books!.results, quotes: quotes!.results, goals: goals!.results });
});

export default app;
