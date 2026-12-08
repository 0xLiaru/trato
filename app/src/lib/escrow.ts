// Trustless Work multi-release escrow, through the server-side proxy at /api/tw.
// Every write returns an unsigned transaction that the connected wallet signs; the
// signed XDR is then submitted through Trustless Work's send-transaction helper.

import type { SignTransaction } from "@stellar/stellar-sdk/contract";
import { NETWORK, PLATFORM_ADDRESS, PLATFORM_FEE_BPS, USDC, USDC_DECIMALS } from "./config";
import type { Deal } from "./trato";

export interface EscrowMilestone {
  description: string;
  amount: number;
  receiver: string;
  status?: string;
  evidence?: string;
  flags?: { approved?: boolean; disputed?: boolean; released?: boolean; resolved?: boolean };
}

export interface EscrowInfo {
  contractId?: string;
  engagementId: string;
  title: string;
  balance?: number;
  milestones: EscrowMilestone[];
  roles: {
    approver: string;
    serviceProvider: string;
    platformAddress: string;
    releaseSigner: string;
    disputeResolver: string;
  };
  trustline: { address: string; symbol?: string; name?: string };
  platformFee?: number;
}

interface TwResponse {
  status?: "SUCCESS" | "FAILED";
  message?: string | string[];
  details?: unknown;
  unsignedTransaction?: string;
  contractId?: string;
  escrow?: EscrowInfo;
}

async function call(path: string, body?: unknown): Promise<TwResponse> {
  const res = await fetch(`/api/tw/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: TwResponse = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }
  if (!res.ok || data.status === "FAILED") {
    const msg = Array.isArray(data.message) ? data.message.join("; ") : data.message;
    const details = data.details ? ` (${JSON.stringify(data.details)})` : "";
    throw new Error(`Trustless Work: ${msg ?? `HTTP ${res.status}`}${details}`);
  }
  return data;
}

/** Requests an unsigned tx, signs it with the wallet and submits it via Trustless Work. */
async function signAndSend(
  path: string,
  body: Record<string, unknown>,
  signer: string,
  sign: SignTransaction,
): Promise<TwResponse> {
  const { unsignedTransaction } = await call(path, body);
  if (!unsignedTransaction) throw new Error("Trustless Work did not return a transaction to sign.");
  const { signedTxXdr } = await sign(unsignedTransaction, {
    networkPassphrase: NETWORK.passphrase,
    address: signer,
  });
  return call("helper/send-transaction", { signedXdr: signedTxXdr });
}

export async function escrowConfigured(): Promise<boolean> {
  try {
    const res = await fetch("/api/tw/status");
    return ((await res.json()) as { configured?: boolean }).configured === true;
  } catch {
    return false;
  }
}

/** USDC with 7 decimals -> the decimal number Trustless Work expects. */
export const usdcToNumber = (units: bigint): number => Number(units) / 10 ** USDC_DECIMALS;

export const engagementIdFor = (deal: Deal) => `trato-deal-${deal.id.toString()}`;

/**
 * Deploys a multi-release escrow mirroring the deal's locked milestones:
 * seller = service provider and receiver, buyer = approver and release signer,
 * arbiter = dispute resolver. Returns the new escrow contract id.
 */
export async function deployEscrow(deal: Deal, signer: string, sign: SignTransaction): Promise<string> {
  const body = {
    signer,
    engagementId: engagementIdFor(deal),
    title: `Trato deal #${deal.id.toString()}`,
    description: deal.reference,
    roles: {
      approver: deal.buyer,
      serviceProvider: deal.seller,
      platformAddress: PLATFORM_ADDRESS,
      releaseSigner: deal.buyer,
      disputeResolver: deal.arbiter,
    },
    platformFee: PLATFORM_FEE_BPS / 100, // percent, e.g. 0.5
    milestones: deal.milestones.map((m) => ({
      description: m.title,
      amount: usdcToNumber(m.usdc_amount),
      receiver: deal.seller,
    })),
    trustline: { address: USDC.issuer, symbol: USDC.code },
  };
  const res = await signAndSend("deployer/multi-release", body, signer, sign);
  if (!res.contractId) throw new Error("Trustless Work did not return the escrow contract id.");
  return res.contractId;
}

export async function getEscrow(contractId: string): Promise<EscrowInfo | null> {
  const data = (await call(
    `helper/get-escrow-by-contract-ids?contractIds%5B%5D=${encodeURIComponent(contractId)}&validateOnChain=true`,
  )) as unknown;
  const list = Array.isArray(data) ? (data as EscrowInfo[]) : [];
  return list[0] ?? null;
}

export const fundEscrow = (contractId: string, amount: number, signer: string, sign: SignTransaction) =>
  signAndSend("escrow/multi-release/fund-escrow", { contractId, signer, amount }, signer, sign);

export const markMilestoneDone = (
  contractId: string,
  index: number,
  evidence: string,
  serviceProvider: string,
  sign: SignTransaction,
) =>
  signAndSend(
    "escrow/multi-release/change-milestone-status",
    { contractId, milestoneIndex: String(index), newStatus: "Completed", newEvidence: evidence, serviceProvider },
    serviceProvider,
    sign,
  );

export const approveMilestone = (contractId: string, index: number, approver: string, sign: SignTransaction) =>
  signAndSend("escrow/multi-release/approve-milestone", { contractId, milestoneIndex: String(index), approver }, approver, sign);

export const releaseMilestone = (contractId: string, index: number, releaseSigner: string, sign: SignTransaction) =>
  signAndSend(
    "escrow/multi-release/release-milestone-funds",
    { contractId, milestoneIndex: String(index), releaseSigner },
    releaseSigner,
    sign,
  );

export const disputeMilestone = (contractId: string, index: number, signer: string, sign: SignTransaction) =>
  signAndSend("escrow/multi-release/dispute-milestone", { contractId, milestoneIndex: String(index), signer }, signer, sign);

export const resolveDispute = (
  contractId: string,
  index: number,
  disputeResolver: string,
  distributions: { address: string; amount: number }[],
  sign: SignTransaction,
) =>
  signAndSend(
    "escrow/multi-release/resolve-milestone-dispute",
    { contractId, milestoneIndex: String(index), disputeResolver, distributions },
    disputeResolver,
    sign,
  );

/** True when the escrow's roles, asset and milestone amounts match the deal's locked terms. */
export function matchesDeal(escrow: EscrowInfo, deal: Deal): boolean {
  const r = escrow.roles;
  if (r.approver !== deal.buyer || r.serviceProvider !== deal.seller || r.disputeResolver !== deal.arbiter) return false;
  if (escrow.trustline.address !== USDC.contract && escrow.trustline.address !== USDC.issuer) return false;
  if (escrow.milestones.length !== deal.milestones.length) return false;
  return escrow.milestones.every(
    (m, i) =>
      Math.abs(m.amount - usdcToNumber(deal.milestones[i].usdc_amount)) < 1e-6 && m.receiver === deal.seller,
  );
}

export type MilestoneStage = "pending" | "done" | "approved" | "released" | "disputed" | "resolved";

export function stageOf(m: EscrowMilestone): MilestoneStage {
  const f = m.flags ?? {};
  if (f.resolved) return "resolved";
  if (f.released) return "released";
  if (f.disputed) return "disputed";
  if (f.approved) return "approved";
  if (m.status && m.status.toLowerCase() !== "pending" && m.status.toLowerCase() !== "peding") return "done";
  return "pending";
}
