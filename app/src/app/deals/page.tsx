"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/status";
import { Card, CountryMark, Notice, Skeleton } from "@/components/ui";
import { currencyInfo } from "@/lib/config";
import { formatInvoice, formatUsdc, shortAddress, timeAgo, toNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { describeError, listDeals, type Deal } from "@/lib/trato";
import { useWallet } from "@/lib/wallet";

type Filter = "mine" | "all";

export default function DealsPage() {
  const wallet = useWallet();
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("mine");
  const t = useT();

  useEffect(() => {
    listDeals()
      .then(setDeals)
      .catch((e) => setError(describeError(e)));
  }, []);

  const me = wallet.address;
  const effective: Filter = me ? filter : "all";
  const shown = (deals ?? []).filter(
    (d) => effective === "all" || d.seller === me || d.buyer === me || d.arbiter === me,
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("Deals")}</h1>
          <p className="mt-2 text-muted">{t("Every deal lives on the Trato contract on Stellar testnet.")}</p>
        </div>
        <div className="flex items-center gap-3">
          {me && (
            <div className="flex rounded-lg border border-line bg-card p-1 text-sm">
              {(["mine", "all"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-md px-3 py-1.5 ${filter === f ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
                >
                  {t(f === "mine" ? "My deals" : "All deals")}
                </button>
              ))}
            </div>
          )}
          <Link
            href="/deals/new"
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-strong"
          >
            {t("New deal")}
          </Link>
        </div>
      </div>

      {deals && !error && <Summary deals={shown} />}

      <div className="mt-6">
        {error ? (
          <Notice tone="bad">{t(error)}</Notice>
        ) : !deals ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Card className="text-center">
            <p className="text-muted">
              {t(effective === "mine" ? "You are not part of any deal yet." : "No deals yet.")}
            </p>
            <Link href="/deals/new" className="mt-3 inline-block text-sm font-medium text-accent">
              {t("Create the first one")} →
            </Link>
          </Card>
        ) : (
          <ul className="space-y-3">
            {shown.map((d) => {
              const info = currencyInfo(d.currency);
              const role =
                d.seller === me ? "Seller" : d.buyer === me ? "Buyer" : d.arbiter === me ? "Arbiter" : null;
              return (
                <li key={d.id.toString()}>
                  <Link
                    href={`/deals/${d.id.toString()}`}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-4 rounded-2xl border border-line bg-card px-5 py-4 transition-colors hover:border-ink/30"
                  >
                    <CountryMark iso={info.iso} />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <span className="font-mono text-sm text-muted">#{d.id.toString()}</span>
                        <span className="truncate">{d.reference}</span>
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {role ? `${t("You: {role}", { role: t(role) })} · ` : ""}
                        {t(info.name)} ·{" "}
                        {t(d.milestones.length === 1 ? "{n} milestone" : "{n} milestones", { n: d.milestones.length })} ·{" "}
                        {shortAddress(d.seller)} → {shortAddress(d.buyer)} · {t(timeAgo(d.created_at))}
                      </p>
                      <StageBar status={d.status.tag} />
                    </div>
                    <div className="text-right">
                      <p className="num text-sm font-semibold">{formatUsdc(d.usdc_amount)}</p>
                      <p className="num text-xs text-muted">{formatInvoice(d.invoice_amount, d.currency)}</p>
                      <div className="mt-1.5">
                        <StatusBadge status={d.status.tag} />
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

const STAGES = ["Proposed", "Accepted", "Active", "Completed"] as const;
const STAGE_LABEL = ["Quote locked", "Accepted", "In escrow", "Completed"];

function StageBar({ status }: { status: Deal["status"]["tag"] }) {
  const t = useT();
  if (status === "Cancelled") return <p className="mt-2 text-[11px] text-muted">{t("Cancelled")}</p>;
  const current = STAGES.indexOf(status);
  return (
    <div className="mt-2.5 grid max-w-md grid-cols-4 gap-1">
      {STAGE_LABEL.map((label, i) => {
        const done = i < current || status === "Completed";
        const active = i === current && status !== "Completed";
        return (
          <div key={label}>
            <div className={`h-1 rounded-full ${done ? "bg-ok" : active ? "bg-accent" : "bg-line"}`} />
            <p className={`mt-1 hidden text-[10px] sm:block ${done || active ? "text-ink/70" : "text-muted/70"}`}>{t(label)}</p>
          </div>
        );
      })}
    </div>
  );
}

function Summary({ deals }: { deals: Deal[] }) {
  const t = useT();
  const usdc = (list: Deal[]) =>
    list.reduce((s, d) => s + toNumber(d.usdc_amount, 7), 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const by = (...tags: Deal["status"]["tag"][]) => deals.filter((d) => tags.includes(d.status.tag));
  const live = by("Proposed", "Accepted", "Active", "Completed");
  const currencies = new Set(live.map((d) => d.currency));
  const tiles = [
    { label: t("Volume"), value: `${usdc(live)} USDC`, hint: t(currencies.size === 1 ? "{n} deals · {c} currency" : "{n} deals · {c} currencies", { n: live.length, c: currencies.size }) },
    { label: t("Waiting for buyer"), value: String(by("Proposed").length), hint: t("Quote locked, not accepted yet") },
    { label: t("In progress"), value: String(by("Accepted", "Active").length), hint: `${usdc(by("Accepted", "Active"))} USDC` },
    { label: t("Completed"), value: String(by("Completed").length), hint: t("{amount} USDC settled", { amount: usdc(by("Completed")) }) },
  ];
  return (
    <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="bg-card px-5 py-4">
          <p className="text-xs text-muted">{tile.label}</p>
          <p className="num mt-1 text-xl font-semibold tracking-tight">{tile.value}</p>
          <p className="mt-0.5 text-[11px] text-muted">{tile.hint}</p>
        </div>
      ))}
    </div>
  );
}
