import { createPublicKey, verify as verifySignature } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { getSolanaConnection } from "@/lib/solana/connection";
import { cgGet } from "@/lib/coingecko/client";
import { inspectEvmAccount } from "@/lib/blockchain/adapters/evm";

type Json = Record<string, any>;
const timeout = 15_000;
const asText = (v: unknown): string | null => typeof v === "string" && v.trim() ? v.trim() : null;
const asNum = (v: unknown): number | null => v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null;

const EVM: Record<string, { env: string; label: string; chainId: string; goldrush: string }> = {
  eth: { env: "ETHEREUM_RPC_URL", label: "Ethereum", chainId: "1", goldrush: "eth-mainnet" },
  base: { env: "BASE_RPC_URL", label: "Base", chainId: "8453", goldrush: "base-mainnet" },
  bsc: { env: "BSC_RPC_URL", label: "BNB Chain", chainId: "56", goldrush: "bsc-mainnet" },
  polygon_pos: { env: "POLYGON_RPC_URL", label: "Polygon", chainId: "137", goldrush: "matic-mainnet" },
  arbitrum: { env: "ARBITRUM_RPC_URL", label: "Arbitrum", chainId: "42161", goldrush: "arbitrum-mainnet" },
  optimism: { env: "OPTIMISM_RPC_URL", label: "Optimism", chainId: "10", goldrush: "optimism-mainnet" },
  avax: { env: "AVALANCHE_CCHAIN_RPC_URL", label: "Avalanche", chainId: "43114", goldrush: "avalanche-mainnet" },
};
async function rpc(url: string, method: string, params: unknown[]) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: "jasnyx-advanced", method, params }), cache: "no-store", signal: AbortSignal.timeout(timeout) });
  const payload = await response.json().catch(() => ({})) as Json;
  if (!response.ok || payload.error) throw new Error(payload.error?.message || `RPC ${method} failed: HTTP ${response.status}`);
  return payload.result;
}

export async function indexWalletHistory(network: string, address: string, limitInput?: number, cursorInput?: string) {
  const limit = Math.max(1, Math.min(1000, Math.floor(limitInput || 250)));
  if (network === "solana") {
    const key = new PublicKey(address);
    const connection = getSolanaConnection();
    const signatures = await connection.getSignaturesForAddress(key, { limit: Math.min(1000, limit), ...(cursorInput ? { before: cursorInput } : {}) }, "confirmed");
    return {
      network, address, status: "partial" as const, source: process.env.HELIUS_API_KEY ? "Helius-backed Solana RPC" : "Configured Solana RPC",
      records: signatures.map(x => ({ signature: x.signature, slot: x.slot, blockTime: x.blockTime, confirmationStatus: x.confirmationStatus, err: x.err })),
      returned: signatures.length, requested: limit, nextCursor: signatures.length ? signatures[signatures.length - 1].signature : null,
      coverage: "Newest-first address signature page only. Continue with the returned signature as before parameter; this is not a complete lifetime index.",
      resumable: true, limitations: ["This endpoint retrieves a bounded signature page; it does not persist an index or decode every transaction/token movement.", "A complete multi-wallet historical index requires a durable database and a continuously running ingestion worker."],
    };
  }
  const cfg = EVM[network];
  if (cfg) {
    const apiKey = process.env.GOLDRUSH_API_KEY?.trim();
    if (!apiKey) throw new Error("GOLDRUSH_API_KEY is not configured.");
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error("Enter a valid EVM wallet address.");

    // GoldRush returns up to 100 transactions per page. Its unpaged v3
    // endpoint resolves to the newest page; explicit page numbers are 0-indexed.
    const page = cursorInput === undefined || cursorInput === "" ? null : Number(cursorInput);
    if (page !== null && (!Number.isSafeInteger(page) || page < 0)) throw new Error("GoldRush history cursor must be a non-negative page number.");
    const path = page === null
      ? `/${cfg.goldrush}/address/${address}/transactions_v3/`
      : `/${cfg.goldrush}/address/${address}/transactions_v3/page/${page}/`;
    const url = new URL(`https://api.covalenthq.com/v1${path}`);
    url.searchParams.set("no-logs", "true");
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
    });
    const payload = await response.json().catch(() => ({})) as Json;
    if (!response.ok || payload.error) {
      const message = asText(payload.error_message) || asText(payload.error) || `GoldRush returned HTTP ${response.status}.`;
      throw new Error(message);
    }
    const data = (payload.data && typeof payload.data === "object" ? payload.data : payload) as Json;
    const records = Array.isArray(data.items) ? data.items : [];
    const currentPage = asNum(data.current_page) ?? page;
    const hasOlderPage = typeof data.links?.prev === "string" && data.links.prev.length > 0
      ? true
      : currentPage !== null && currentPage > 0;
    const nextCursor = hasOlderPage && currentPage !== null ? String(currentPage - 1) : null;
    return {
      network, address, status: "partial" as const, source: "GoldRush Transactions V3",
      chain: cfg.goldrush, records, returned: records.length, requested: 100,
      currentPage, nextCursor, resumable: nextCursor !== null,
      coverage: "One GoldRush indexed transaction-history page. The first request returns the newest page; continue with nextCursor to walk toward older pages. This is not a locally persisted lifetime index.",
      providerUpdatedAt: data.updated_at ?? null,
      chainTipHeight: data.chain_tip_height ?? null,
      limitations: [
        "GoldRush returns a maximum of 100 transactions per page; repeat requests using nextCursor to retrieve older pages.",
        "History completeness and retention depend on GoldRush chain coverage. Results are provider-indexed transactions, not a locally maintained continuous index.",
        "The no-logs option is used to reduce response size and provider credits; decoded log events are not included.",
      ],
    };
  }
  return { network, address, status: "unsupported" as const, records: [], returned: 0, resumable: false, coverage: "No historical address indexer is configured for this network." };
}

export async function inspectSecuritySurface(network: string, address: string) {
  if (EVM[network]) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error("Enter a valid EVM contract address.");
    const cfg = EVM[network], url = process.env[cfg.env]?.trim();
    if (!url) throw new Error(`${cfg.env} is not configured.`);
    const [code, block] = await Promise.all([rpc(url, "eth_getCode", [address, "latest"]), rpc(url, "eth_blockNumber", [])]);
    const bytecode = typeof code === "string" ? code : "0x";
    const selectors = ["0x3659cfe6", "0x4f1ef286", "0x8f283970", "0x715018a6"];
    const selectorMatches = selectors.filter(s => bytecode.toLowerCase().includes(s));
    return { network, address, status: "partial", analysisType: "EVM bytecode surface inspection", observedAt: new Date().toISOString(), blockNumber: block, contractCodePresent: bytecode !== "0x", bytecodeBytes: Math.max(0, (bytecode.length - 2) / 2), proxyOrAdminSelectorHints: selectorMatches, findings: [{ severity: "info", code: "BYTECODE_RETRIEVED", detail: bytecode === "0x" ? "No contract bytecode at this address at the queried block." : "Contract bytecode retrieved; this is not a vulnerability scan." }], limitations: ["Selector matching is heuristic and cannot prove proxy status or detect vulnerabilities.", "Source verification, symbolic execution, dependency analysis and chain-specific vulnerability rules are not included."] };
  }
  if (network === "solana") {
    const key = new PublicKey(address);
    const info = await getSolanaConnection().getAccountInfo(key, "confirmed");
    return { network, address, status: "partial", analysisType: "Solana account/program surface inspection", observedAt: new Date().toISOString(), exists: Boolean(info), executable: info?.executable ?? null, ownerProgram: info?.owner.toBase58() ?? null, dataLength: info?.data.length ?? null, lamports: info?.lamports ?? null, findings: [{ severity: "info", code: info?.executable ? "EXECUTABLE_ACCOUNT" : "NON_EXECUTABLE_ACCOUNT", detail: info ? "Account metadata retrieved. Program source and instruction behavior were not audited." : "Account not found at the queried commitment." }], limitations: ["Program verification, upgrade authority decoding, instruction-level analysis and vulnerability scanning are not implemented here."] };
  }
  return { network, address, status: "unavailable", analysisType: "No network-specific security adapter", findings: [], limitations: ["A chain-specific security adapter is required; no universal scanner is assumed."] };
}

export async function inspectSolanaAuthorizations(address: string) {
  const owner = new PublicKey(address);
  const connection = getSolanaConnection();
  const [classic, token2022] = await Promise.all([
    connection.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") }, "confirmed"),
    connection.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb") }, "confirmed"),
  ]);
  const rows = [...classic.value, ...token2022.value].map(row => {
    const info = (row.account.data as any)?.parsed?.info ?? {};
    const token = info.tokenAmount ?? {};
    return { tokenAccount: row.pubkey.toBase58(), mint: info.mint ?? null, delegate: info.delegate ?? null, delegatedAmount: info.delegatedAmount?.uiAmountString ?? info.delegatedAmount?.amount ?? null, closeAuthority: info.closeAuthority ?? null, state: info.state ?? null, source: "Solana parsed token account" };
  }).filter(x => x.delegate || x.closeAuthority);
  return { network: "solana", address, status: "partial", observedAt: new Date().toISOString(), authorizations: rows, returned: rows.length, limitations: ["This inspects delegate and close-authority fields on currently returned classic Token and Token-2022 accounts.", "It does not monitor historical changes or every Solana program-specific authority."] };
}


function decodeBase58(value: string): Buffer {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let number = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error("Invalid base58 value.");
    number = number * 58n + BigInt(digit);
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const body = number === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  const zeros = value.match(/^1*/)?.[0].length ?? 0;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

export function verifySolanaWalletControl(input: { address: string; signature: string; nonce: string; issuedAt: string }) {
  const address = new PublicKey(input.address).toBase58();
  const issuedAtMs = Date.parse(input.issuedAt);
  if (!Number.isFinite(issuedAtMs) || Math.abs(Date.now() - issuedAtMs) > 5 * 60_000) throw new Error("The signed proof timestamp must be within five minutes.");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(input.nonce)) throw new Error("Nonce must be 16–128 URL-safe characters.");
  const publicKeyBytes = decodeBase58(address);
  const signatureBytes = decodeBase58(input.signature);
  if (publicKeyBytes.length !== 32 || signatureBytes.length !== 64) throw new Error("Solana public key or signature has an invalid length.");
  const message = Buffer.from(`JASNYX-WALLET-LINK|${address}|${input.nonce}|${input.issuedAt}`, "utf8");
  const derPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const key = createPublicKey({ key: Buffer.concat([derPrefix, publicKeyBytes]), format: "der", type: "spki" });
  const verified = verifySignature(null, message, key, signatureBytes);
  return { network: "solana", address, status: verified ? "verified_wallet_control" : "invalid_signature", verified, proofType: "Ed25519 signed Jasnyx wallet-link challenge", message: message.toString("utf8"), verifiedAt: new Date().toISOString(), limitations: ["This verifies control of the supplied Solana private key at signing time; it does not identify the human or organization behind the wallet.", "This proof is not persisted or registered as a durable identity link by this endpoint."] };
}

export function buildIdentityEvidence(input: { links?: Array<{ network: string; address: string; evidence?: string; category?: string }> }) {
  const links = Array.isArray(input.links) ? input.links.slice(0, 100) : [];
  const normalized = links.filter(x => typeof x.network === "string" && typeof x.address === "string" && x.address.trim()).map(x => ({
    network: x.network.trim().toLowerCase(), address: x.address.trim(), evidence: asText(x.evidence), category: ["signed_ownership","public_disclosure","provider_attribution","behavioral_correlation","user_assertion"].includes(String(x.category)) ? x.category : "user_assertion",
    identityStatus: "unverified" as const,
  }));
  return { status: "evidence_graph_only", observedAt: new Date().toISOString(), links: normalized, groups: normalized.length ? [{ id: "submitted-evidence-group", members: normalized.map((_, i) => i), ownershipEstablished: false }] : [], limitations: ["Submitted links are evidence assertions, not verified common ownership.", "No wallet signature verification, provider attribution registry or entity database is connected.", "Behavioral similarity must never be interpreted as identity proof."] };
}

export async function valueAsset(input: { network: string; address: string; assetType?: string }) {
  const network = input.network.toLowerCase(), address = input.address.trim();
  const nativeIds: Record<string,string> = { bitcoin:"bitcoin", solana:"solana", eth:"ethereum", ethereum:"ethereum", base:"ethereum", bsc:"binancecoin", polygon_pos:"polygon-ecosystem-token", arbitrum:"ethereum", optimism:"ethereum", avax:"avalanche-2", xrpl:"ripple", tron:"tron", ton:"the-open-network", sui:"sui", aptos:"aptos", near:"near", cosmos:"cosmos" };
  const platforms: Record<string, string> = { solana: "solana", eth: "ethereum", ethereum: "ethereum", base: "base", bsc: "binance-smart-chain", polygon_pos: "polygon-pos", arbitrum: "arbitrum-one", optimism: "optimistic-ethereum", avax: "avalanche" };
  try {
    if (input.assetType === "native") {
      const coinId = nativeIds[network];
      if (!coinId) return { network, address, status:"unavailable", priceUsd:null, currency:"USD", provider:null, observedAt:new Date().toISOString(), reason:"No CoinGecko native-asset ID mapping for this network." };
      const payload: any = await cgGet("/simple/price", { ids:coinId, vs_currencies:"usd", include_last_updated_at:"true" });
      const row = payload?.[coinId];
      const price = asNum(row?.usd);
      return { network, address, assetType:"native", status:price!==null?"provider_price":"unavailable", priceUsd:price, currency:"USD", provider:"CoinGecko", providerUpdatedAt:row?.last_updated_at?new Date(Number(row.last_updated_at)*1000).toISOString():null, observedAt:new Date().toISOString(), reason:price===null?"CoinGecko did not return a native-asset USD price.":null, limitations:["Native-asset spot price only; wrapped assets, bridged assets and network-specific representations may differ."] };
    }
    const platform = platforms[network];
    if (!platform) return { network, address, status: "unavailable", priceUsd: null, currency: "USD", provider: null, observedAt: new Date().toISOString(), reason: "No configured CoinGecko token platform mapping for this network." };
    const payload: any = await cgGet(`/simple/token_price/${platform}`, { contract_addresses: address, vs_currencies: "usd", include_last_updated_at: "true" });
    const row = payload?.[address.toLowerCase()] ?? payload?.[address];
    const price = asNum(row?.usd);
    return { network, address, assetType:"token", status: price !== null ? "provider_price" : "unavailable", priceUsd: price, currency: "USD", provider: "CoinGecko", providerUpdatedAt: row?.last_updated_at ? new Date(Number(row.last_updated_at) * 1000).toISOString() : null, observedAt: new Date().toISOString(), reason: price === null ? "CoinGecko did not return a USD price for this asset." : null, limitations: ["This is a provider spot price, not a universal valuation or independently verified executable price."] };
  } catch (error) {
    return { network, address, status: "unavailable", priceUsd: null, currency: "USD", provider: "CoinGecko", observedAt: new Date().toISOString(), reason: error instanceof Error ? error.message : "Price lookup failed." };
  }
}



/**
 * Network-dispatched authorization inspection. EVM results are bounded event-history
 * observations, not a guarantee of current allowance state. Solana uses parsed token
 * account delegate/close-authority fields. Other chains return an explicit unsupported
 * result rather than implying coverage.
 */
export async function inspectAuthorizationCoverage(network: string, address: string) {
  const normalized = network.toLowerCase();
  if (normalized === "solana") return inspectSolanaAuthorizations(address);

  // Reuse the project's existing EVM adapter, which checks standard Approval and
  // ApprovalForAll logs and samples current allowance/operator state with eth_call.
  const evmNetwork = normalized === "ethereum" ? "eth" : normalized;
  if (EVM[evmNetwork]) {
    const result = await inspectEvmAccount(address, evmNetwork);
    return {
      network: normalized,
      address,
      status: result.authorizationScan.status,
      observedAt: new Date().toISOString(),
      source: "EVM JSON-RPC eth_getLogs + eth_call",
      scan: result.authorizationScan,
      authorizations: result.authorizations,
      returned: result.authorizations.length,
      coverage: "Bounded recent standard ERC-20/ERC-721 Approval and ERC-721 ApprovalForAll observations; current state is queried where supported.",
      limitations: [
        "This is a bounded recent-block scan, not a lifetime inventory of every approval.",
        "Only standard Approval and ApprovalForAll event signatures are covered; custom permission systems are not included.",
        "RPC log-range limits and the adapter's sample cap may omit older or additional observations.",
      ],
    };
  }

  return {
    network: normalized,
    address,
    status: "unsupported" as const,
    observedAt: new Date().toISOString(),
    authorizations: [],
    returned: 0,
    coverage: "No authorization adapter is implemented for this network.",
    limitations: ["This network's permissions are not inspected by this endpoint. No absence-of-risk conclusion can be drawn."],
  };
}

/**
 * Bounded Solana launch-origin evidence. Program IDs must be operator supplied;
 * matching an instruction is evidence of interaction, not proof of origin.
 */
export async function assessLaunchOrigin(mint: string) {
  const mintKey = new PublicKey(mint);
  const configured = (process.env.JASNYX_LAUNCHPAD_PROGRAM_IDS ?? "").split(",").map((entry) => {
    const [programId, ...labelParts] = entry.trim().split(":");
    if (!programId) return null;
    try {
      return { programId: new PublicKey(programId).toBase58(), label: labelParts.join(":").trim() || null };
    } catch {
      return null;
    }
  }).filter((entry): entry is { programId: string; label: string | null } => Boolean(entry));

  if (!configured.length) {
    return {
      network: "solana", mint: mintKey.toBase58(), status: "unknown" as const,
      originalLaunchpad: null, currentVenue: null, migrationDestination: null,
      evidence: [], observedAt: new Date().toISOString(),
      limitations: ["No verified launchpad program IDs are configured in JASNYX_LAUNCHPAD_PROGRAM_IDS.", "Pool venue must not be represented as original launchpad."],
    };
  }

  const connection = getSolanaConnection();
  const signatures = await connection.getSignaturesForAddress(mintKey, { limit: 100 }, "confirmed");
  if (!signatures.length) {
    return { network: "solana", mint: mintKey.toBase58(), status: "unknown" as const, originalLaunchpad: null, currentVenue: null, migrationDestination: null, evidence: [], observedAt: new Date().toISOString(), limitations: ["No signatures were returned for this mint in the bounded query."] };
  }
  const oldestFirst = [...signatures].reverse();
  const transactions = await connection.getParsedTransactions(oldestFirst.map((item) => item.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const known = new Map(configured.map((item) => [item.programId, item.label]));
  const evidence: Array<{ signature: string; slot: number; blockTime: number | null; programId: string; label: string | null }> = [];
  transactions.forEach((transaction, index) => {
    if (!transaction) return;
      const programIds = new Set<string>();
    for (const instruction of transaction.transaction.message.instructions as any[]) {
      const programId = instruction.programId?.toBase58?.();
      if (programId) programIds.add(programId);
    }
    for (const inner of transaction.meta?.innerInstructions ?? []) {
      for (const instruction of inner.instructions as any[]) {
        const programId = instruction.programId?.toBase58?.();
        if (programId) programIds.add(programId);
      }
    }
    for (const programId of programIds) {
      if (known.has(programId)) evidence.push({ signature: oldestFirst[index].signature, slot: oldestFirst[index].slot, blockTime: oldestFirst[index].blockTime ?? null, programId, label: known.get(programId) ?? null });
    }
  });
  const first = evidence[0] ?? null;
  return {
    network: "solana", mint: mintKey.toBase58(), status: first ? "candidate_program_interaction" as const : "unknown" as const,
    originalLaunchpad: first ? { programId: first.programId, label: first.label, confidence: "low" as const } : null,
    currentVenue: null, migrationDestination: null, evidence,
    inspectedSignatures: signatures.length,
    oldestInspectedSignature: oldestFirst[0].signature,
    newestInspectedSignature: oldestFirst[oldestFirst.length - 1].signature,
    observedAt: new Date().toISOString(),
    limitations: [
      "Only the newest 100 signatures referencing the mint are inspected; older creation history may be outside this window.",
      "A configured program interaction is a candidate attribution, not conclusive proof that the program originated the token.",
      "Current pool venue and migration destination are not independently resolved by this endpoint.",
    ],
  };
}

export function simulateHolderDump(input: { holders?: Array<{ address?: string; balance: number }>; tokenReserve: number; quoteReserve: number; feeBps?: number; topN?: number; sellPct?: number; circulatingSupply?: number }) {
  const x = Number(input.tokenReserve), y = Number(input.quoteReserve), fee = Math.min(1000, Math.max(0, Number(input.feeBps ?? 30))), sellPct = Math.min(100, Math.max(0, Number(input.sellPct ?? 100)));
  if (!(x > 0 && y > 0)) throw new Error("Positive tokenReserve and quoteReserve are required.");
  const ranked = (input.holders ?? []).filter(h => Number.isFinite(h.balance) && h.balance > 0).sort((a,b) => b.balance-a.balance).slice(0, 100);
  if (!ranked.length) throw new Error("At least one positive holder balance is required.");
  const holders = ranked.slice(0, Math.min(100, Math.max(1, input.topN ?? 20)));
  const total = holders.reduce((sum,h)=>sum+h.balance,0);
  const sold = total * sellPct / 100;
  const quoteFor = (tokens: number) => {
    const amountInAfterFee = tokens * (1-fee/10_000);
    const out = amountInAfterFee > 0 ? y * amountInAfterFee / (x + amountInAfterFee) : 0;
    const spot = y/x, execution = tokens > 0 ? out/tokens : spot;
    return { hypotheticalTokensSold:tokens, estimatedQuoteAssetOut:out, averageExecutionPrice:execution, priceImpactPct:spot>0?Math.max(0,(1-execution/spot)*100):null, remainingTokenReserve:x+tokens, remainingQuoteReserve:y-out };
  };
  const scenarios = [5,10,20].map(topN => [25,50,100].map(pct => {
    const selected = ranked.slice(0, topN);
    const amount = selected.reduce((sum,h)=>sum+h.balance,0)*pct/100;
    return { topN: selected.length, sellPct:pct, holderBalanceTotal:selected.reduce((sum,h)=>sum+h.balance,0), ...quoteFor(amount) };
  })).flat();
  return {
    status: "analytical_simulation", executable: false, observedAt: new Date().toISOString(),
    assumptions: { model: "single constant-product pool", tokenReserve: x, quoteReserve: y, feeBps: fee, topHolderCount: holders.length, holderBalancesProvided: true, sellPct, circulatingSupply: input.circulatingSupply ?? null },
    holderConcentrationPct: Number.isFinite(input.circulatingSupply) && Number(input.circulatingSupply)>0 ? total/Number(input.circulatingSupply)*100 : null,
    selectedHolders: holders.map((h,index)=>({ rank:index+1,address:h.address??null,balance:h.balance })),
    totalSelectedHolderBalance: total, ...quoteFor(sold), scenarios,
    limitations: ["Input holder balances, circulating supply and pool reserves are caller-supplied and not independently verified.", "Single-pool constant-product model only; no routing, concentrated liquidity, transfer taxes, MEV, market response or execution.", "Scenarios are independent hypotheticals against the same starting reserves and must not be added together.", "This does not connect wallets, sign, submit or execute trades."]
  };
}
