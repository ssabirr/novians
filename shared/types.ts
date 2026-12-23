export const SHELVES = ["want", "reading", "finished", "dnf"] as const;
export type Shelf = (typeof SHELVES)[number];

export const SHELF_NAMES: Record<Shelf, string> = {
  want: "Want to Read",
  reading: "Reading",
  finished: "Finished",
  dnf: "Did Not Finish",
};

/** What the book data services know about a book. */
export interface BookInfo {
  isbn13: string | null;
  source: "hardcover" | "openlibrary" | "goodreads";
  source_key: string | null;
  source_url: string | null;
  title: string;
  subtitle: string | null;
  author: string;
  description: string | null;
  cover_url: string | null;
  page_count: number | null;
  year: number | null;
  web_rating: number | null;
  web_ratings_count: number | null;
  web_rating_source: string | null;
}

/** A book on one of the shelves. */
export interface Book extends BookInfo {
  id: string;
  shelf: Shelf;
  /** Half stars, 1 to 10. 7 means 3.5 stars. */
  my_rating: number | null;
  current_page: number;
  notes: string;
  added_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface Quote {
  id: string;
  book_id: string;
  text: string;
  page: number | null;
}

export interface ImportRow {
  title: string;
  author: string;
  isbn13: string | null;
  my_rating: number | null;
  web_rating: number | null;
  page_count: number | null;
  year: number | null;
  shelf: Shelf;
  added_at: string | null;
  finished_at: string | null;
  notes: string;
}
