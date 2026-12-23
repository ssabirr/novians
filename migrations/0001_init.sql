CREATE TABLE books (
  id TEXT PRIMARY KEY,
  isbn13 TEXT,
  source TEXT NOT NULL,
  source_key TEXT,
  source_url TEXT,
  title TEXT NOT NULL,
  subtitle TEXT,
  author TEXT NOT NULL DEFAULT '',
  description TEXT,
  cover_url TEXT,
  page_count INTEGER,
  year INTEGER,
  web_rating REAL,
  web_ratings_count INTEGER,
  web_rating_source TEXT,
  shelf TEXT NOT NULL CHECK (shelf IN ('want', 'reading', 'finished', 'dnf')),
  my_rating INTEGER CHECK (my_rating BETWEEN 1 AND 10), -- half stars: 7 means 3.5
  current_page INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX books_isbn ON books (isbn13);
CREATE INDEX books_shelf ON books (shelf);

CREATE TABLE quotes (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  page INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX quotes_book ON quotes (book_id);

CREATE TABLE goals (year INTEGER PRIMARY KEY, target INTEGER NOT NULL);

CREATE TABLE login_failures (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX login_failures_ip ON login_failures (ip, at);
