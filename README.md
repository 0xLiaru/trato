# Trato

**Trade deals across LatAm and Türkiye: invoice in your currency, settle in USDC.**

Trato is a cross-border trade payment app built on [Stellar](https://stellar.org) and [Soroban](https://developers.stellar.org/docs/build/smart-contracts/overview), built for the [Build Your Bridge Hackathon](https://demo.stellarpassport.xyz/hackathons/build-your-bridge-hackathon).

> 🚧 Work in progress: being built during the hackathon (Dec 8 – 20, 2026).

## The problem

South America has no common currency. A Chilean exporter selling to Peru or Brazil, or a Turkish exporter selling to Mexico, pays the cost of slow, expensive bank wires (SWIFT), takes exchange-rate risk between invoice and payment, and has no guarantee the buyer will pay after the goods ship. Letters of credit solve that for large companies but are too costly for small ones.

## How Trato works

1. **Invoice in local currency.** The seller creates a deal in their own currency (for example 5,000,000 CLP).
2. **Rate locked on-chain.** A Soroban contract reads the FX rate from the [Reflector](https://reflector.network) oracle and locks the USDC amount, so neither side carries currency risk.
3. **Milestone escrow.** The buyer funds the deal in USDC. Funds are held in a [Trustless Work](https://www.trustlesswork.com) escrow and released per milestone (for example 30% on shipment, 70% on delivery), with an arbiter for disputes.
4. **No seed phrases.** Users sign in with passkeys (Face ID or fingerprint) via [Passkey Kit](https://github.com/kalepail/passkey-kit).

Supported invoice currencies: ARS, CLP, COP, BRL, PEN, MXN, TRY.

## Stellar tools used

| Tool | Role in Trato |
|---|---|
| Soroban | Deal registry contract: invoice, milestones, locked FX rate |
| Reflector | On-chain FX rates (local currency to USD) |
| Trustless Work | Milestone-based USDC escrow |
| Passkey Kit | Seedless smart-wallet onboarding |
| USDC on Stellar | Settlement asset |

## Repository layout

```
contracts/   Soroban smart contracts (Rust)
app/         Web app (Next.js, TypeScript)
```

## Status

- [ ] Soroban deal contract with Reflector rate lock
- [ ] Trustless Work escrow integration
- [ ] Web app: create deal, fund, milestones, release
- [ ] Passkey sign-in
- [ ] English and Spanish UI
- [ ] Testnet deployment and live demo

## License

MIT
