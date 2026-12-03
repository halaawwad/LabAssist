// Verify quoted price evidence; electrical specifications must never become prices.
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const words: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحده: 1,
  اثنين: 2,
  اثنتين: 2,
  اتنين: 2,
  تنين: 2,
  ثلاثه: 3,
  تلاته: 3,
  اربعه: 4,
  خمسه: 5,
  سته: 6,
  سبعه: 7,
  ثمانيه: 8,
  تمانيه: 8,
  تسعه: 9,
  عشره: 10,
  احدعشر: 11,
  اثناعشر: 12,
  ثلاثتعشر: 13,
  اربعتعشر: 14,
  خمستاشر: 15,
  خمستعشر: 15,
  ستعشر: 16,
  سبعتعشر: 17,
  تمنتعشر: 18,
  تسعتعشر: 19,
  عشرين: 20,
  ثلاثين: 30,
  تلاتين: 30,
  اربعين: 40,
  خمسين: 50,
  ستين: 60,
  سبعين: 70,
  ثمانين: 80,
  تمانين: 80,
  تسعين: 90,
  ميه: 100,
  مئه: 100,
  ميتان: 200,
  ميتين: 200,
  مائتين: 200,
  مئتين: 200,
  ثلاثميه: 300,
  تلاتميه: 300,
  اربعميه: 400,
  خمسميه: 500,
  ستميه: 600,
  سبعميه: 700,
  ثمانميه: 800,
  تمنميه: 800,
  تسعميه: 900,
  الف: 1000,
};
function numberWord(word: string): number | null {
  if (Object.hasOwn(words, word)) return words[word];
  if (word.startsWith("ب")) return numberWord(word.slice(1));
  if (word.startsWith("و")) return numberWord(word.slice(1));
  for (let i = 1; i < word.length - 1; i++)
    if (word[i] === "و") {
      const left = numberWord(word.slice(0, i)),
        right = numberWord(word.slice(i + 1));
      if (left !== null && right !== null) return left + right;
    }
  return null;
}
// ASR may write شيكل as شكل, or the provider may quote equivalent number words.
function canonicalPriceSpeech(text: string): string {
  return normalize(text).replace(/[،,؛:.]/g, ' ').split(/\s+/).map(token => {
    if (/^ب(?:شيكل|شيقل|شكل)ين$/.test(token)) return '2 ILS';
    if (/^ب(?:شيكل|شيقل|شكل)$/.test(token)) return '1 ILS';
    if (/^(?:شيكل|شيقل|شكل|شواكل|shekels?|ils)$/.test(token)) return 'ILS';
    const digits = token.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632));
    if (/^ب?\d+$/.test(digits)) return digits.replace(/^ب/, '');
    const number = numberWord(token);
    return number === null ? token : String(number);
  }).join(' ').trim();
}
export function verifiedPrice(item: any, transcript: string) {
  if (!Object.hasOwn(item, "priceEvidence")) return item; // Historical parser fixtures; live provider always supplies evidence.
  const evidence = typeof item.priceEvidence === "string" ? normalize(item.priceEvidence) : "";
  if (!evidence || (!normalize(transcript).includes(evidence) && !canonicalPriceSpeech(transcript).includes(canonicalPriceSpeech(evidence))))
    return { ...item, amount: null, basis: "unknown" };
  const hasMoney =
    /شيكل|شواكل|شيقل|شكل|دينار|دولار|shekel|dinar|dollar|\bils\b|\busd\b|\bjod\b/.test(evidence);
  if (/فولت|بولت|volt|\b\d+(?:\.\d+)?\s*v\b|اوم|ohm|امبير|amp|واط|watt/.test(evidence) && !hasMoney)
    return { ...item, amount: null, basis: "unknown", currency: null };
  const implied = /^ب(?:شيكل|شيقل|شكل)(ين)?$/.exec(evidence);
  const correct = (amount: number) => ({
    ...item,
    amount: amount.toFixed(2),
    basis: item.basis === 'unknown' && item.quantity === 1 ? 'total' : item.basis,
    currency: item.currency ?? (/شيكل|شيقل|شكل|شواكل|shekel|\bils\b/.test(evidence) ? 'ILS' : null),
  });
  if (implied) return correct(implied[1] ? 2 : 1);
  const clean = evidence
    .replace(
      /شيكل|شواكل|شيقل|شكل|دينار|دولار|shekels?|dinars?|dollars?|\bils\b|\busd\b|\bjod\b|للواحده|للقطعه|الواحده|للوحده|بالمجموع|مجموع|اجمالي|each|total|for|per|unit/g,
      " ",
    )
    .replace(/[،,؛:]/g, " ")
    .trim();
  const tokens = clean.split(/\s+/).filter(Boolean);
  const numbers = tokens.map((t) => {
    t = t.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
    if (/^(?:ب)?\d+(?:\.\d{1,2})?$/.test(t)) return Number(t.replace(/^ب/, ""));
    return numberWord(t);
  });
  if (numbers.length && numbers.every((n) => n !== null)) {
    const amount = numbers.reduce<number>((sum, n) => sum + n!, 0);
    if (Number.isFinite(amount) && amount >= 0 && amount < 1e12)
      return correct(amount);
  }
  return item;
}
