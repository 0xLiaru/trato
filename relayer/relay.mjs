// Relays FX prices from Reflector's MAINNET FX oracle to Trato's TESTNET FX proxy.
//
// Reflector's testnet FX oracle does not quote TRY, CLP, COP or PEN, but its mainnet one
// does. This script reads those prices on mainnet (a free read-only simulation, no account
// or fees needed) and pushes them, with their original timestamps, to the fx-proxy contract
// on testnet. The proxy skips prices that are not newer, so it is safe to run on a schedule.
//
// Env:
//   PROXY_ID        fx-proxy contract id on testnet (required unless --dry-run)
//   RELAYER_SECRET  secret key of the relayer account set in the proxy (required unless --dry-run)
//   SYMBOLS         comma-separated currencies (default: TRY,CLP,COP,PEN)
//   MAINNET_FX      Reflector mainnet FX oracle (default below)
//   MAINNET_RPC / TESTNET_RPC  RPC endpoints (defaults below)
//
// Usage: npm run relay    |    npm run read   (prints mainnet prices only)

import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  rpc,
  scValToNative,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";

const MAINNET_FX =
  process.env.MAINNET_FX ?? "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC";
const MAINNET_RPC = process.env.MAINNET_RPC ?? "https://mainnet.sorobanrpc.com";
const TESTNET_RPC = process.env.TESTNET_RPC ?? "https://soroban-testnet.stellar.org";
const SYMBOLS = (process.env.SYMBOLS ?? "TRY,CLP,COP,PEN")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);
const DRY_RUN = process.argv.includes("--dry-run");

const otherAsset = (code) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(code)]);

/** Reads lastprice for every symbol from the mainnet oracle via simulation. */
async function readMainnetPrices() {
  const server = new rpc.Server(MAINNET_RPC);
  const oracle = new Contract(MAINNET_FX);
  // Simulation needs a syntactically valid source account; it does not have to exist.
  const source = new Account(Keypair.random().publicKey(), "0");

  const prices = [];
  for (const code of SYMBOLS) {
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
      .addOperation(oracle.call("lastprice", otherAsset(code)))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) {
      throw new Error(`mainnet lastprice(${code}) failed: ${sim.error ?? "unknown error"}`);
    }
    const value = scValToNative(sim.result.retval);
    if (!value) {
      console.warn(`- ${code}: no price on mainnet, skipped`);
      continue;
    }
    prices.push({ symbol: code, price: BigInt(value.price), timestamp: BigInt(value.timestamp) });
  }
  return prices;
}

/** Encodes Vec<MirrorPrice>; struct fields must be sorted by name in the ScMap. */
function encodePrices(prices) {
  return xdr.ScVal.scvVec(
    prices.map((p) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("price"),
          val: nativeToScVal(p.price, { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("symbol"),
          val: xdr.ScVal.scvSymbol(p.symbol),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("timestamp"),
          val: nativeToScVal(p.timestamp, { type: "u64" }),
        }),
      ]),
    ),
  );
}

async function pushToTestnet(prices) {
  const proxyId = required("PROXY_ID");
  const relayer = Keypair.fromSecret(required("RELAYER_SECRET"));
  const server = new rpc.Server(TESTNET_RPC);
  const account = await server.getAccount(relayer.publicKey());

  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(proxyId).call("push_prices", encodePrices(prices)))
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(tx);
  prepared.sign(relayer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`send failed: ${JSON.stringify(sent.errorResult ?? sent)}`);
  }
  const result = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`transaction ${sent.hash} ended with status ${result.status}`);
  }
  const updated = result.returnValue ? scValToNative(result.returnValue) : "?";
  return { hash: sent.hash, updated };
}

function required(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

function format(p) {
  const usd = Number(p.price) / 1e14;
  const age = Math.round(Date.now() / 1000 - Number(p.timestamp));
  return `${p.symbol}: 1 ${p.symbol} = ${usd.toPrecision(6)} USD (1 USD = ${(1 / usd).toFixed(2)} ${p.symbol}), ${age}s old`;
}

const prices = await readMainnetPrices();
for (const p of prices) console.log("- " + format(p));
if (DRY_RUN || prices.length === 0) process.exit(0);

const { hash, updated } = await pushToTestnet(prices);
console.log(`pushed to testnet proxy: ${updated} updated, tx ${hash}`);
