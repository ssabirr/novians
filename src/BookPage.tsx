import { useEffect, useRef, useState, type FormEvent } from "react";
import { SHELF_NAMES, SHELVES, type Book, type BookInfo, type Quote, type Shelf } from "../shared/types";
import { api, ApiError, type BookChange } from "./api";
import { Cover, ErrorNote, go, Loading, message, Progress, StarPicker, WebRating } from "./ui";

const Back = () => (
  <button className="back" onClick={() => (history.length > 1 ? history.back() : go("/"))}>Back</button>
);

function Header({ info }: { info: BookInfo }) {
  return (
    <header className="book-head">
      <Cover book={info} size="l" />
      <div>
        <h1>{info.title}</h1>
        {info.subtitle && <p className="subtitle">{info.subtitle}</p>}
        <p>{info.author}</p>
        <p className="muted small">
          {[info.year, info.page_count && `${info.page_count} pages`].filter(Boolean).join(", ")}
        </p>
      </div>
    </header>
  );
}

function Summary({ info, loading }: { info: BookInfo; loading?: boolean }) {
  const [open, setOpen] = useState(false);
  const long = (info.description?.length ?? 0) > 420;
  return (
    <section>
      <h2>Summary</h2>
      {info.description ? (
        <>
          <p className={`summary ${long && !open ? "clamped" : ""}`}>{info.description}</p>
          {long && <button className="link" onClick={() => setOpen(!open)}>{open ? "Show less" : "Read more"}</button>}
        </>
      ) : <p className="muted">{loading ? "Looking for a summary..." : "No English summary found."}</p>}
    </section>
  );
}

function OutsideLinks({ info }: { info: BookInfo }) {
  const q = encodeURIComponent(info.isbn13 ?? `${info.title} ${info.author}`);
  return (
    <p className="links">
      <a href={`https://www.goodreads.com/search?q=${q}`} target="_blank" rel="noreferrer">Goodreads reviews</a>
      {info.source_url && (
        <a href={info.source_url} target="_blank" rel="noreferrer">
          {info.source === "hardcover" ? "Hardcover" : "Open Library"} page
        </a>
      )}
    </p>
  );
}

// ---------- A book that isn't on a shelf yet ----------

export function Preview({ isbn }: { isbn?: string }) {
  const [info, setInfo] = useState<BookInfo>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingText, setLoadingText] = useState(false);

  useEffect(() => {
    let live = true;
    setError(""); setInfo(undefined);
    if (isbn) {
      api.lookup(isbn).then(({ ownedId, info: found }) => {
        if (!live) return;
        if (ownedId) location.replace(`#/book/${ownedId}`);
        else setInfo(found!);
      }, (e) => live && setError(message(e)));
    } else {
      const stored = JSON.parse(sessionStorage.getItem("preview") ?? "null") as BookInfo | null;
      if (!stored) { go("/add"); return; }
      setInfo(stored);
      if (!stored.description) {
        setLoadingText(true);
        api.describe(stored)
          .then(({ description }) => live && setInfo({ ...stored, description }), () => {})
          .finally(() => live && setLoadingText(false));
      }
    }
    return () => { live = false; };
  }, [isbn]);

  async function add(shelf: Shelf) {
    setBusy(true); setError("");
    try { location.replace(`#/book/${(await api.add(info!, shelf)).id}`); }
    catch (e) { setError(message(e)); setBusy(false); }
  }

  return (
    <main>
      <Back />
      {error && <ErrorNote>{error}</ErrorNote>}
      {error && !info && <a className="button" href="#/add">Search by title</a>}
      {!info && !error && <Loading label="Looking up the book" />}
      {info && (
        <>
          <Header info={info} />
          <WebRating info={info} />
          <div className="add-buttons">
            <button className="button" disabled={busy} onClick={() => add("want")}>Want to Read</button>
            <button className="button quiet" disabled={busy} onClick={() => add("reading")}>Start reading</button>
            <button className="button quiet" disabled={busy} onClick={() => add("finished")}>Already read</button>
          </div>
          <Summary info={info} loading={loadingText} />
          <OutsideLinks info={info} />
        </>
      )}
    </main>
  );
}

// ---------- A book on a shelf ----------

function ProgressEditor({ book, change }: { book: Book; change: (c: BookChange) => Promise<boolean> }) {
  const [page, setPage] = useState(String(book.current_page));
  const [total, setTotal] = useState(String(book.page_count ?? ""));
  useEffect(() => { setPage(String(book.current_page)); setTotal(String(book.page_count ?? "")); }, [book.current_page, book.page_count]);
  const dirty = page !== String(book.current_page) || total !== String(book.page_count ?? "");

  function save(e: FormEvent) {
    e.preventDefault();
    change({ current_page: Number(page) || 0, page_count: Number(total) || null });
  }
  return (
    <section>
      <h2>Progress</h2>
      {book.page_count ? <Progress page={book.current_page} total={book.page_count} /> : null}
      <form className="pages" onSubmit={save}>
        <label>Page <input inputMode="numeric" pattern="[0-9]*" value={page} onFocus={(e) => e.target.select()} onChange={(e) => setPage(e.target.value)} /></label>
        <label>of <input inputMode="numeric" pattern="[0-9]*" value={total} aria-label="Total pages" onChange={(e) => setTotal(e.target.value)} /></label>
        <button className="button" disabled={!dirty}>Save</button>
      </form>
      <button className="button quiet" onClick={() => change({ shelf: "finished" })}>I finished it</button>
    </section>
  );
}

function Notes({ book, change }: { book: Book; change: (c: BookChange) => Promise<boolean> }) {
  const [text, setText] = useState(book.notes);
  const [state, setState] = useState<"" | "Saving..." | "Saved" | "Not saved yet">("");
  const latest = useRef({ text, saved: book.notes, change });
  latest.current.text = text;
  latest.current.change = change;

  async function save() {
    const l = latest.current;
    if (l.text === l.saved) return;
    const sending = l.text;
    setState("Saving...");
    const ok = await l.change({ notes: sending });
    if (ok) l.saved = sending;
    setState(ok ? "Saved" : "Not saved yet");
  }
  // Save shortly after typing stops, and when leaving the page.
  useEffect(() => { const t = setTimeout(save, 900); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", hide);
    return () => { document.removeEventListener("visibilitychange", hide); save(); };
  }, []);

  return (
    <section>
      <h2>Notes <span className="muted small" role="status">{state}</span></h2>
      <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} onBlur={save}
        placeholder="What did you think?" aria-label="Notes" />
    </section>
  );
}

function Quotes({ bookId, quotes, setQuotes }: { bookId: string; quotes: Quote[]; setQuotes: (q: Quote[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [page, setPage] = useState("");
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault(); setError("");
    try {
      const quote = await api.addQuote(bookId, text, Number(page) || null);
      setQuotes([...quotes, quote].sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || 0));
      setText(""); setPage(""); setAdding(false);
    } catch (err) { setError(message(err)); }
  }
  async function remove(q: Quote) {
    if (!confirm("Delete this quote?")) return;
    try { await api.removeQuote(q.id); setQuotes(quotes.filter((x) => x.id !== q.id)); }
    catch (err) { setError(message(err)); }
  }
  return (
    <section>
      <h2>Quotes</h2>
      {error && <ErrorNote>{error}</ErrorNote>}
      {quotes.map((q) => (
        <blockquote key={q.id}>
          <p>{q.text}</p>
          <footer className="muted small">
            {q.page ? `Page ${q.page}` : ""} <button className="link" onClick={() => remove(q)}>Delete</button>
          </footer>
        </blockquote>
      ))}
      {adding ? (
        <form onSubmit={save} className="quote-form">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Quote" placeholder="Type the quote" required autoFocus />
          <div className="row">
            <label>Page <input inputMode="numeric" pattern="[0-9]*" value={page} onChange={(e) => setPage(e.target.value)} /></label>
            <button className="button">Save quote</button>
            <button type="button" className="link" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      ) : <button className="button quiet" onClick={() => setAdding(true)}>Add a quote</button>}
    </section>
  );
}

export function BookPage({ id }: { id: string }) {
  const [book, setBook] = useState<Book>();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  async function refresh(quietly = false) {
    setRefreshing(true); setError("");
    try { setBook(await api.refresh(id)); }
    catch (e) { if (!quietly) setError(message(e)); }
    setRefreshing(false);
  }

  useEffect(() => {
    let live = true;
    api.book(id).then((r) => {
      if (!live) return;
      setBook(r.book); setQuotes(r.quotes);
      // Goodreads exports have no summaries, so fetch one the first time.
      if (r.book.source === "goodreads") refresh(true);
    }, (e) => live && setError(e instanceof ApiError && e.status === 404 ? "This book is no longer in your library." : message(e)));
    return () => { live = false; };
  }, [id]);

  async function change(c: BookChange): Promise<boolean> {
    setError("");
    try { setBook(await api.update(id, c)); return true; }
    catch (e) { setError(message(e)); return false; }
  }
  async function remove() {
    if (!confirm("Remove this book, with its rating, notes and quotes?")) return;
    try { await api.remove(id); go("/"); } catch (e) { setError(message(e)); }
  }

  if (!book) return <main><Back />{error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</main>;
  return (
    <main>
      <Back />
      <Header info={book} />
      <WebRating info={book} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <section className="mine">
        <label className="field">Shelf
          <select value={book.shelf} onChange={(e) => change({ shelf: e.target.value as Shelf })}>
            {SHELVES.map((s) => <option key={s} value={s}>{SHELF_NAMES[s]}</option>)}
          </select>
        </label>
        <div className="field">Your rating
          <StarPicker value={book.my_rating} onChange={(v) => change({ my_rating: v })} />
        </div>
        {book.shelf === "finished" && (
          <label className="field">Finished on
            <input type="date" value={book.finished_at ?? ""} onChange={(e) => change({ finished_at: e.target.value || null })} />
          </label>
        )}
      </section>
      {book.shelf === "reading" && <ProgressEditor book={book} change={change} />}
      <Summary info={book} loading={refreshing} />
      <Notes key={book.id} book={book} change={change} />
      <Quotes bookId={id} quotes={quotes} setQuotes={setQuotes} />
      <OutsideLinks info={book} />
      <div className="row foot">
        <button className="link" disabled={refreshing} onClick={() => refresh()}>{refreshing ? "Updating..." : "Update book details"}</button>
        <button className="link danger" onClick={remove}>Remove book</button>
      </div>
    </main>
  );
}
