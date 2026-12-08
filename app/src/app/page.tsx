import Link from "next/link";
import { LiveRates } from "@/components/live-rates";

const STEPS = [
  {
    n: "01",
    title: "Invoice in your currency",
    body: "The seller creates a deal in pesos, reais, soles or lira, and splits it into milestones such as shipment and delivery.",
  },
  {
    n: "02",
    title: "Rate locked on-chain",
    body: "The Trato contract reads the FX rate from the Reflector oracle and locks the USDC amount. Neither side carries currency risk while goods are in transit.",
  },
  {
    n: "03",
    title: "Paid per milestone",
    body: "The buyer funds a Trustless Work escrow in USDC. Each milestone is released when it is approved, with an arbiter for disputes.",
  },
  {
    n: "04",
    title: "Proof that can't be changed",
    body: "Shipping documents are fingerprinted (SHA-256) and stamped on-chain, so both sides can later prove what was delivered and when.",
  },
];

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl px-6">
      <section className="grid gap-12 py-16 lg:grid-cols-[1.1fr_1fr] lg:py-24">
        <div className="flex flex-col justify-center">
          <p className="mb-4 text-sm font-medium text-accent">Cross-border trade on Stellar</p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Invoice in your currency.
            <br />
            Settle in USDC.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-muted">
            Trato lets exporters and importers across Latin America and Türkiye close deals with an exchange rate locked
            on-chain and payment released milestone by milestone. No SWIFT wait, no letter of credit, no currency
            surprise.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/deals/new"
              className="rounded-lg bg-accent px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-accent-strong"
            >
              Create a deal
            </Link>
            <Link
              href="/deals"
              className="rounded-lg border border-line bg-card px-5 py-3 text-sm font-medium transition-colors hover:border-ink/40"
            >
              Browse deals
            </Link>
          </div>
          <p className="mt-6 text-xs text-muted">ARS · BRL · CLP · COP · MXN · PEN · TRY</p>
        </div>
        <LiveRates />
      </section>

      <section className="border-t border-line py-16">
        <h2 className="text-2xl font-semibold tracking-tight">How a deal works</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => (
            <div key={s.n} className="rounded-2xl border border-line bg-card p-6">
              <p className="font-mono text-sm text-accent">{s.n}</p>
              <h3 className="mt-3 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-6 border-t border-line py-16 md:grid-cols-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Built on Stellar</h2>
          <p className="mt-3 text-sm text-muted">Every piece of the deal is verifiable on testnet.</p>
        </div>
        <ul className="grid gap-4 text-sm sm:grid-cols-2 md:col-span-2">
          <li className="rounded-xl border border-line bg-card p-4">
            <p className="font-medium">Soroban</p>
            <p className="mt-1 text-muted">Deal terms, locked rate, milestone split and document stamps.</p>
          </li>
          <li className="rounded-xl border border-line bg-card p-4">
            <p className="font-medium">Reflector</p>
            <p className="mt-1 text-muted">FX oracle read by the contract itself, with staleness checks.</p>
          </li>
          <li className="rounded-xl border border-line bg-card p-4">
            <p className="font-medium">Trustless Work</p>
            <p className="mt-1 text-muted">Multi-release USDC escrow with approver and dispute resolver.</p>
          </li>
          <li className="rounded-xl border border-line bg-card p-4">
            <p className="font-medium">USDC</p>
            <p className="mt-1 text-muted">One settlement asset for a continent of different currencies.</p>
          </li>
        </ul>
      </section>
    </div>
  );
}
