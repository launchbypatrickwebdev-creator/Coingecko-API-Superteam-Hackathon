import { PublicKey, SystemProgram } from "@solana/web3.js";
import { getSolanaConnection } from "./connection";

export type SenderClass = "wallet_candidate" | "known_program" | "router_or_aggregator" | "known_pool_vault" | "unknown_address" | "unclassified";

function configuredAddresses(name: string): Set<string> {
  return new Set((process.env[name] ?? "").split(",").map((value) => value.trim()).filter(Boolean));
}

export async function classifySampleSenders(addresses: string[], poolAddresses: string[]): Promise<Map<string, SenderClass>> {
  const pools = new Set([...poolAddresses, ...configuredAddresses("JASNYX_KNOWN_POOL_VAULT_ADDRESSES")]);
  const routers = configuredAddresses("JASNYX_ROUTER_PROGRAM_IDS");
  const valid = [...new Set(addresses)].filter((address) => {
    try { return new PublicKey(address).toBase58() === address; } catch { return false; }
  }).slice(0, 2000);
  const result = new Map<string, SenderClass>();
  for (const address of valid) {
    if (routers.has(address)) result.set(address, "router_or_aggregator");
    else if (pools.has(address)) result.set(address, "known_pool_vault");
  }
  const remaining = valid.filter((address) => !result.has(address));
  if (!remaining.length) return result;
  try {
    const connection = getSolanaConnection();
    for (let i = 0; i < remaining.length; i += 50) {
      const batch = remaining.slice(i, i + 50);
      const accounts = await connection.getMultipleAccountsInfo(batch.map((address) => new PublicKey(address)), "confirmed");
      accounts.forEach((account, index) => {
        const address = batch[index];
        if (!account) result.set(address, "unknown_address");
        else if (account.executable) result.set(address, "known_program");
        else if (account.owner.equals(SystemProgram.programId) && account.data.length === 0) result.set(address, "wallet_candidate");
        else result.set(address, "unclassified");
      });
    }
  } catch {
    for (const address of remaining) if (!result.has(address)) result.set(address, "unclassified");
  }
  return result;
}
