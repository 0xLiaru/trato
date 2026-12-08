"use client";

import { useEffect, useState } from "react";
import { CURRENCIES, SOURCE_LABEL } from "@/lib/config";
import { formatPerUsd, timeAgo } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { describeError, getQuote, type Quote } from "@/lib/trato";
import { Badge, CountryMark, Skeleton } from "./ui";

type Row = { code: string; quote?: Quote; error?: string };

/** Reads the rate the Trato contract would lock right now, for every supported currency. */
export function LiveRates() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const t = useT();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await Promise.all(
        CURRENCIES.map(async ({ code }) => {
          try {
            return { code, quote: await getQuote(code, 100n) };
          } catch (e) {
            return { code, error: describeError(e) };
          }
        }),
      );
      if (alive) setRows(res);
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h3 className="text-sm font-semibold">{t("Rates the contract would lock now")}</h3>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" /> {t("live from testnet")}
        </span>
      </div>
      <ul className="divide-y divide-line">
        {CURRENCIES.map((c) => {
          const row = rows?.find((r) => r.code === c.code);
          return (
            <li key={c.code} className="flex items-center gap-3 px-5 py-3">
              <CountryMark iso={c.iso} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {c.code} <span className="font-normal text-muted">· {t(c.name)}</span>
                </p>
                <p className="text-xs text-muted">{t(SOURCE_LABEL[c.source])}</p>
              </div>
              <div className="text-right">
                {!rows ? (
                  <Skeleton className="h-4 w-32" />
                ) : row?.quote ? (
                  <>
                    <p className="num text-sm font-medium">
                      {formatPerUsd(row.quote.rate, row.quote.rate_decimals, c.code)}
                    </p>
                    <p className="text-xs text-muted">{t(timeAgo(row.quote.rate_timestamp))}</p>
                  </>
                ) : (
                  <Badge tone="warn">{t(row?.error?.includes("stale") ? "rate stale" : "unavailable")}</Badge>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
