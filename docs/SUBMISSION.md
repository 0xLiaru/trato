# Build Your Bridge: submission texts

Copy-ready answers for the submission form.

| Field | Value |
|---|---|
| Project name | Trato |
| Challenge | Build Your Bridge (cross-border payments, LatAm + Türkiye) |
| Repository | https://github.com/0xLiaru/trato |
| Live demo | https://trato-alpha.vercel.app |
| Demo video | https://youtu.be/8MebDxlfi1Q |
| Builder profile | https://demo.stellarpassport.xyz/builder/0xLiaru |
| GitHub | https://github.com/0xLiaru |

## One-line pitch

Trade deals across Latin America and Türkiye: invoice in your own currency, settle in USDC, with the exchange rate locked on-chain and payment released milestone by milestone.

## What does it do?

South America has no common currency. A Chilean exporter selling to Brazil, or a Turkish exporter selling to Mexico, waits days for a SWIFT wire, loses 2–4% to the FX spread, carries currency risk between invoice and payment, and has no guarantee that the buyer pays once the goods have shipped. Letters of credit fix that for large companies but cost too much for small ones.

Trato replaces that with one shared deal on Stellar:

1. **Invoice in local currency.** The seller creates a deal in pesos, reais, soles or lira (7 currencies: ARS, BRL, CLP, COP, MXN, PEN, TRY) and splits it into milestones such as 30% on shipment and 70% on delivery.
2. **Rate locked on-chain.** The contract reads the FX rate from the Reflector oracle, rejects prices older than 30 minutes and fixes the USDC amount. Once the buyer accepts, that amount no longer moves; the seller carries the USDC-to-local currency risk until cashing out.
3. **Milestone escrow.** The buyer funds a Trustless Work escrow in USDC. Each milestone is paid to the seller when the buyer approves it; if they disagree, an arbiter splits that milestone.
4. **Proof of delivery.** Shipping documents (bill of lading, air waybill) are hashed in the browser and the SHA-256 is stamped on the deal. Anyone can later drop the file on the deal page and check that it is the exact document that was stamped.
5. **No crypto setup.** Users sign in with a passkey (Face ID, Touch ID, Windows Hello). No extension, no seed phrase; Freighter also works.

Every step shows up in an on-chain activity timeline that links each event to its transaction. The app is available in English and Spanish.

Cost: 0.8% in total (0.5% Trato fee + 0.3% Trustless Work), plus a network fee under a cent, against $25–50 plus a 2–4% FX spread for a bank wire. Settlement takes seconds per milestone instead of days.

It runs end to end on testnet today. Deal #2 (500,000 TRY → 9,795.10 USDC, Malatya → São Paulo) went through every step: rate lock, acceptance, escrow, funding, milestone 1 approved and paid, milestone 2 disputed and split 50/50 by the arbiter, deal completed.

## How does it use Stellar?

- **Soroban smart contracts (Rust).** The `trato` contract holds every deal: parties, invoice, milestones, the locked rate with its oracle timestamp, the linked escrow, and the SHA-256 stamps of the shipping documents. It enforces the flow (create → accept → link escrow → evidence → complete), quote expiry and re-quoting, and emits an event for each step. 24 unit tests.
- **Escrow verified by the contract.** `link_escrow` accepts an address only if it runs Trustless Work's escrow code (Wasm hash), its parties, USDC asset and milestone amounts match the deal, its fee account and fee are Trato's, and it backs no other deal. `complete_deal` reads the escrow and refuses until every milestone is released or resolved. Deals 1–11 live in the first contract, which did not check this.
- **Reflector oracle.** The contract itself calls Reflector's FX feed (`lastprice`) when a deal is created or re-quoted, so nobody can quote a rate by hand. ARS, BRL and MXN come from Reflector's testnet oracle.
- **SEP-40 proxy oracle + relayer.** TRY, CLP, COP and PEN only exist on Reflector mainnet. A second Soroban contract, `fx-proxy`, routes each currency to its source; a relayer (GitHub Actions) copies the mainnet prices with their original timestamps, so the staleness check still means something. On mainnet the deal contract would read Reflector directly. 6 unit tests.
- **Trustless Work escrow.** One multi-release escrow per deal holds the USDC. The app deploys it with the locked milestone amounts, the buyer funds it, and milestones are marked delivered, approved, released, disputed and resolved through it. Trato's 0.5% platform fee is set on the escrow and taken on release.
- **USDC on Stellar.** Settlement asset (Circle's testnet USDC). The app adds trustlines and, on testnet, can swap XLM for USDC on the DEX so a buyer can fund a deal.
- **Passkeys.** The Stellar key is derived from the passkey with WebAuthn PRF and HKDF, kept only in memory and re-derived on sign-in; new accounts are funded with Friendbot.
- **Stellar RPC events.** The activity timeline is built from the contract's and the escrow's events, each linked to Stellar Expert.

Testnet contracts:

- `trato`: `CCLU425XKTMWJM46MP65KO5YM6GULQ52HFVISS35FEHNSGZPENPSMZSD`
- `trato` v1 (deals 1–11): `CDJYYJGBNOCWCYVH4LI4CXNJURLI7GMKNMYDRNKCQVL7Y2SZ7PWGE3FP`
- `fx-proxy`: `CA5IHH725PEPIGQJPAHIXBLXW5ANHHMRVCQ2IHUHFGTCBRGVIQUJGYF6`
- Reflector FX (testnet): `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`
- Deal #2 escrow: `CBESJPGRVBCJBGXSGSLXYMD7YVEC37ZOJM2K45MI7TMFBF2ICZLBJRJL`

## Before mainnet

- **Contract audit.** The contract verifies every linked escrow itself, but no outside party has audited it. Mainnet deals will be capped until one has.
- **Currency risk after payment.** The rate lock fixes the USDC amount, not its value in local currency. The seller carries that risk until cashing out; an anchor off-ramp (SEP-24) closes the gap.
- **Türkiye regulation.** A central bank regulation in force since 30 April 2021 bars using crypto assets in payments, and export proceeds must be brought into the country. A Turkish exporter paid in USDC may conflict with both. First pilots run between Latin American countries, with each country's rules checked first; Türkiye opens only after a lawyer's review, possibly through a licensed intermediary or anchor.

## What's next

- Mainnet: point the deal contract straight at Reflector mainnet and drop the proxy.
- Arbitration: a panel or multisig arbiter instead of a single account, with the decision's reasoning stored on-chain.
- Anchors (SEP-24) so the seller can cash out USDC to local currency in the same app.
- Portuguese UI for Brazil.
