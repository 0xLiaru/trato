import { Client, type Deal, type MilestoneInput, type Quote } from "@/contracts/trato";
import type { AssembledTransaction, SignTransaction } from "@stellar/stellar-sdk/contract";
import { CONTRACTS, NETWORK, contractForDeal } from "./config";

export type { Deal, Quote, MilestoneInput };
export type DealStatusTag = Deal["status"]["tag"];

const baseOptions = {
  networkPassphrase: NETWORK.passphrase,
  rpcUrl: NETWORK.rpcUrl,
};

const readers = new Map<string, Client>();

/** Read-only client: calls are simulated, nothing is signed or sent. */
export function readClient(contractId: string = CONTRACTS.trato): Client {
  let reader = readers.get(contractId);
  if (!reader) {
    reader = new Client({ ...baseOptions, contractId });
    readers.set(contractId, reader);
  }
  return reader;
}

/** Client that signs with the connected wallet. Pass the deal id to act on an existing deal. */
export function writeClient(publicKey: string, signTransaction: SignTransaction, dealId?: bigint): Client {
  const contractId = dealId === undefined ? CONTRACTS.trato : contractForDeal(dealId);
  return new Client({ ...baseOptions, contractId, publicKey, signTransaction });
}

export async function getDeal(id: bigint): Promise<Deal> {
  const tx = await readClient(contractForDeal(id)).get_deal({ deal_id: id });
  return tx.result;
}

export async function dealCount(): Promise<bigint> {
  const tx = await readClient().deal_count();
  return BigInt(tx.result);
}

export async function getQuote(currency: string, invoiceAmount: bigint): Promise<Quote> {
  const tx = await readClient().quote({ currency, invoice_amount: invoiceAmount });
  // A failed simulation (e.g. a stale price) leaves `result` empty instead of throwing.
  const sim = tx.simulation as { error?: string } | undefined;
  if (sim?.error) throw new Error(sim.error);
  const q = tx.result as Quote | undefined;
  if (!q || q.rate === undefined) throw new Error("Quote unavailable.");
  return q;
}

/** Loads the latest `limit` deals, newest first. */
export async function listDeals(limit = 50): Promise<Deal[]> {
  const count = Number(await dealCount());
  const ids = Array.from({ length: Math.min(count, limit) }, (_, i) => BigInt(count - i));
  const deals = await Promise.all(ids.map((id) => getDeal(id).catch(() => null)));
  return deals.filter((d): d is Deal => d !== null);
}

export interface SentResult<T> {
  result: T;
  hash?: string;
}

/** Signs and submits a prepared contract call, returning its result and tx hash. */
export async function submit<T>(tx: AssembledTransaction<T>): Promise<SentResult<T>> {
  const sent = await tx.signAndSend();
  return { result: sent.result, hash: sent.sendTransactionResponse?.hash };
}

const ERROR_TEXT: Record<number, string> = {
  1: "This currency is not supported.",
  2: "No exchange rate is available for this currency right now.",
  3: "The exchange rate is stale. The oracle has not been updated recently; try again in a few minutes.",
  4: "The amount is not valid.",
  5: "Milestones must be named and their shares must add up to 100%.",
  6: "Seller, buyer and arbiter must be three different accounts.",
  7: "Quote validity must be between 5 minutes and 7 days.",
  8: "Deal not found.",
  9: "This action is not available in the deal's current status.",
  10: "The locked quote has expired. The seller needs to re-quote at the current rate.",
  11: "The current quote is still valid; re-quote is possible only after it expires.",
  12: "Milestone not found.",
  13: "Only the seller or the buyer of this deal can do this.",
  14: "The amount is too large.",
  15: "This address is not a Trustless Work escrow.",
  16: "The escrow's buyer, seller or arbiter differ from this deal.",
  17: "The escrow does not hold USDC.",
  18: "The escrow's milestone amounts differ from the locked terms.",
  19: "The escrow's platform fee or fee account is not Trato's.",
  20: "This escrow is already used by another deal or already paid out.",
  21: "The deal can be closed only after every milestone is released or resolved in the escrow.",
};

/** Turns contract, wallet and RPC errors into a sentence a user can act on. */
export function describeError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const m = text.match(/Error\(Contract, #(\d+)\)/);
  if (m) return ERROR_TEXT[Number(m[1])] ?? `Contract error #${m[1]}.`;
  if (/User declined|rejected|denied/i.test(text)) return "The signature request was declined in the wallet.";
  if (/insufficient|underfunded|op_underfunded/i.test(text)) return "The account does not have enough XLM to pay the network fee.";
  if (/not found|Account not found/i.test(text) && /account/i.test(text))
    return "This account does not exist on testnet yet. Fund it with Friendbot first.";
  return text.length > 300 ? text.slice(0, 300) + "…" : text;
}

export const STATUS_LABEL: Record<DealStatusTag, string> = {
  Proposed: "Waiting for buyer",
  Accepted: "Accepted · awaiting escrow",
  Active: "In progress",
  Completed: "Completed",
  Cancelled: "Cancelled",
};
