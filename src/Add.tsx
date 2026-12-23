import { lazy, Suspense, useState, type FormEvent } from "react";
import { toIsbn13 } from "../shared/isbn";
import type { BookInfo } from "../shared/types";
import { api } from "./api";
import { Cover, ErrorNote, go, Loading, message } from "./ui";

const Scanner = lazy(() => import("./Scanner"));

export default function Add() {
  const saved = JSON.parse(sessionStorage.getItem("search") ?? "null") as { q: string; results: BookInfo[] } | null;
  const [scanning, setScanning] = useState(false);
  const [q, setQ] = useState(saved?.q ?? "");
  const [results, setResults] = useState<BookInfo[] | null>(saved?.results ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    const isbn = toIsbn13(query);
    if (isbn) return go(`/isbn/${isbn}`);
    setBusy(true); setError(""); setScanning(false);
    try {
      const found = await api.search(query);
      setResults(found);
      sessionStorage.setItem("search", JSON.stringify({ q: query, results: found }));
    } catch (err) { setError(message(err)); }
    setBusy(false);
  }

  function open(info: BookInfo) {
    sessionStorage.setItem("preview", JSON.stringify(info));
    go("/preview");
  }

  return (
    <main>
      <h1>Add a book</h1>
      {scanning ? (
        <Suspense fallback={<Loading label="Starting the camera" />}>
          <Scanner onFound={(isbn) => go(`/isbn/${isbn}`)} />
          <button className="button quiet" onClick={() => setScanning(false)}>Cancel</button>
        </Suspense>
      ) : (
        <button className="button big" onClick={() => setScanning(true)}>Scan a barcode</button>
      )}
      <form className="search" role="search" onSubmit={submit}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
          placeholder="Title, author or ISBN" aria-label="Title, author or ISBN" autoCorrect="off" />
        <button className="button" disabled={busy}>Search</button>
      </form>
      {error && <ErrorNote>{error}</ErrorNote>}
      {busy && <Loading label="Searching" />}
      {!busy && results?.length === 0 && <p className="muted pad">No books found. Check the spelling or try the author's name.</p>}
      {!busy && results && (
        <ul className="results">
          {results.map((r) => (
            <li key={`${r.source}${r.source_key}`}>
              <button onClick={() => open(r)}>
                <Cover book={r} size="s" />
                <span>
                  <strong>{r.title}</strong>
                  <span className="muted">{r.author}</span>
                  <span className="muted small">
                    {[r.year, r.web_rating && `${r.web_rating.toFixed(1)} out of 5`].filter(Boolean).join(", ")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
