import type { TileValue } from "../../lib/canvases.ts";
import type { Lang } from "../intro/language.ts";

const LOCALE: Record<Lang, string> = { en: "en-GB", nl: "nl-NL" };

export const localeOf = (lang: string): string => LOCALE[lang as Lang] ?? lang;

const DAY = 86_400_000;

const asNumber = (v: string | number) => (typeof v === "number" ? v : v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const formatMoment = (at: number, lang: string, now = Date.now()): string => formatTime(at, lang, now, false, true);

export function formatTime(at: number, lang: string, now = Date.now(), dayOnly = false, moment = false): string {
  const locale = localeOf(lang);
  const d = new Date(at);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(d);
  const days = Math.round((midnight(d) - midnight(new Date(now))) / DAY);
  if (days === 0 && !dayOnly) return time;
  const hasTime = moment || d.getHours() !== 0 || d.getMinutes() !== 0;
  if (Math.abs(days) <= 6) {
    const day = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d).replace(/\.$/, "");
    return hasTime ? `${day} ${time}` : day;
  }
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(d).replace(/\.$/, "");
}

export function formatValue(v: TileValue | null | undefined, lang: string, now = Date.now()): string {
  if (v === null || v === undefined || v.value === "") return "–";
  const locale = localeOf(lang);
  if (v.as === "text") return String(v.value);
  if (v.as === "time") {
    // A day without a time is that day here, not midnight in UTC.
    const day = typeof v.value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.value) : null;
    const at = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : typeof v.value === "number" ? v.value : Date.parse(v.value);
    return Number.isNaN(at) ? String(v.value) : formatTime(at, lang, now, !!day);
  }
  const n = asNumber(v.value);
  if (n === undefined) return String(v.value);
  const decimals = typeof v.decimals === "number" ? { minimumFractionDigits: v.decimals, maximumFractionDigits: v.decimals } : undefined;
  if (v.as === "amount" && v.currency) {
    try {
      const whole = Number.isInteger(n);
      return new Intl.NumberFormat(locale, { style: "currency", currency: v.currency, currencyDisplay: "narrowSymbol", ...(decimals ?? { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }) }).format(n);
    } catch {
    }
    return `${new Intl.NumberFormat(locale, decimals ?? { maximumFractionDigits: 2 }).format(n)} ${v.currency}`;
  }
  const digits = decimals ?? { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 1 };
  if (v.unit) {
    try {
      return new Intl.NumberFormat(locale, { style: "unit", unit: v.unit, ...digits }).format(n);
    } catch {
    }
  }
  return new Intl.NumberFormat(locale, digits).format(n);
}

export function ageOf(at: number, lang: string, now = Date.now()): string {
  const ago = Math.max(0, now - at);
  const rtf = new Intl.RelativeTimeFormat(localeOf(lang), { numeric: "auto", style: "short" });
  if (ago < 60_000) return lang === "nl" ? "zojuist" : "just now";
  if (ago < 3_600_000) return rtf.format(-Math.floor(ago / 60_000), "minute");
  if (ago < DAY) return rtf.format(-Math.floor(ago / 3_600_000), "hour");
  const days = Math.round((midnight(new Date(now)) - midnight(new Date(at))) / DAY);
  return new Intl.RelativeTimeFormat(localeOf(lang), { numeric: "auto" }).format(-days, "day");
}
