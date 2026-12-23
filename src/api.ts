import type { Book, BookInfo, ImportRow, Quote, Shelf } from "../shared/types";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't connect. Check your internet.", 0);
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/login") window.dispatchEvent(new Event("signed-out"));
  if (!res.ok) throw new ApiError(json.error ?? "Something went wrong. Try again.", res.status);
  return json as T;
}

/** The date on this phone, which can differ from the server's. */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type BookChange = Partial<
  Pick<Book, "shelf" | "my_rating" | "current_page" | "page_count" | "notes" | "finished_at">
>;

export const api = {
  login: (password: string) => call("POST", "/login", { password }),
  logout: () => call("POST", "/logout", {}),
  books: () => call<Book[]>("GET", "/books"),
  book: (id: string) => call<{ book: Book; quotes: Quote[] }>("GET", `/books/${id}`),
  lookup: (isbn: string) => call<{ ownedId: string | null; info: BookInfo | null }>("GET", `/lookup/${isbn}`),
  search: (q: string) => call<BookInfo[]>("GET", `/search?q=${encodeURIComponent(q)}`),
  describe: (i: BookInfo) =>
    call<{ description: string | null }>("GET", `/describe?source=${i.source}&key=${encodeURIComponent(i.source_key ?? "")}`),
  add: (info: BookInfo, shelf: Shelf) => call<{ id: string }>("POST", "/books", { info, shelf, today: localToday() }),
  update: (id: string, change: BookChange) => call<Book>("PATCH", `/books/${id}`, { ...change, today: localToday() }),
  refresh: (id: string) => call<Book>("POST", `/books/${id}/refresh`, {}),
  remove: (id: string) => call("DELETE", `/books/${id}`),
  addQuote: (id: string, text: string, page: number | null) => call<Quote>("POST", `/books/${id}/quotes`, { text, page }),
  removeQuote: (id: string) => call("DELETE", `/quotes/${id}`),
  goals: () => call<Record<string, number>>("GET", "/goals"),
  setGoal: (year: number, target: number) => call("PUT", `/goals/${year}`, { target }),
  importRows: (rows: ImportRow[]) => call<{ added: number; skipped: number }>("POST", "/import", { rows }),
};
