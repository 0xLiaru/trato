"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/status";
import { Card, CountryMark, Notice, Skeleton } from "@/components/ui";
import { currencyInfo } from "@/lib/config";
import { formatInvoice, formatUsdc, shortAddress, timeAgo } from "@/lib/format";
import { describeError, listDeals, type Deal } from "@/lib/trato";
import { useWallet } from "@/lib/wallet";

type Filter = "mine" | "all";

export default function DealsPage() {
  const wallet = useWallet();
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("mine");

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
          <h1 className="text-3xl font-semibold tracking-tight">Deals</h1>
          <p className="mt-2 text-muted">Every deal lives on the Trato contract on Stellar testnet.</p>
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
                  {f === "mine" ? "My deals" : "All deals"}
                </button>
              ))}
            </div>
          )}
          <Link
            href="/deals/new"
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-strong"
          >
            New deal
          </Link>
        </div>
      </div>

      <div className="mt-8">
        {error ? (
          <Notice tone="bad">{error}</Notice>
        ) : !deals ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Card className="text-center">
            <p className="text-muted">
              {effective === "mine" ? "You are not part of any deal yet." : "No deals yet."}
            </p>
            <Link href="/deals/new" className="mt-3 inline-block text-sm font-medium text-accent">
              Create the first one →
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
                        {role ? `You: ${role} · ` : ""}
                        {shortAddress(d.seller)} → {shortAddress(d.buyer)} · {timeAgo(d.created_at)}
                      </p>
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
