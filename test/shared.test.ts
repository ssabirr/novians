import { describe, expect, it } from "vitest";
import { parseGoodreads } from "../shared/goodreads";
import { toIsbn13 } from "../shared/isbn";
import { checkPassword, checkSession, createSession } from "../worker/auth";
import { looksEnglish, plainText, readableAuthor } from "../worker/providers";

describe("ISBN", () => {
  it("accepts ISBN-13 with or without hyphens", () => {
    expect(toIsbn13("978-1-60945-621-4")).toBe("9781609456214");
  });
  it("converts ISBN-10, including an X check digit", () => {
    expect(toIsbn13("1609456211")).toBe("9781609456214");
    expect(toIsbn13("080442957X")).toBe("9780804429573");
  });
  it("rejects bad check digits and grocery barcodes", () => {
    expect(toIsbn13("9781609456215")).toBeNull();
    expect(toIsbn13("5901234123457")).toBeNull();
  });
});

describe("Goodreads import", () => {
  const head = "Title,Author,ISBN,ISBN13,My Rating,Average Rating,Number of Pages,Original Publication Year,Date Read,Date Added,Exclusive Shelf,My Review\n";
  it("reads quoted commas, wrapped ISBNs, dates and line breaks", () => {
    const [b] = parseGoodreads(head + '"Heaven, a novel",Mieko Kawakami,"=""1609456211""","=""9781609456214""",4,3.84,192,2009,2026/01/05,2025/12/01,read,"Said ""wow""<br/>twice"\r\n');
    expect(b).toMatchObject({
      title: "Heaven, a novel", isbn13: "9781609456214", my_rating: 8, web_rating: 3.84, page_count: 192,
      shelf: "finished", finished_at: "2026-01-05", notes: 'Said "wow"\ntwice',
    });
  });
  it("treats a zero rating as unrated and maps other shelves", () => {
    const rows = parseGoodreads(head + "A,B,,,0,0,,,,,did-not-finish,\nC,D,,,3.5,0,,,,,to-read,\n");
    expect(rows.map((r) => [r.shelf, r.my_rating])).toEqual([["dnf", null], ["want", 7]]);
  });
  it("rejects other files", () => expect(() => parseGoodreads("a,b\n1,2")).toThrow());
});

describe("sessions", () => {
  const env = { APP_PASSWORD: "correct horse", SESSION_SECRET: "s" } as never;
  it("accepts its own token and rejects tampered or expired ones", async () => {
    const t = await createSession(env, 1000);
    expect(await checkSession(env, t, 2000)).toBe(true);
    expect(await checkSession(env, "9" + t, 2000)).toBe(false);
    expect(await checkSession(env, t, Date.now() + 1e12)).toBe(false);
  });
  it("signs out when the password changes", async () => {
    const t = await createSession(env, 1000);
    expect(await checkSession({ APP_PASSWORD: "new", SESSION_SECRET: "s" } as never, t, 2000)).toBe(false);
  });
  it("lets nobody in when no password is set", async () => {
    expect(await checkPassword({} as never, "")).toBe(false);
    expect(await checkSession({} as never, "1.a")).toBe(false);
  });
});

describe("Open Library clean-up", () => {
  it("shows a readable author name", () => {
    expect(readableAuthor(["川上未映子"], ["Mieko", "Kawakami, Mieko", "Kawakami Mieko"])).toBe("Mieko Kawakami");
    expect(readableAuthor(["Toni Morrison"], [])).toBe("Toni Morrison");
  });
  it("removes formatting marks from summaries", () => {
    expect(plainText("**From the *New York Times* bestselling author.**<br>A [house](https://x.y) &amp; a sea")).toBe(
      "From the New York Times bestselling author.\nA house & a sea");
    expect(plainText("Rated 5 * 3")).toBe("Rated 5 * 3");
  });
  it("tells English summaries from others", () => {
    expect(looksEnglish("The story of a boy who is bullied by the other students in his class.")).toBe(true);
    expect(looksEnglish("Naoko jednostavna priča o prijateljstvu dvoje zlostavljanih trinaestogodišnjaka")).toBe(false);
  });
});
