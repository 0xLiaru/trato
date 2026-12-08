// Passkey accounts: sign in with Face ID / Touch ID / Windows Hello, no browser extension.
//
// The account is a classic Stellar account (G-address), so it works everywhere a normal
// wallet does: the Trato contract, Trustless Work escrows, USDC trustlines and the DEX.
// Its ed25519 key is never stored. It is derived from the passkey's WebAuthn PRF output
// (a secret the authenticator computes only after the user verifies), so the same passkey
// opens the same account on any device it syncs to (iCloud Keychain, Google Password Manager).

import { Keypair } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { HORIZON_URL } from "./config";

/** Fixed PRF input: changing it would change every account, so it is versioned. */
const PRF_SALT = new TextEncoder().encode("trato/stellar-account/v1");
const HKDF_INFO = new TextEncoder().encode("trato ed25519 seed v1");

export const NO_PRF_MESSAGE =
  "This passkey provider cannot derive keys (WebAuthn PRF). Use Chrome, Edge or Safari with iCloud Keychain, " +
  "Google Password Manager or a recent security key.";

export interface PasskeyAccount {
  credentialId: string;
  keypair: Keypair;
}

export function passkeySupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

// The browser `buffer` polyfill has no "base64url" encoding, so convert from plain base64.
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(new Uint8Array(bytes)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) =>
  new Uint8Array(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="), "base64"));
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

/** WebAuthn PRF is newer than the DOM typings in some TypeScript versions. */
const prfExtension = () =>
  ({ prf: { eval: { first: PRF_SALT } } }) as unknown as AuthenticationExtensionsClientInputs;

function prfOutput(cred: PublicKeyCredential): ArrayBuffer | undefined {
  const ext = cred.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
  return ext.prf?.results?.first;
}

async function deriveKeypair(prf: ArrayBuffer): Promise<Keypair> {
  const base = await crypto.subtle.importKey("raw", prf, "HKDF", false, ["deriveBits"]);
  const seed = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: HKDF_INFO },
    base,
    256,
  );
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}

function describe(e: unknown): Error {
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) {
    return new Error("Passkey request was cancelled.");
  }
  return e instanceof Error ? e : new Error(String(e));
}

/** Creates a new passkey and the Stellar account derived from it. */
export async function createPasskey(name: string): Promise<PasskeyAccount> {
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { name: "Trato" },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        extensions: prfExtension(),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw describe(e);
  }
  if (!cred) throw new Error("No passkey was created.");
  const credentialId = b64url(cred.rawId);
  const out = prfOutput(cred);
  // Several authenticators only enable PRF at creation; the value comes with the first assertion.
  if (!out) return unlockPasskey(credentialId);
  return { credentialId, keypair: await deriveKeypair(out) };
}

/**
 * Asks for a passkey and re-derives its Stellar key. Without a credential id the browser
 * offers every Trato passkey on this device (sign in on a new device).
 */
export async function unlockPasskey(credentialId?: string): Promise<PasskeyAccount> {
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: challenge(),
        userVerification: "required",
        allowCredentials: credentialId ? [{ type: "public-key", id: fromB64url(credentialId) }] : [],
        extensions: prfExtension(),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw describe(e);
  }
  if (!cred) throw new Error("No passkey was selected.");
  const out = prfOutput(cred);
  if (!out) throw new Error(NO_PRF_MESSAGE);
  return { credentialId: b64url(cred.rawId), keypair: await deriveKeypair(out) };
}

/** Testnet only: creates the account with Friendbot if it does not exist yet. */
export async function ensureFunded(address: string): Promise<void> {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (res.ok) return;
  const fb = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`);
  if (!fb.ok) throw new Error("Could not fund the new account on testnet (Friendbot). Try again in a minute.");
}
