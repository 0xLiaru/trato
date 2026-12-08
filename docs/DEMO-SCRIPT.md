# Demo video script (about 3 minutes)

Target length 2:45–3:30; the form allows 2–4 minutes.

## Before recording

- Record on the local build (`cd app && npm run dev`, http://localhost:3000). It has the three **Demo roles** (seller, buyer, arbiter) in the wallet menu, so you can switch sides in one click. The live site only offers passkey and Freighter.
- Open two tabs in advance:
  - deal **#2**: the completed deal with the dispute.
  - deal **#5**: the roses deal, milestone 1 paid.
- Keep `app/public/demo/air-waybill-PO-CO-3391.txt` on the desktop for the "verify a document" moment.
- Have a quick passkey ready (Windows Hello PIN or fingerprint) for the sign-in scene.
- Browser zoom 110–125% so text is readable in the video. Hide bookmarks, close other tabs.
- The relayer must be running so TRY/CLP/COP/PEN quotes are fresh. Check that the "Rates the contract would lock now" list on the home page shows no "rate stale" before you start.

## Scenes

### 1. The problem (0:00–0:20) · Home page, top

> "South America has no common currency. An exporter in Chile or Türkiye waits days for a bank wire, loses a few percent on the exchange rate, and has no guarantee the buyer pays after the goods ship. Trato fixes that on Stellar."

Show: the hero and the deal ticket (500,000 TRY → 9,795.10 USDC).

### 2. How it works (0:20–0:40) · scroll the home page

> "The seller invoices in their own currency. The Soroban contract reads the rate from the Reflector oracle and locks the USDC amount. The buyer pays into a Trustless Work escrow, released milestone by milestone."

Show: the four steps, then the live rates list ("these are the rates the contract would lock right now, read live from testnet").

### 3. Sign in with a passkey (0:40–0:55)

> "No extension, no seed phrase: you create an account with Face ID or Windows Hello, and the Stellar key is derived from the passkey."

Show: *Connect wallet → Create account with passkey*, confirm with Windows Hello, then the connected address. Afterwards switch to *Demo roles → seller* for the rest of the walkthrough.

### 4. Create a deal (0:55–1:25) · New deal

> "I'm a Colombian flower exporter. I invoice 10 million pesos, split 50/50 between the air waybill and delivery in Istanbul."

Show:

1. Fill the form:
   - Currency COP, amount 10,500,000.
   - Reference.
   - Buyer: the **use demo buyer** chip.
   - Preset 50 / 50.
2. Point at the right panel: the USDC amount, the rate and oracle timestamp, and the fee lines.
3. Click *Create deal and lock rate*.

> "The contract has just fixed the USDC price from the oracle. This number won't move while the goods are in transit."

### 5. Buyer accepts and funds (1:25–2:00)

Switch to *buyer*.

> "The buyer in Istanbul sees the same deal and accepts the locked terms."

Show, as the buyer:

1. *Accept terms*.
2. *Open escrow*: two signatures, deploy and link.
3. *Fund escrow*.

> "The USDC now sits in a Trustless Work escrow, and the page checks that the escrow matches the locked terms."

Show the fee table: "0.5% Trato, 0.3% escrow, and what the seller receives".

### 6. Ship, prove, get paid (2:00–2:35)

Switch to *seller*.

> "The seller stamps the air waybill. Only its SHA-256 fingerprint goes on-chain; the file never leaves the computer."

Show, as the seller: *Choose document → Stamp on-chain*, then *Mark delivered*.

Switch to *buyer*. Show: *Approve and pay*.

> "Milestone one is paid in seconds."

Scroll to **Activity**:

> "Every step is a Stellar transaction. Here is the full history, each one linked to the explorer."

Click one tx link, so Stellar Expert opens.

### 7. Disputes and proof (2:35–3:05) · deal #2 tab

> "If the parties disagree, either side opens a dispute and the arbiter splits the milestone. Here the delivery milestone was split 50/50."

Show the milestone 2 badge "Resolved by arbiter" and the timeline entries.

On deal #5:

> "And anyone can verify a document."

Drop the air waybill file into *Verify a document*. The page shows a green match.

### 8. Close (3:05–3:25)

> "Trato is live on Stellar testnet, in English and Spanish."

Click **ES** in the header and let the page switch. Then scroll to *Under the hood*.

> "Soroban for the deal, Reflector for the rate, Trustless Work for the escrow, USDC for settlement. Invoice in your currency, settle in USDC. That's Trato."

End on the home page hero.

## Tips

- If a quote shows "rate stale", the relayer is behind. Use ARS, BRL or MXN, which come straight from Reflector testnet, or wait for the next relay.
- Trim the waiting time on transaction confirmations in the edit (each one takes about 5 seconds).
- If you go over 4 minutes, cut scene 7's dispute part to one sentence over the deal #2 badge.
