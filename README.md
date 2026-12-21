# Trato

**Trade deals across LatAm and Türkiye: invoice in your currency, settle in USDC.**

Trato is a cross-border trade payment app built on [Stellar](https://stellar.org) and [Soroban](https://developers.stellar.org/docs/build/smart-contracts/overview), built for the [Build Your Bridge Hackathon](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon).

**Live demo (Stellar testnet): https://trato-alpha.vercel.app**

**Demo video (3 min): https://youtu.be/8MebDxlfi1Q**

Submission notes and the demo video script are in [`docs/`](docs/).

## The problem

South America has no common currency. A Chilean exporter selling to Peru or Brazil, or a Turkish exporter selling to Mexico, pays the cost of slow, expensive bank wires (SWIFT), takes exchange-rate risk between invoice and payment, and has no guarantee the buyer will pay after the goods ship. Letters of credit solve that for large companies but are too costly for small ones.

## How Trato works

1. **Invoice in local currency.** The seller creates a deal in their own currency (for example 5,000,000 CLP).
2. **Rate locked on-chain.** A Soroban contract reads the FX rate from the [Reflector](https://reflector.network) oracle and locks the USDC amount. The seller is paid in USDC and carries the USDC-to-local currency risk until cashing out.
3. **Milestone escrow.** The buyer funds the deal in USDC. Funds are held in a [Trustless Work](https://www.trustlesswork.com) escrow and released per milestone (for example 30% on shipment, 70% on delivery), with an arbiter for disputes.
4. **No seed phrases.** Users sign in with a passkey (Face ID, Touch ID or Windows Hello). The Stellar key is derived from the passkey with WebAuthn PRF, so there is no extension and nothing to write down.
5. **Proof of delivery.** Shipping documents are hashed in the browser and the SHA-256 is stamped on the deal, so anyone can later verify a file.

Trato charges 0.5% of each escrowed deal as the platform fee, paid out by the escrow on release (Trustless Work adds its own 0.3%).

Supported invoice currencies: ARS, CLP, COP, BRL, PEN, MXN, TRY.

## Stellar tools used

| Tool | Role in Trato |
|---|---|
| Soroban | Deal registry contract: invoice, milestones, locked FX rate |
| Reflector | On-chain FX rates (local currency to USD), read by the contract |
| Trustless Work | Milestone-based USDC escrow |
| WebAuthn passkeys (PRF) | Seedless sign-in: the Stellar key is derived from the passkey |
| USDC on Stellar | Settlement asset |

## Architecture

```
                 ┌──────────────────────────┐
 seller / buyer ─►  trato (Soroban)         │  deal terms, locked FX rate,
                 │  create → accept → link  │  milestone split, document hashes
                 │  escrow → evidence → done│
                 └──────────┬───────────────┘
                            │ lastprice(currency)
                 ┌──────────▼───────────────┐
                 │  fx-proxy (Soroban)      │  SEP-40 proxy oracle
                 └─────┬──────────────┬─────┘
          ARS BRL MXN  │              │  TRY CLP COP PEN
                 ┌─────▼─────┐  ┌─────▼──────────────────────┐
                 │ Reflector │  │ mirror of Reflector MAINNET │◄── relayer
                 │ FX testnet│  │ FX prices (orig. timestamps)│    (GitHub Action)
                 └───────────┘  └────────────────────────────┘

 USDC is held and released per milestone by a Trustless Work multi-release escrow
 linked to the deal.
```

**Why a proxy oracle?** Reflector's testnet FX oracle quotes ARS, BRL and MXN but not TRY, CLP, COP or PEN, which only exist on its mainnet FX oracle. Following Reflector's recommendation to place a proxy between consumer and feed, `fx-proxy` forwards ARS/BRL/MXN live to Reflector testnet and serves TRY/CLP/COP/PEN relayed from Reflector mainnet, keeping the original mainnet timestamps so staleness checks still work. On mainnet, `trato` points straight at Reflector and the proxy is not needed.

**Amounts.** Invoices use 2 decimals (minor units); USDC uses 7 decimals. `usdc = invoice × rate / 10^(rate_decimals + 2) × 10^7`, floored; the last milestone absorbs rounding so the parts always add up. USDC is treated as 1:1 with USD.

## Testnet deployment

| Contract | Address |
|---|---|
| `trato` | [`CCLU425XKTMWJM46MP65KO5YM6GULQ52HFVISS35FEHNSGZPENPSMZSD`](https://stellar.expert/explorer/testnet/contract/CCLU425XKTMWJM46MP65KO5YM6GULQ52HFVISS35FEHNSGZPENPSMZSD) |
| `trato` v1 (deals 1–11) | [`CDJYYJGBNOCWCYVH4LI4CXNJURLI7GMKNMYDRNKCQVL7Y2SZ7PWGE3FP`](https://stellar.expert/explorer/testnet/contract/CDJYYJGBNOCWCYVH4LI4CXNJURLI7GMKNMYDRNKCQVL7Y2SZ7PWGE3FP) |
| `fx-proxy` | [`CA5IHH725PEPIGQJPAHIXBLXW5ANHHMRVCQ2IHUHFGTCBRGVIQUJGYF6`](https://stellar.expert/explorer/testnet/contract/CA5IHH725PEPIGQJPAHIXBLXW5ANHHMRVCQ2IHUHFGTCBRGVIQUJGYF6) |
| Reflector FX (testnet) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` |
| Reflector FX (mainnet, relayed) | `CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC` |

Full config: [`deployments/testnet.json`](deployments/testnet.json).

## Repository layout

```
contracts/trato     Deal contract (Rust, Soroban)
contracts/fx-proxy  SEP-40 proxy oracle (Rust, Soroban)
relayer/            Mainnet → testnet FX relayer (Node.js)
deployments/        Deployed contract addresses
app/                Web app (Next.js 16, TypeScript, Tailwind)
```

## Develop

Requirements: Rust with the `wasm32v1-none` target, [Stellar CLI](https://developers.stellar.org/docs/tools/cli), Node.js 20+.

```bash
cargo test                 # unit tests for both contracts
stellar contract build     # build the wasm files

cd relayer && npm install
npm run read               # print current mainnet FX prices
npm run relay              # push them to the testnet proxy (needs .env, see .env.example)

cd ../app && npm install
npm run dev                # web app on http://localhost:3000 (see app/README.md)
```

## Status

- [x] Soroban deal contract with on-chain FX rate lock (24 tests)
- [x] **Escrow verified by the contract.** `link_escrow` accepts an address only if it runs Trustless Work's escrow code (Wasm hash), its parties, USDC asset and milestone amounts match the deal, its fee account and fee are Trato's, and it backs no other deal. `complete_deal` reads the escrow and refuses until every milestone is released or resolved. Deals 1–11 live in the first contract, which did not check this.
- [x] FX proxy oracle + mainnet relayer for TRY, CLP, COP, PEN (6 tests)
- [x] Testnet deployment
- [x] Trustless Work escrow integration (deploy, fund, deliver, approve, release, dispute, resolve)
- [x] Web app: create deal with live quote, accept, re-quote, cancel, stamp and verify documents
- [x] Web app: fund and release milestones through the escrow
  - End-to-end on testnet: deal #2 (500,000 TRY → 9,795.10 USDC), escrow [`CBESJP…LBJRJL`](https://stellar.expert/explorer/testnet/contract/CBESJPGRVBCJBGXSGSLXYMD7YVEC37ZOJM2K45MI7TMFBF2ICZLBJRJL): milestone 1 approved and paid, milestone 2 disputed and split 50/50 by the arbiter, deal completed
- [x] Passkey sign-in (Stellar account derived from the passkey via WebAuthn PRF; no extension, no seed phrase)
- [x] English and Spanish UI
- [x] Live demo on Vercel: https://trato-alpha.vercel.app
- [x] Demo video: https://youtu.be/8MebDxlfi1Q

## Before mainnet

Trato runs on testnet only. These points are open:

- **Contract audit.** The contract verifies every linked escrow itself, but no outside party has audited it. Mainnet deals will be capped until one has.
- **Currency risk after payment.** The rate lock fixes the USDC amount, not its value in local currency. The seller carries that risk until cashing out; an anchor off-ramp (SEP-24) closes the gap.
- **Türkiye regulation.** A central bank regulation in force since 30 April 2021 bars using crypto assets in payments, and export proceeds must be brought into the country. A Turkish exporter paid in USDC may conflict with both. First pilots run between Latin American countries, with each country's rules checked first; Türkiye opens only after a lawyer's review, possibly through a licensed intermediary or anchor.

## License

MIT
