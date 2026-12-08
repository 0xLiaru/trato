"use client";

import { useEffect, useState } from "react";
import { CURRENCIES } from "@/lib/config";
import { toNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { listDeals } from "@/lib/trato";
import { Skeleton } from "./ui";

interface Stats {
  deals: number;
  volume: number;
  settled: number;
  active: number;
}

/** Live totals read straight from the Trato contract on testnet. */
export function NetworkStats() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const t = useT();

  useEffect(() => {
    let alive = true;
    listDeals(200)
      .then((deals) => {
        if (!alive) return;
        const live = deals.filter((d) => d.status.tag !== "Cancelled");
        setStats({
          deals: deals.length,
          volume: live.reduce((s, d) => s + toNumber(d.usdc_amount, 7), 0),
          settled: deals
            .filter((d) => d.status.tag === "Completed")
            .reduce((s, d) => s + toNumber(d.usdc_amount, 7), 0),
          active: deals.filter((d) => d.status.tag === "Active" || d.status.tag === "Accepted").length,
        });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const usd = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  const items: { label: string; value: string | null; hint: string }[] = [
    { label: "Deals on-chain", value: stats ? String(stats.deals) : null, hint: "Trato contract, testnet" },
    { label: "USDC locked at signing", value: stats ? usd(stats.volume) : null, hint: "Across all live deals" },
    { label: "Completed volume", value: stats ? usd(stats.settled) : null, hint: "USDC, deals closed" },
    { label: "Currencies", value: String(CURRENCIES.length), hint: "6 LatAm + Türkiye" },
  ];

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="bg-card px-5 py-4">
          <p className="text-xs text-muted">{t(it.label)}</p>
          {it.value !== null ? (
            <p className="num mt-1 text-2xl font-semibold tracking-tight">{it.value}</p>
          ) : failed ? (
            <p className="mt-1 text-2xl font-semibold text-muted">–</p>
          ) : (
            <Skeleton className="mt-2 h-7 w-20" />
          )}
          <p className="mt-0.5 text-[11px] text-muted">{t(it.hint)}</p>
        </div>
      ))}
    </div>
  );
}
