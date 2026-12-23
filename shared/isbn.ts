function ean13Check(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

/** Returns a valid ISBN-13, converting from ISBN-10 when needed, or null. */
export function toIsbn13(input: string): string | null {
  const s = input.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(s)) return ean13Check(s.slice(0, 12)) === Number(s[12]) ? s : null;
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === "X" ? 10 : Number(s[i])) * (10 - i);
    if (sum % 11) return null;
    const first12 = "978" + s.slice(0, 9);
    return first12 + ean13Check(first12);
  }
  return null;
}
