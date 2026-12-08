"use client";

import { useState } from "react";
import { NETWORK } from "@/lib/config";
import { shortAddress } from "@/lib/format";
import { useT } from "@/lib/i18n";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const BUTTON: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-strong disabled:bg-accent/50",
  secondary: "bg-card text-ink border border-line hover:border-ink/40 disabled:text-muted",
  ghost: "text-ink hover:bg-ink/5 disabled:text-muted",
  danger: "bg-card text-bad border border-bad/40 hover:bg-bad-soft disabled:opacity-50",
};

export function Button({
  variant = "primary",
  busy,
  className = "",
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${BUTTON[variant]} ${className}`}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

export function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <section className={`rounded-2xl border border-line bg-card p-6 ${className}`}>{children}</section>;
}

type Tone = "neutral" | "accent" | "ok" | "warn" | "bad";

const TONE: Record<Tone, string> = {
  neutral: "bg-ink/5 text-ink",
  accent: "bg-accent-soft text-accent-strong",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[tone]}`}>
      {children}
    </span>
  );
}

export function Notice({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <div className={`rounded-lg px-4 py-3 text-sm ${TONE[tone]}`}>{children}</div>;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm outline-none transition-colors placeholder:text-muted/60 focus:border-accent";

export function Address({ value, label }: { value: string; label?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1.5">
      <a
        href={`${NETWORK.explorer}/account/${value}`}
        target="_blank"
        rel="noreferrer"
        className="font-mono text-sm hover:text-accent"
        title={value}
      >
        {label ? `${t(label)} · ` : ""}
        {shortAddress(value, 5)}
      </a>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="text-xs text-muted hover:text-ink"
        aria-label={t("Copy address")}
      >
        {copied ? t("copied") : t("copy")}
      </button>
    </span>
  );
}

export function TxLink({ hash }: { hash?: string }) {
  if (!hash) return null;
  return (
    <a
      href={`${NETWORK.explorer}/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-xs underline decoration-dotted hover:text-accent"
    >
      tx {hash.slice(0, 8)}…
    </a>
  );
}

/** Two-letter country mark (flag emoji do not render on Windows). */
export function CountryMark({ iso }: { iso: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-paper font-mono text-[11px] font-semibold text-ink/80"
    >
      {iso}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-ink/8 ${className}`} />;
}
