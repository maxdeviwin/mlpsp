
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const supabase = createClient(
  "https://plaljdbeujzrznwajqxq.supabase.co",
  "sb_publishable_QWiaHb7OgaqbwlZhLexJyQ_kcKb1Kbs"
);

const FUNCTION_NAME = "sol-payment-verify";
const CONFIG_CACHE_MS = 60_000;

export const PAY_QR_SRC = "img/sol-pay-qr.png?v=18";

let configCache = null;
let configFetchedAt = 0;
let configPromise = null;

export async function getPaymentConfig() {
  if (configCache && Date.now() - configFetchedAt < CONFIG_CACHE_MS) {
    return configCache;
  }

  if (!configPromise) {
    configPromise = supabase.functions
      .invoke(FUNCTION_NAME, {
        body: { action: "config" },
      })
      .then(({ data, error }) => {
        if (error) throw new Error(error.message || "Could not load payment settings");
        if (!data?.payAddress) throw new Error("Payment wallet was not returned");

        configCache = data;
        configFetchedAt = Date.now();
        return data;
      })
      .finally(() => {
        configPromise = null;
      });
  }

  return configPromise;
}


export async function getPayAddress() {
  const config = await getPaymentConfig();
  return config.payAddress;
}

export async function getPaymentWindowSec() {
  const config = await getPaymentConfig();
  return Number(config.paymentWindowSec) || 10 * 60;
}

export function isLikelySig(sig) {
  if (typeof sig !== "string" || sig.length < 64 || sig.length > 128) {
    return false;
  }
  return /^[1-9A-HJ-NP-Za-km-z]+$/.test(sig);
}

export function solToLamports(sol) {
  return Math.floor(Number(sol) * 1_000_000_000 + 1e-6);
}

export function lamportsToSol(lamports) {
  return Number(lamports) / 1_000_000_000;
}

function amountFromLamports(needLamports) {
  const lamports = Number(needLamports);
  if (!Number.isFinite(lamports) || lamports <= 0) return 0;
  return lamportsToSol(lamports);
}

async function invokePaymentFunction(body) {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body });

  if (error) {
    throw new Error(error.message || "Payment verification request failed");
  }
  if (!data || typeof data !== "object") {
    throw new Error("The payment function returned an invalid response");
  }

  return data;
}


export async function verifySignaturePayment(signature, needLamports) {
  const cleanSignature = String(signature || "").trim();
  if (!isLikelySig(cleanSignature)) {
    return { ok: false, reason: "Invalid transaction signature" };
  }

  const needSol = amountFromLamports(needLamports);
  if (!needSol) {
    return { ok: false, reason: "Invalid required amount" };
  }

  try {
    return await invokePaymentFunction({
      action: "verify",
      signature: cleanSignature,
      needSol,
    });
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Payment verification failed",
    };
  }
}


export async function findRecentPayment(needLamports) {
  const needSol = amountFromLamports(needLamports);
  if (!needSol) {
    return { ok: false, reason: "Invalid required amount" };
  }

  try {
    return await invokePaymentFunction({
      action: "find_recent",
      needSol,
    });
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Payment search failed",
    };
  }
}


export async function confirmPayment(needSol, pastedSig = "", opts = {}) {
  const needLamports = solToLamports(needSol);
  if (!(needLamports > 0)) {
    return { ok: false, reason: "Invalid required amount" };
  }

  const signature = String(pastedSig || "").trim();

  if (signature) {
    return verifySignaturePayment(signature, needLamports);
  }

  return findRecentPayment(needLamports);
}
