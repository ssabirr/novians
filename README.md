# Novians

A private book tracker for one reader. Scan the barcode on the back of a book to see its summary and ratings, then track it on your shelves.

## Version 1

- Scan an ISBN barcode, or search by title or author
- Book page with cover, summary, internet rating and personal rating
- Shelves: Want to Read, Reading, Finished, Did Not Finish
- Half-star ratings, private notes and quotes
- Page progress
- Yearly goal and simple stats
- Goodreads import

## Later

Reading timer, monthly recaps, mood tags, custom lists, and possibly a native iPhone app.

## How it works

- `src/` is the app itself (React), `worker/` is the server (Hono on Cloudflare Workers), and `shared/` is code both use.
- Shelves, ratings, notes and quotes are stored in a Cloudflare D1 database. The tables are in `migrations/`.
- Book details come from Hardcover when `HARDCOVER_TOKEN` is set. Open Library is the backup.
- Barcodes are read on the phone, so camera images never leave it.

## Running it on a computer

Create a `.dev.vars` file with `APP_PASSWORD` and `SESSION_SECRET`, plus `HARDCOVER_TOKEN` if you have one. Git ignores this file. Then run:

```
npm install
npm run db:local
npm run dev
```

`npm test` runs the tests.
