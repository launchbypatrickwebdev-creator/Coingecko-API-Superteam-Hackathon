import { Connection } from "@solana/web3.js";

function resolveMainnetRpcUrl(): string {
  const configuredHelius = process.env.HELIUS_MAINNET_RPC_URL?.trim();
  if (configuredHelius) return configuredHelius;
  const heliusKey = process.env.HELIUS_API_KEY?.trim();
  if (heliusKey) return `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(heliusKey)}`;
  return process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
}

export function getSolanaConnection() {
  return new Connection(resolveMainnetRpcUrl(), {
    commitment: "confirmed",
    confirmTransactionInitialTimeout: 20000,
  });
}
