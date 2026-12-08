import { currencyInfo, INVOICE_DECIMALS, USDC_DECIMALS } from "./config";

/**
 * Number locale follows the UI language. Spanish uses the LatAm convention
 * (1.234,56), which is what the target markets write on their invoices.
 * The i18n layer sets it on every render, so client and server stay in step.
 */
let numLocale = "en-US";
export function setNumberLang(lang: "en" | "es") {
  numLocale = lang === "es" ? "es-CO" : "en-US";
}
export function isCommaDecimal(): boolean {
  return numLocale !== "en-US";
}

/** Plain number in the current locale. */
export function formatNumber(n: number, maxFraction = 2, minFraction = 0): string {
  return new Intl.NumberFormat(numLocale, { minimumFractionDigits: minFraction, maximumFractionDigits: maxFraction }).format(n);
}

/** Converts an integer amount with `decimals` places into a JS number (display only). */
export function toNumber(value: bigint | number | string, decimals: number): number {
  return Number(BigInt(value)) / 10 ** decimals;
}

/**
 * Parses a user-typed decimal string into minor units: "12,500.50" in English,
 * "12.500,50" in Spanish. Spaces and underscores are ignored.
 */
export function parseAmount(input: string, decimals: number, commaDecimal = false): bigint | null {
  let clean = input.replace(/[\s_]/g, "");
  clean = commaDecimal ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "");
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > decimals) return null;
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

export function formatInvoice(minor: bigint | number | string, code: string): string {
  const n = formatNumber(toNumber(minor, INVOICE_DECIMALS), 2, 2);
  return `${n} ${currencyInfo(code).code}`;
}

export function formatUsdc(units: bigint | number | string, maxFraction = 2): string {
  const n = toNumber(units, USDC_DECIMALS);
  return `${formatNumber(n, maxFraction, 2)} USDC`;
}

/** Rate = USD per 1 unit of currency, scaled by 10^decimals. Returns units per 1 USD. */
export function perUsd(rate: bigint | number | string, decimals: number): number {
  const usd = toNumber(rate, decimals);
  return usd > 0 ? 1 / usd : 0;
}

export function formatPerUsd(rate: bigint | number | string, decimals: number, code: string): string {
  const v = perUsd(rate, decimals);
  const digits = v >= 100 ? 2 : 4;
  return `1 USD = ${formatNumber(v, digits)} ${code}`;
}

export function shortAddress(addr: string, size = 4): string {
  if (!addr) return "";
  return `${addr.slice(0, size)}…${addr.slice(-size)}`;
}

export function formatDateTime(unixSeconds: bigint | number, lang: "en" | "es" = "en"): string {
  const n = Number(unixSeconds);
  if (!n) return "—";
  return new Date(n * 1000).toLocaleString(lang === "es" ? "es-ES" : "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(unixSeconds: bigint | number, now = Date.now() / 1000): string {
  const diff = Math.max(0, Math.round(now - Number(unixSeconds)));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return `${Math.floor(diff / 86400)} d ago`;
}

export function timeLeft(unixSeconds: bigint | number, now = Date.now() / 1000): string {
  const diff = Math.round(Number(unixSeconds) - now);
  if (diff <= 0) return "expired";
  if (diff < 3600) return `${Math.ceil(diff / 60)} min left`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ${Math.floor((diff % 3600) / 60)} min left`;
  return `${Math.floor(diff / 86400)} d ${Math.floor((diff % 86400) / 3600)} h left`;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
