import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import Add from "./Add";
import { api, ApiError } from "./api";
import { BookPage, Preview } from "./BookPage";
import Library from "./Library";
import Stats from "./Stats";
import "./styles.css";
import { ErrorNote, Loading, message } from "./ui";

function Login({ done }: { done: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await api.login(password); done(); } catch (err) { setError(message(err)); setBusy(false); }
  }
  return (
    <main className="login">
      <img src="/icon-180.png" alt="" width="72" height="72" />
      <h1>Novians</h1>
      <form onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" value="novians" readOnly hidden />
        <input type="password" autoComplete="current-password" placeholder="Password" aria-label="Password"
          value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button className="button" disabled={busy}>Log in</button>
      </form>
      {error && <ErrorNote>{error}</ErrorNote>}
    </main>
  );
}

const ICONS = {
  library: "M4 4h4v16H4zM10 7h4v13h-4zM16 4h4v16h-4z",
  add: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9v6M12 9v6M16 9v6",
  stats: "M5 20v-7M12 20V4M19 20v-11",
};
const NavLink = ({ to, icon, label, active }: { to: string; icon: keyof typeof ICONS; label: string; active: boolean }) => (
  <a href={`#${to}`} aria-current={active ? "page" : undefined}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[icon]} /></svg>{label}
  </a>
);

const currentPath = () => location.hash.slice(1) || "/";

function App() {
  const [signedIn, setSignedIn] = useState<boolean>();
  const [path, setPath] = useState(currentPath);
  const [offline, setOffline] = useState("");

  useEffect(() => {
    const move = () => { setPath(currentPath()); window.scrollTo(0, 0); };
    const out = () => setSignedIn(false);
    window.addEventListener("hashchange", move);
    window.addEventListener("signed-out", out);
    api.goals().then(() => setSignedIn(true), (e) => {
      if (e instanceof ApiError && e.status === 401) setSignedIn(false);
      else setOffline(message(e));
    });
    return () => { window.removeEventListener("hashchange", move); window.removeEventListener("signed-out", out); };
  }, []);

  if (signedIn === undefined) {
    return offline
      ? <main><ErrorNote>{offline}</ErrorNote><button className="button" onClick={() => location.reload()}>Try again</button></main>
      : <main><Loading /></main>;
  }
  if (!signedIn) return <Login done={() => setSignedIn(true)} />;

  const [, page, arg] = path.split("/");
  return (
    <>
      {page === "add" ? <Add />
        : page === "stats" ? <Stats signOut={() => { sessionStorage.clear(); setSignedIn(false); }} />
        : page === "isbn" ? <Preview isbn={arg} />
        : page === "preview" ? <Preview />
        : page === "book" && arg ? <BookPage key={arg} id={arg} />
        : <Library />}
      <nav aria-label="Main">
        <NavLink to="/" icon="library" label="Library" active={!page || page === "book"} />
        <NavLink to="/add" icon="add" label="Add" active={["add", "isbn", "preview"].includes(page ?? "")} />
        <NavLink to="/stats" icon="stats" label="Stats" active={page === "stats"} />
      </nav>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
