
import type { WalletNetwork } from "@/types/wallet";

export const WALLET_NETWORKS: WalletNetwork[] = [
  { id: "solana", label: "Solana", family: "solana", explorer: "https://solscan.io/account/" },
  { id: "eth", label: "Ethereum", family: "evm", explorer: "https://etherscan.io/address/" },
  { id: "base", label: "Base", family: "evm", explorer: "https://basescan.org/address/" },
  { id: "bsc", label: "BNB Smart Chain", family: "evm", explorer: "https://bscscan.com/address/" },
  { id: "polygon_pos", label: "Polygon", family: "evm", explorer: "https://polygonscan.com/address/" },
  { id: "arbitrum", label: "Arbitrum One", family: "evm", explorer: "https://arbiscan.io/address/" },
  { id: "optimism", label: "Optimism", family: "evm", explorer: "https://optimistic.etherscan.io/address/" },
  { id: "avax", label: "Avalanche C-Chain", family: "evm", explorer: "https://snowtrace.io/address/" },
];
