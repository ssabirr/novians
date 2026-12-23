import { useEffect, useState, type FormEvent } from "react";
import { parseGoodreads } from "../shared/goodreads";
import type { Book } from "../shared/types";
import { api } from "./api";
import { ErrorNote, Loading, message, Progress } from "./ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Goal({ year, done, target, save }: { year: number; done: number; target?: number; save: (n: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(target ?? 12));
  function submit(e: FormEvent) { e.preventDefault(); if (Number(value) > 0) { save(Number(value)); setEditing(false); } }
  if (editing || !target) {
    return (
      <form className="goal row" onSubmit={submit}>
        <label>Books to read in {year} <input inputMode="numeric" pattern="[0-9]*" value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <button className="button">Set goal</button>
      </form>
    );
  }
  return (
    <div className="goal">
      <p><strong className="hero">{done}</strong> of {target} books in {year}</p>
      <Progress page={done} total={target} />
      <button className="link" onClick={() => setEditing(true)}>Change goal</button>
    </div>
  );
}

function Months({ books }: { books: Book[] }) {
  const counts = MONTHS.map((_, i) => books.filter((b) => Number(b.finished_at!.slice(5, 7)) === i + 1).length);
  const max = Math.max(1, ...counts);
  return (
    <section>
      <h2>Books finished each month</h2>
      <ol className="months">
        {counts.map((n, i) => (
          <li key={i} aria-label={`${MONTHS[i]}: ${n}`} title={`${MONTHS[i]}: ${n}`}>
            <span className="count">{n || ""}</span>
            <span className="bar" style={{ height: `${(n / max) * 96}px` }} />
            <span className="muted">{MONTHS[i]![0]}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Import({ done }: { done: () => void }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError("");
    let added = 0, skipped = 0;
    try {
      const rows = parseGoodreads(await file.text());
      for (let i = 0; i < rows.length; i += 50) {
        setStatus(`Importing ${Math.min(i + 50, rows.length)} of ${rows.length}...`);
        const r = await api.importRows(rows.slice(i, i + 50));
        added += r.added; skipped += r.skipped;
      }
      setStatus(`Added ${added} books.${skipped ? ` Skipped ${skipped} already in your library.` : ""}`);
    } catch (e) {
      setStatus(added ? `Added ${added} books before it stopped. You can safely import the file again.` : "");
      setError(message(e));
    }
    setBusy(false);
    done();
  }
  return (
    <section>
      <h2>Import from Goodreads</h2>
      <p className="muted">On the Goodreads website, open My Books, then Import and export, and choose Export Library. Then pick that file here.</p>
      <label className={`button quiet ${busy ? "off" : ""}`}>Choose file
        <input type="file" accept=".csv,text/csv" className="visually-hidden" disabled={busy}
          onChange={(e) => { run(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {status && <p role="status">{status}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </section>
  );
}

export default function Stats({ signOut }: { signOut: () => void }) {
  const thisYear = new Date().getFullYear();
  const [books, setBooks] = useState<Book[]>();
  const [goals, setGoals] = useState<Record<string, number>>({});
  const [year, setYear] = useState(thisYear);
  const [error, setError] = useState("");

  const load = () => Promise.all([api.books(), api.goals()])
    .then(([b, g]) => { setBooks(b); setGoals(g); }, (e) => setError(message(e)));
  useEffect(() => { load(); }, []);

  if (!books) return <main><h1>Stats</h1>{error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</main>;

  const finished = books.filter((b) => b.shelf === "finished" && b.finished_at);
  const years = [...new Set([thisYear, ...finished.map((b) => Number(b.finished_at!.slice(0, 4)))])].sort((a, b) => b - a);
  const inYear = finished.filter((b) => b.finished_at!.startsWith(String(year)));
  const rated = inYear.filter((b) => b.my_rating);
  const pages = inYear.reduce((sum, b) => sum + (b.page_count ?? 0), 0);

  async function saveGoal(n: number) {
    try { await api.setGoal(year, n); setGoals({ ...goals, [year]: n }); setError(""); } catch (e) { setError(message(e)); }
  }
  async function logout() { await api.logout().catch(() => {}); signOut(); }

  return (
    <main>
      <div className="title-row">
        <h1>Stats</h1>
        {years.length > 1 && (
          <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Goal key={`${year}-${goals[year]}`} year={year} done={inYear.length} target={goals[year]} save={saveGoal} />
      <dl className="tiles">
        <div><dt>Pages read</dt><dd>{pages.toLocaleString()}</dd></div>
        <div><dt>Average rating</dt><dd>{rated.length ? (rated.reduce((s, b) => s + b.my_rating!, 0) / rated.length / 2).toFixed(1) : "None yet"}</dd></div>
      </dl>
      <Months books={inYear} />
      <Import done={load} />
      <section>
        <h2>Your data</h2>
        <div className="row">
          <a className="button quiet" href="/api/export" download="novians-backup.json">Download a backup</a>
          <button className="button quiet" onClick={logout}>Log out</button>
        </div>
      </section>
    </main>
  );
}
