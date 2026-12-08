// Testnet USDC helpers: trustline, balance and an XLM -> USDC swap on the testnet DEX,
// so demo accounts can get test USDC without a faucet.

import { Asset, BASE_FEE, Horizon, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import type { SignTransaction } from "@stellar/stellar-sdk/contract";
import { HORIZON_URL, NETWORK, USDC } from "./config";

const horizon = new Horizon.Server(HORIZON_URL);
export const usdcAsset = new Asset(USDC.code, USDC.issuer);

export interface UsdcStatus {
  exists: boolean;
  xlm: number;
  hasTrustline: boolean;
  usdc: number;
}

export async function usdcStatus(address: string): Promise<UsdcStatus> {
  try {
    const acc = await horizon.loadAccount(address);
    const xlm = Number(acc.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
    const line = acc.balances.find(
      (b) => "asset_code" in b && b.asset_code === USDC.code && "asset_issuer" in b && b.asset_issuer === USDC.issuer,
    );
    return { exists: true, xlm, hasTrustline: !!line, usdc: Number(line?.balance ?? 0) };
  } catch {
    return { exists: false, xlm: 0, hasTrustline: false, usdc: 0 };
  }
}

async function signAndSubmit(
  address: string,
  sign: SignTransaction,
  build: (b: TransactionBuilder) => TransactionBuilder,
): Promise<string> {
  const account = await horizon.loadAccount(address);
  const tx = build(new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase }))
    .setTimeout(120)
    .build();
  const { signedTxXdr } = await sign(tx.toXDR(), { networkPassphrase: NETWORK.passphrase, address });
  const signed = TransactionBuilder.fromXDR(signedTxXdr, NETWORK.passphrase);
  const res = await horizon.submitTransaction(signed);
  return res.hash;
}

export function addUsdcTrustline(address: string, sign: SignTransaction): Promise<string> {
  return signAndSubmit(address, sign, (b) => b.addOperation(Operation.changeTrust({ asset: usdcAsset })));
}

/** Estimated XLM needed to receive `usdc` on the testnet DEX (adds 5% headroom). */
export async function xlmNeededFor(usdc: number): Promise<number | null> {
  const paths = await horizon
    .strictReceivePaths([Asset.native()], usdcAsset, usdc.toFixed(7))
    .call()
    .catch(() => null);
  const best = paths?.records?.[0];
  return best ? Number(best.source_amount) * 1.05 : null;
}

/** Buys exactly `usdc` with XLM on the testnet DEX. Testnet only. */
export async function buyTestUsdc(address: string, usdc: number, sign: SignTransaction): Promise<string> {
  const maxXlm = await xlmNeededFor(usdc);
  if (!maxXlm) throw new Error("Not enough liquidity on the testnet DEX for that amount.");
  return signAndSubmit(address, sign, (b) =>
    b.addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: maxXlm.toFixed(7),
        destination: address,
        destAsset: usdcAsset,
        destAmount: usdc.toFixed(7),
        path: [],
      }),
    ),
  );
}
