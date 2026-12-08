"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { setNumberLang } from "./format";
import { ES, ES_PATTERNS } from "./i18n-es";

/**
 * Tiny EN/ES layer. English text is the key: `t("Deals")` returns the Spanish
 * entry when the language is Spanish and falls back to the English text when
 * a string has no translation yet. `{name}` placeholders are filled from vars.
 */
export type Lang = "en" | "es";

const KEY = "trato.lang";
const listeners = new Set<() => void>();

function readLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "es") return saved;
  } catch {
    /* storage blocked */
  }
  return navigator.language?.toLowerCase().startsWith("es") ? "es" : "en";
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* storage blocked */
  }
  listeners.forEach((l) => l());
}

export function useLang(): Lang {
  const lang = useSyncExternalStore(subscribe, readLang, () => "en" as Lang);
  setNumberLang(lang);
  return lang;
}

export type Vars = Record<string, string | number>;

function toSpanish(text: string): string {
  const hit = ES[text];
  if (hit !== undefined) return hit;
  for (const [re, fn] of ES_PATTERNS) {
    const m = text.match(re);
    if (m) return fn(m, toSpanish);
  }
  return text;
}

export function translate(lang: Lang, text: string, vars?: Vars): string {
  let out = lang === "es" ? toSpanish(text) : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

export type T = (text: string, vars?: Vars) => string;

export function useT(): T {
  const lang = useLang();
  return useCallback((text: string, vars?: Vars) => translate(lang, text, vars), [lang]);
}

/** Translated text for server components: `<Tr>Deals</Tr>`. */
export function Tr({ children, vars }: { children: string; vars?: Vars }) {
  return <>{useT()(children, vars)}</>;
}

/** Keeps <html lang> in step with the chosen language. */
export function HtmlLang() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}

export function LangSwitch() {
  const lang = useLang();
  return (
    <div className="flex rounded-full border border-line bg-card p-0.5 text-xs font-medium" role="group" aria-label="Language">
      {(["en", "es"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          className={`rounded-full px-2 py-0.5 uppercase transition-colors ${lang === l ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
