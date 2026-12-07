import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackMint, getAccount } from "@solana/spl-token";
import type { AuthorityEvent, LargestAccountData, OwnerConcentrationData, SolanaData } from "@/types";
import { getSolanaConnection } from "./connection";
import { inspectTransferHook, readToken2022Extensions } from "./token2022";

const empty = (validAddress: boolean, error: string | null): SolanaData => ({
  validAddress, exists: false, mintVerified: false, ownerProgram: null, tokenProgram: null,
  decimals: null, supplyRaw: null, supplyUi: null, mintAuthority: null, freezeAuthority: null,
  token2022DataLength: null, extensions: [], transferHook: null, largestAccounts: [],
  top10AccountConcentrationPct: null, ownerConcentration: null, authorityEvents: [], authorityHistoryCoverage: "unavailable", error,
});
function percentOfSupply(amount: string, supply: string): number | null {
  try {
    const a = BigInt(amount), s = BigInt(supply);
    return s > 0n ? Number(a * 1_000_000n / s) / 10_000 : null;
  } catch { return null; }
}
async function inspectLargestAccounts(
  connection: ReturnType<typeof getSolanaConnection>, mint: PublicKey, supplyRaw: string,
  programId: typeof TOKEN_PROGRAM_ID | typeof TOKEN_2022_PROGRAM_ID,
): Promise<{ rows: LargestAccountData[]; top10: number | null; ownerConcentration: OwnerConcentrationData }> {
  const response = await connection.getTokenLargestAccounts(mint, "confirmed");
  const rawRows = response.value;
  const ownerResults = await Promise.allSettled(rawRows.map((item) => getAccount(connection, item.address, "confirmed", programId)));
  const owners = new Map<string, { amount: bigint; tokenAccountCount: number }>();
  const rows: LargestAccountData[] = rawRows.map((item, index) => {
    const result = ownerResults[index];
    const owner = result?.status === "fulfilled" ? result.value.owner.toBase58() : null;
    if (owner) {
      const prior = owners.get(owner) ?? { amount: 0n, tokenAccountCount: 0 };
      prior.amount += BigInt(item.amount); prior.tokenAccountCount += 1; owners.set(owner, prior);
    }
    return { account: item.address.toBase58(), amount: item.amount, percentageOfSupply: percentOfSupply(item.amount, supplyRaw), owner };
  });
  const accountValues = rows.slice(0, 10).map((x) => x.percentageOfSupply).filter((x): x is number => x !== null);
  const sortedOwners = [...owners.entries()].map(([owner, value]) => ({
    owner, amount: value.amount.toString(), percentageOfSupply: percentOfSupply(value.amount.toString(), supplyRaw),
    tokenAccountCount: value.tokenAccountCount,
  })).sort((a,b)=>{const left=BigInt(a.amount),right=BigInt(b.amount);return left===right?0:left>right?-1:1;});
  const topOwnerValues = sortedOwners.slice(0,10).map(x=>x.percentageOfSupply).filter((x):x is number=>x!==null);
  const resolved = ownerResults.filter(x=>x.status==="fulfilled").length;
  const ownerConcentration: OwnerConcentrationData = {
    uniqueOwners: owners.size,
    top10OwnerPercent: topOwnerValues.length ? topOwnerValues.reduce((a,b)=>a+b,0) : null,
    owners: sortedOwners.slice(0,20),
    coverage: rawRows.length === 0 ? "unavailable" : resolved === rawRows.length ? "complete_for_returned_accounts" : resolved ? "partial" : "unavailable",
    note: `Owner aggregation covers ${resolved} of ${rawRows.length} largest token accounts returned by RPC (maximum provider sample). It is not the full holder population and does not establish beneficial ownership.`,
  };
  return { rows, top10: accountValues.length ? accountValues.reduce((a,b)=>a+b,0) : null, ownerConcentration };
}
async function inspectAuthorityHistory(connection: ReturnType<typeof getSolanaConnection>, mint: PublicKey): Promise<AuthorityEvent[]> {
  const signatures = await connection.getSignaturesForAddress(mint, { limit: 50 }, "confirmed");
  const parsed = await connection.getParsedTransactions(signatures.map((x) => x.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const events: AuthorityEvent[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const tx = parsed[i];
    if (!tx) continue;
    const instructions = [
      ...((tx.transaction.message.instructions ?? []) as any[]),
      ...((tx.meta?.innerInstructions ?? []).flatMap((x: any) => x.instructions ?? []) as any[]),
    ];
    for (const ix of instructions) {
      const parsedIx = ix?.parsed;
      const type = typeof parsedIx?.type === "string" ? parsedIx.type : "";
      if (!["setAuthority", "initializeMint", "initializeMint2"].includes(type)) continue;
      const info = parsedIx?.info ?? {};
      events.push({
        signature: signatures[i].signature,
        slot: signatures[i].slot,
        blockTime: tx.blockTime ?? null,
        instruction: type,
        authorityType: typeof info.authorityType === "string" ? info.authorityType : null,
        currentAuthority: typeof info.authority === "string" ? info.authority : null,
        newAuthority: typeof (info.newAuthority ?? info.mintAuthority ?? info.freezeAuthority) === "string"
          ? (info.newAuthority ?? info.mintAuthority ?? info.freezeAuthority) : null,
      });
    }
  }
  return events;
}
export async function inspectSolanaMint(address: string): Promise<SolanaData> {
  let key: PublicKey;
  try {
    key = new PublicKey(address);
    if (key.toBase58() !== address) throw new Error();
  } catch {
    return empty(false, "The supplied value is not a valid canonical Solana public key.");
  }
  try {
    const connection = getSolanaConnection();
    const account = await connection.getAccountInfo(key, "confirmed");
    if (!account) return { ...empty(true, "No account exists at this address on Solana mainnet."), tokenProgram: "Unknown", exists: false };
    const owner = account.owner.toBase58();
    const is22 = account.owner.equals(TOKEN_2022_PROGRAM_ID);
    const isSpl = account.owner.equals(TOKEN_PROGRAM_ID);
    if (!is22 && !isSpl) return {
      ...empty(true, "The account exists but is not owned by the SPL Token or Token-2022 program; it is not verified as a token mint."),
      exists: true, ownerProgram: owner, tokenProgram: "Unknown",
    };
    const program = is22 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
    const mint = unpackMint(key, account, program);
    const divisor = 10n ** BigInt(mint.decimals);
    const whole = mint.supply / divisor;
    const fraction = mint.supply % divisor;
    const ui = mint.decimals ? `${whole}.${fraction.toString().padStart(mint.decimals, "0").replace(/0+$/, "") || "0"}` : whole.toString();

    const [largestResult, authorityResult] = await Promise.allSettled([
      inspectLargestAccounts(connection, key, mint.supply.toString(), program),
      inspectAuthorityHistory(connection, key),
    ]);
    const largest = largestResult.status === "fulfilled" ? largestResult.value : { rows: [], top10: null, ownerConcentration: null };
    const authorityEvents = authorityResult.status === "fulfilled" ? authorityResult.value : [];
    let extensions: SolanaData["extensions"] = [];
    let extensionDecodeError: string | null = null;
    if (is22) {
      try { extensions = await readToken2022Extensions(mint, key, connection); }
      catch (error) { extensionDecodeError = error instanceof Error ? error.message : "Token-2022 extension decoding failed."; }
    }
    let transferHook: SolanaData["transferHook"] = null;
    if (is22) {
      const hookResult = await inspectTransferHook(mint);
      transferHook = hookResult.inspection;
      if (hookResult.extension) {
        const existing = extensions.findIndex((x) => x.name === "TransferHook");
        if (existing >= 0) extensions[existing] = hookResult.extension;
        else extensions.push(hookResult.extension);
      }
    }
    const optionalErrors = [
      largestResult.status === "rejected" ? "Largest token accounts could not be retrieved." : null,
      authorityResult.status === "rejected" ? "Recent authority history could not be sampled." : null,
    ].filter(Boolean);
    return {
      validAddress: true, exists: true, mintVerified: true, ownerProgram: owner,
      tokenProgram: is22 ? "Token-2022" : "SPL Token", decimals: mint.decimals,
      supplyRaw: mint.supply.toString(), supplyUi: ui,
      mintAuthority: mint.mintAuthority?.toBase58() ?? null,
      freezeAuthority: mint.freezeAuthority?.toBase58() ?? null,
      token2022DataLength: is22 ? account.data.length : null,
      extensions, transferHook, largestAccounts: largest.rows,
      top10AccountConcentrationPct: largest.top10, ownerConcentration: largest.ownerConcentration,
      authorityEvents, authorityHistoryCoverage: authorityResult.status === "fulfilled" ? "sampled" : "unavailable",
      error: [...optionalErrors, ...(extensionDecodeError ? [extensionDecodeError] : [])].length
        ? [...optionalErrors, ...(extensionDecodeError ? [extensionDecodeError] : [])].join(" ") : null,
    };
  } catch (error) {
    return { ...empty(true, error instanceof Error ? error.message : "Unable to inspect the Solana mint."), exists: null };
  }
}
