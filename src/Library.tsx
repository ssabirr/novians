import { useEffect, useState } from "react";
import { SHELF_NAMES, SHELVES, type Book, type Shelf } from "../shared/types";
import { api } from "./api";
import { Cover, ErrorNote, go, Loading, message, Progress, Stars } from "./ui";

type Sort = "recent" | "title" | "author" | "rating";
const SORTS: Record<Sort, (a: Book, b: Book) => number> = {
  recent: (a, b) => (b.finished_at ?? b.added_at).localeCompare(a.finished_at ?? a.added_at),
  title: (a, b) => a.title.localeCompare(b.title),
  author: (a, b) => a.author.localeCompare(b.author),
  rating: (a, b) => (b.my_rating ?? 0) - (a.my_rating ?? 0),
};

function saved<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const v = sessionStorage.getItem(key) as T;
  return allowed.includes(v) ? v : fallback;
}

export default function Library() {
  const [books, setBooks] = useState<Book[]>();
  const [error, setError] = useState("");
  const [shelf, setShelf] = useState<Shelf>(() => saved("shelf", SHELVES.filter((s) => s !== "reading"), "want"));
  const [sort, setSort] = useState<Sort>(() => saved("sort", Object.keys(SORTS) as Sort[], "recent"));

  useEffect(() => { api.books().then(setBooks, (e) => setError(message(e))); }, []);
  useEffect(() => { sessionStorage.setItem("shelf", shelf); sessionStorage.setItem("sort", sort); }, [shelf, sort]);

  if (error) return <main><ErrorNote>{error}</ErrorNote></main>;
  if (!books) return <main><Loading /></main>;

  const reading = books.filter((b) => b.shelf === "reading");
  const shown = books.filter((b) => b.shelf === shelf).sort(SORTS[sort]);

  if (!books.length) {
    return (
      <main>
        <h1>Library</h1>
        <div className="empty">
          <h2>Your shelves are empty</h2>
          <p>Scan the barcode on a book near you, or bring your shelves over from Goodreads.</p>
          <a className="button" href="#/add">Add a book</a>
          <a className="button quiet" href="#/stats">Import from Goodreads</a>
        </div>
      </main>
    );
  }

  return (
    <main>
      <h1>Library</h1>
      {reading.length > 0 && (
        <section aria-label="Reading now" className="now">
          {reading.map((b) => (
            <a key={b.id} className="now-row" href={`#/book/${b.id}`}>
              <Cover book={b} size="m" />
              <div>
                <h2>{b.title}</h2>
                <p className="muted">{b.author}</p>
                {b.page_count ? (
                  <>
                    <Progress page={b.current_page} total={b.page_count} />
                    <p className="muted small">Page {b.current_page} of {b.page_count}</p>
                  </>
                ) : <p className="muted small">Page {b.current_page}</p>}
              </div>
            </a>
          ))}
        </section>
      )}
      <div className="tabs" role="group" aria-label="Shelf">
        {SHELVES.filter((s) => s !== "reading").map((s) => (
          <button key={s} aria-pressed={s === shelf} onClick={() => setShelf(s)}>
            {SHELF_NAMES[s]} <span>{books.filter((b) => b.shelf === s).length}</span>
          </button>
        ))}
      </div>
      {shown.length > 1 && (
        <label className="sort">Sort by{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">Most recent</option>
            <option value="title">Title</option>
            <option value="author">Author</option>
            <option value="rating">Your rating</option>
          </select>
        </label>
      )}
      {shown.length === 0 && <p className="muted pad">Nothing on this shelf yet.</p>}
      <div className="grid">
        {shown.map((b) => (
          <button key={b.id} className="tile" onClick={() => go(`/book/${b.id}`)}>
            <Cover book={b} size="m" />
            <span className="tile-title">{b.title}</span>
            <span className="muted small">{b.author}</span>
            {b.my_rating && <Stars value={b.my_rating / 2} />}
          </button>
        ))}
      </div>
    </main>
  );
}
