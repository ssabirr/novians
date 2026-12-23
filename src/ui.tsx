import { useEffect, useState, type ReactNode } from "react";
import type { BookInfo } from "../shared/types";

export const go = (path: string) => { location.hash = path; };
export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export function Cover({ book, size }: { book: Pick<BookInfo, "title" | "author" | "cover_url">; size: "s" | "m" | "l" }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [book.cover_url]);
  if (!book.cover_url || broken) {
    return <div className={`cover cover-${size} cover-blank`} aria-hidden="true"><span>{book.title}</span></div>;
  }
  return <img className={`cover cover-${size}`} src={book.cover_url} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

const STAR = "M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.45 6.2 20.5l1.1-6.47L2.6 9.45l6.5-.95z";

function Star({ fill }: { fill: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={STAR} className="star-off" />
      <path d={STAR} className="star-on" style={{ clipPath: `inset(0 ${100 - fill * 100}% 0 0)` }} />
    </svg>
  );
}

export function Stars({ value }: { value: number }) {
  return (
    <span className="stars" role="img" aria-label={`${value} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => <Star key={i} fill={Math.max(0, Math.min(1, value - i))} />)}
    </span>
  );
}

/** Tap the left half of a star for a half. Tap the same spot again to clear. */
export function StarPicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="stars star-picker" role="group" aria-label="Your rating">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i}>
          <Star fill={Math.max(0, Math.min(1, (value ?? 0) / 2 - i))} />
          {[i * 2 + 1, i * 2 + 2].map((v) => (
            <button key={v} type="button" aria-label={`${v / 2} stars`} aria-pressed={value === v}
              onClick={() => onChange(value === v ? null : v)} />
          ))}
        </span>
      ))}
    </div>
  );
}

export function WebRating({ info }: { info: BookInfo }) {
  if (!info.web_rating) return <p className="muted">No internet rating yet</p>;
  return (
    <p className="web-rating">
      <strong>{info.web_rating.toFixed(1)}</strong>
      <Stars value={info.web_rating} />
      <span className="muted">
        {info.web_ratings_count ? `${info.web_ratings_count.toLocaleString()} ratings, ` : ""}{info.web_rating_source}
      </span>
    </p>
  );
}

export function Progress({ page, total }: { page: number; total: number }) {
  const pct = Math.min(100, Math.round((page / total) * 100));
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

export const ErrorNote = ({ children }: { children: ReactNode }) => <p className="error" role="alert">{children}</p>;
export const Loading = ({ label = "Loading" }: { label?: string }) => <p className="loading" role="status">{label}...</p>;
