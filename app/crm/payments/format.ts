/** Headline money: cents only when there are any. */
export function money(cents: number, currency: string | null) {
  return format(cents, currency, cents % 100 === 0 ? 0 : 2);
}

/** Money in a column: always two decimals, so the digits line up. */
export function exactMoney(cents: number, currency: string | null) {
  return format(cents, currency, 2);
}

function format(cents: number, currency: string | null, digits: number) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency ?? ""}`.trim();
  }
}

export const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

/** "Dec 14", with the year only when it isn't this one. */
export function readableDate(value: string, calendarDay: boolean) {
  // A due date is a calendar day, so it is never shifted by a time zone.
  const [year, month, date] = value.slice(0, 10).split("-").map(Number);
  const at = calendarDay ? new Date(year, (month || 1) - 1, date || 1) : new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  return at.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: at.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

export function initials(name: string, email = "") {
  const words = (name || email).trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase() || "?";
}
