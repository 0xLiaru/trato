"use client";

import {
  getNetworkDetails,
  isConnected as freighterInstalled,
  requestAccess,
  signTransaction as freighterSign,
} from "@stellar/freighter-api";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { SignTransaction } from "@stellar/stellar-sdk/contract";
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { NETWORK } from "./config";

export type WalletKind = "freighter" | "dev";

export interface DevAccount {
  label: string;
  address: string;
}

interface WalletState {
  address: string | null;
  kind: WalletKind | null;
  label: string | null;
  connecting: boolean;
  error: string | null;
  devAccounts: DevAccount[];
  connectFreighter: () => Promise<void>;
  connectDev: (address: string) => void;
  disconnect: () => void;
  signTransaction: SignTransaction;
}

const WalletContext = createContext<WalletState | null>(null);
const STORAGE_KEY = "trato.wallet";

/**
 * Local development only: NEXT_PUBLIC_DEV_ACCOUNTS="seller:S...,buyer:S..." lets you
 * act as several testnet accounts without a browser wallet. Ignored in production builds.
 */
function loadDevKeys(): Map<string, { label: string; kp: Keypair }> {
  const map = new Map<string, { label: string; kp: Keypair }>();
  if (process.env.NODE_ENV !== "development") return map;
  const raw = process.env.NEXT_PUBLIC_DEV_ACCOUNTS ?? "";
  for (const entry of raw.split(",")) {
    const [label, secret] = entry.split(":").map((s) => s?.trim());
    if (!label || !secret) continue;
    try {
      const kp = Keypair.fromSecret(secret);
      map.set(kp.publicKey(), { label, kp });
    } catch {
      // ignore malformed entries
    }
  }
  return map;
}

// The connected session lives in localStorage so it survives reloads and syncs across tabs.
const SESSION_EVENT = "trato:wallet";

function subscribeSession(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(SESSION_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(SESSION_EVENT, onChange);
  };
}

function writeSession(address: string | null, kind: WalletKind | null) {
  if (address && kind) localStorage.setItem(STORAGE_KEY, JSON.stringify({ address, kind }));
  else localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(SESSION_EVENT));
}

function parseSession(raw: string | null): { address: string; kind: WalletKind } | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { address?: unknown; kind?: unknown };
    if (typeof s.address === "string" && (s.kind === "freighter" || s.kind === "dev")) {
      return { address: s.address, kind: s.kind };
    }
  } catch {
    // fall through
  }
  return null;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const devKeys = useMemo(() => loadDevKeys(), []);
  const devAccounts = useMemo(
    () => Array.from(devKeys, ([address, { label }]) => ({ address, label })),
    [devKeys],
  );

  const raw = useSyncExternalStore(
    subscribeSession,
    () => localStorage.getItem(STORAGE_KEY),
    () => null,
  );
  const session = useMemo(() => {
    const s = parseSession(raw);
    return s && (s.kind !== "dev" || devKeys.has(s.address)) ? s : null;
  }, [raw, devKeys]);
  const address = session?.address ?? null;
  const kind = session?.kind ?? null;

  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);


  const connectFreighter = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const installed = await freighterInstalled();
      if (!installed.isConnected) {
        throw new Error("Freighter is not installed. Get it at freighter.app, then reload this page.");
      }
      const access = await requestAccess();
      if (access.error || !access.address) {
        throw new Error(access.error?.message ?? "Access to Freighter was not granted.");
      }
      const net = await getNetworkDetails();
      if (!net.error && net.networkPassphrase !== NETWORK.passphrase) {
        throw new Error("Freighter is on another network. Switch it to Testnet and try again.");
      }
      writeSession(access.address, "freighter");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  }, []);

  const connectDev = useCallback(
    (a: string) => {
      if (devKeys.has(a)) {
        setError(null);
        writeSession(a, "dev");
      }
    },
    [devKeys],
  );

  const disconnect = useCallback(() => writeSession(null, null), []);

  const signTransaction = useCallback<SignTransaction>(
    async (xdr, opts) => {
      if (!address || !kind) throw new Error("Connect a wallet first.");
      if (kind === "dev") {
        const entry = devKeys.get(address);
        if (!entry) throw new Error("Unknown dev account.");
        const tx = TransactionBuilder.fromXDR(xdr, opts?.networkPassphrase ?? NETWORK.passphrase);
        tx.sign(entry.kp);
        return { signedTxXdr: tx.toXDR(), signerAddress: address };
      }
      const res = await freighterSign(xdr, {
        networkPassphrase: opts?.networkPassphrase ?? NETWORK.passphrase,
        address,
      });
      if (res.error) throw new Error(res.error.message ?? "Signing failed.");
      return { signedTxXdr: res.signedTxXdr, signerAddress: res.signerAddress };
    },
    [address, kind, devKeys],
  );

  const label = kind === "dev" && address ? (devKeys.get(address)?.label ?? null) : null;

  const value: WalletState = {
    address,
    kind,
    label,
    connecting,
    error,
    devAccounts,
    connectFreighter,
    connectDev,
    disconnect,
    signTransaction,
  };
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
