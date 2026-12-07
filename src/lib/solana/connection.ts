import { Connection } from "@solana/web3.js";
export function getSolanaConnection(){return new Connection(process.env.SOLANA_RPC_URL||"https://api.mainnet-beta.solana.com",{commitment:"confirmed",confirmTransactionInitialTimeout:20000});}
