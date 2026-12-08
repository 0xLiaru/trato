"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { shortAddress } from "@/lib/format";
import { LangSwitch, useT } from "@/lib/i18n";
import { useWallet } from "@/lib/wallet";
import { Button } from "./ui";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-ink" />
        <path d="M6 21c4-8 16-8 20 0" fill="none" stroke="#f4e4d8" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M6 21h20M11 21v-4.2M16 21v-5.6M21 21v-4.2" stroke="#b4532a" strokeWidth="2" strokeLinecap="round" />
      </svg>
      Trato
    </Link>
  );
}

const NAV = [
  { href: "/deals/new", label: "New deal" },
  { href: "/deals", label: "Deals" },
];

export function Header() {
  const t = useT();
  return (
    <header className="border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
        <Logo />
        <Suspense fallback={<NavLinks pathname={null} />}>
          <ActiveNav />
        </Suspense>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden rounded-full border border-warn/30 bg-warn-soft px-2.5 py-0.5 text-xs font-medium text-warn sm:inline">
            {t("Testnet")}
          </span>
          <LangSwitch />
          <WalletButton />
        </div>
      </div>
    </header>
  );
}

/** The current path is runtime data, so it is read inside a Suspense boundary. */
function ActiveNav() {
  return <NavLinks pathname={usePathname()} />;
}

function NavLinks({ pathname }: { pathname: string | null }) {
  const t = useT();
  return (
    <nav className="flex items-center gap-1 text-sm">
      {NAV.map((n) => {
        const active = pathname === n.href;
        return (
          <Link
            key={n.href}
            href={n.href}
            className={`rounded-md px-3 py-1.5 transition-colors ${active ? "bg-ink/5 font-medium" : "text-muted hover:text-ink"}`}
          >
            {t(n.label)}
          </Link>
        );
      })}
    </nav>
  );
}

function WalletButton() {
  const w = useWallet();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div className="relative" ref={ref}>
      {w.address ? (
        <Button variant="secondary" onClick={() => setOpen((o) => !o)}>
          <span className="h-2 w-2 rounded-full bg-ok" />
          {w.label ? `${w.label} · ` : ""}
          <span className="font-mono">{shortAddress(w.address)}</span>
        </Button>
      ) : (
        <Button onClick={() => setOpen((o) => !o)} busy={w.connecting}>
          {t("Connect wallet")}
        </Button>
      )}

      {open && (
        <div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-line bg-card p-2 shadow-lg">
          {w.address ? (
            <>
              <p className="px-3 py-2 text-xs text-muted">
                {w.kind === "passkey"
                  ? t("Signed in with a passkey")
                  : w.kind === "dev"
                    ? t("Demo role: {role}", { role: w.label ? t(w.label) : t("test account") })
                    : t("Connected with Freighter")}
              </p>
              <p className="break-all px-3 pb-3 font-mono text-xs">{w.address}</p>
              <MenuItem
                onClick={() => {
                  w.disconnect();
                  setOpen(false);
                }}
              >
                {t("Disconnect")}
              </MenuItem>
            </>
          ) : (
            <>
              {w.passkeyAvailable && (
                <>
                  <MenuItem
                    onClick={async () => {
                      setOpen(false);
                      await w.signInWithPasskey();
                    }}
                  >
                    <span className="font-medium">{t("Sign in with passkey")}</span>
                    <span className="block text-xs text-muted">{t("Face ID, Touch ID or Windows Hello")}</span>
                  </MenuItem>
                  <MenuItem
                    onClick={async () => {
                      setOpen(false);
                      await w.createPasskeyAccount();
                    }}
                  >
                    <span className="font-medium">{t("Create account with passkey")}</span>
                    <span className="block text-xs text-muted">{t("No extension or seed phrase. Funded on testnet.")}</span>
                  </MenuItem>
                  <div className="my-1 border-t border-line" />
                </>
              )}
              <MenuItem
                onClick={async () => {
                  await w.connectFreighter();
                  setOpen(false);
                }}
              >
                <span className="font-medium">Freighter</span>
                <span className="block text-xs text-muted">{t("Browser wallet for Stellar")}</span>
              </MenuItem>
              {w.devAccounts.length > 0 && (
                <details className="group mt-1 border-t border-line pt-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-ink/5">
                    <span>
                      <span className="font-medium">{t("Demo roles")}</span>
                      <span className="block text-xs text-muted">{t("Test accounts to play each side of a deal")}</span>
                    </span>
                    <span className="text-muted transition-transform group-open:rotate-90">›</span>
                  </summary>
                  <p className="px-3 pt-1 pb-2 text-xs leading-relaxed text-muted">
                    {t("Pre-funded testnet accounts, available only on this local build. Switch between them to walk one deal through every step without three separate wallets.")}
                  </p>
                  {w.devAccounts.map((a) => (
                    <MenuItem
                      key={a.address}
                      onClick={() => {
                        w.connectDev(a.address);
                        setOpen(false);
                      }}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-medium capitalize">{t(a.label)}</span>
                        <span className="font-mono text-[11px] text-muted">{shortAddress(a.address, 4)}</span>
                      </span>
                      <span className="block text-xs text-muted">{t(ROLE_HINT[a.label.toLowerCase()] ?? "Test account")}</span>
                    </MenuItem>
                  ))}
                </details>
              )}
            </>
          )}
        </div>
      )}
      {w.error && !open && (
        <div className="absolute right-0 z-20 mt-2 w-72 rounded-lg bg-bad-soft px-3 py-2 text-xs text-bad">{t(w.error)}</div>
      )}
    </div>
  );
}

const ROLE_HINT: Record<string, string> = {
  seller: "Exporter: issues the invoice, ships, gets paid",
  buyer: "Importer: accepts the rate, funds the escrow, approves",
  arbiter: "Dispute desk: splits a disputed milestone",
};

function MenuItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-ink/5">
      {children}
    </button>
  );
}
