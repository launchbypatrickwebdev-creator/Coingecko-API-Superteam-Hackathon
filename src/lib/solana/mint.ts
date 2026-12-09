import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackMint, getAccount } from "@solana/spl-token";
import type { AuthorityEvent, LargestAccountData, OwnerConcentrationData, SolanaData } from "@/types";
import { getSolanaConnection } from "./connection";
import { inspectTransferHook, readToken2022Extensions } from "./token2022";
import { heliusConfigured, parseTransactionSignatures } from "../providers/helius";

const empty = (validAddress: boolean, error: string | null): SolanaData => ({
  validAddress, exists: false, mintVerified: false, ownerProgram: null, tokenProgram: null,
  decimals: null, supplyRaw: null, supplyUi: null, mintAuthority: null, freezeAuthority: null,
  token2022DataLength: null, extensions: [], transferHook: null, largestAccounts: [],
  top10AccountConcentrationPct: null, ownerConcentration: null, authorityEvents: [],
  authorityHistoryCoverage: "unavailable", authorityHistoryStatus: "unavailable", authoritySignaturesSampled: 0, authorityHistorySource: null, authorityHistoryIncomplete: true, authorityHistoryNote: null, error,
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
  const top20OwnerValues = sortedOwners.slice(0,20).map(x=>x.percentageOfSupply).filter((x):x is number=>x!==null);
  const resolved = ownerResults.filter(x=>x.status==="fulfilled").length;
  const ownerConcentration: OwnerConcentrationData = {
    uniqueOwners: owners.size,
    source: "Solana getTokenLargestAccounts + getAccount owner resolution",
    top10OwnerPercent: topOwnerValues.length === 10 ? topOwnerValues.reduce((a,b)=>a+b,0) : null,
    top20OwnerPercent: top20OwnerValues.length === 20 ? top20OwnerValues.reduce((a,b)=>a+b,0) : null,
    owners: sortedOwners.slice(0,20),
    coverage: rawRows.length === 0 ? "unavailable" : resolved === rawRows.length ? "complete_for_returned_accounts" : resolved ? "partial" : "unavailable",
    note: `Owner aggregation covers ${resolved} of ${rawRows.length} largest token accounts returned by RPC (maximum provider sample). It is not the full holder population and does not establish beneficial ownership.`,
  };
  return { rows, top10: accountValues.length === 10 ? accountValues.reduce((a,b)=>a+b,0) : null, ownerConcentration };
}
async function inspectAuthorityHistory(connection: ReturnType<typeof getSolanaConnection>, mint: PublicKey): Promise<{ events: AuthorityEvent[]; note: string | null; signaturesSampled: number; source: "Helius Parsed Events" | "Solana RPC parsed transactions" }> {
  const signatures = await connection.getSignaturesForAddress(mint, { limit: 1000 }, "confirmed");
  const events: AuthorityEvent[] = [];
  if (heliusConfigured() && signatures.length) {
    try {
      const parsedRows: any[] = [];
      for (let i = 0; i < signatures.length; i += 100) {
        const batch = signatures.slice(i, i + 100);
        const parsed = await parseTransactionSignatures(batch.map((row) => row.signature));
        parsedRows.push(...parsed.filter((row) => row && typeof row === "object"));
      }
      if (!parsedRows.length) throw new Error("Helius returned no parsed transaction records for the sampled signatures.");
      const signatureById = new Map(signatures.map((row) => [row.signature, row]));
      for (const tx of parsedRows) {
        const signature = String(tx?.signature ?? "");
        const signatureRecord = signatureById.get(signature);
        const instructions = [
          ...(Array.isArray(tx?.instructions) ? tx.instructions : []),
          ...(Array.isArray(tx?.innerInstructions) ? tx.innerInstructions.flatMap((x: any) => x?.instructions ?? []) : []),
        ];
        for (const instruction of instructions) {
          const instructionName = String(instruction?.instructionName ?? instruction?.name ?? "").toLowerCase();
          if (!instructionName.includes("set_authority") && !instructionName.includes("setauthority")
            && !instructionName.includes("initialize_mint") && !instructionName.includes("initializemint")) continue;
          const args = instruction?.decoded?.args ?? instruction?.args ?? {};
          const slot = Number(tx?.slot ?? signatureRecord?.slot);
          const rawTime = tx?.timestamp ?? tx?.blockTime;
          const blockTime = typeof rawTime === "number" ? rawTime
            : typeof rawTime === "string" && Number.isFinite(Date.parse(rawTime)) ? Math.floor(Date.parse(rawTime) / 1000)
            : null;
          events.push({
            signature: signature || signatureRecord?.signature || "",
            slot: Number.isFinite(slot) ? slot : 0,
            blockTime,
            instruction: instructionName,
            authorityType: typeof args?.authority_type === "string" ? args.authority_type
              : typeof args?.authorityType === "string" ? args.authorityType : null,
            currentAuthority: typeof args?.authority === "string" ? args.authority : null,
            newAuthority: typeof (args?.new_authority ?? args?.newAuthority ?? args?.mint_authority ?? args?.freeze_authority) === "string"
              ? (args.new_authority ?? args.newAuthority ?? args.mint_authority ?? args.freeze_authority) : null,
          });
        }
      }
      const capped = signatures.length >= 1000;
      const note = capped
        ? `${events.length === 0 ? "No recognised authority-change event was found in the sampled transactions. " : `${events.length} authority-related event(s) were found in the sample. `}Authority history remains incomplete because the scan reached the 1,000-signature RPC sample cap; older changes may remain.`
        : events.length === 0
          ? `No recognised authority-change event was found in the ${signatures.length} sampled recent signatures. This is not proof that no historical authority change occurred.`
          : `Authority instructions were found in a sample of ${signatures.length} recent signatures; this is not a complete historical authority timeline.`;
      return { events, note, signaturesSampled: signatures.length, source: "Helius Parsed Events" };
    } catch {
      // Fall back to parsed RPC transactions for a smaller bounded sample.
    }
  }
  const fallbackSignatures = signatures.slice(0, 100);
  const parsed = await connection.getParsedTransactions(fallbackSignatures.map((x) => x.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (fallbackSignatures.length && parsed.every((item) => item === null)) {
    throw new Error("Solana RPC returned signatures but no parsed transaction details.");
  }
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
        signature: fallbackSignatures[i].signature,
        slot: fallbackSignatures[i].slot,
        blockTime: tx.blockTime ?? null,
        instruction: type,
        authorityType: typeof info.authorityType === "string" ? info.authorityType : null,
        currentAuthority: typeof info.authority === "string" ? info.authority : null,
        newAuthority: typeof (info.newAuthority ?? info.mintAuthority ?? info.freezeAuthority) === "string"
          ? (info.newAuthority ?? info.mintAuthority ?? info.freezeAuthority) : null,
      });
    }
  }
  const note = signatures.length >= 1000
    ? `${events.length === 0 ? "No recognised authority-change event was found in the 100 RPC-parsed transactions. " : `${events.length} authority-related event(s) were found in the RPC-parsed sample. `}Authority history remains incomplete: the signature sample reached 1,000 records, but RPC fallback parsed only the newest 100. Older changes may remain.`
    : events.length === 0
      ? `No recognised authority-change event was found in the ${fallbackSignatures.length} signatures parsed by RPC. This is not proof that no historical authority change occurred.`
      : `Authority instructions were found in ${fallbackSignatures.length} recent RPC-parsed signatures; this is not a complete historical authority timeline.`;
  return { events, note, signaturesSampled: fallbackSignatures.length, source: "Solana RPC parsed transactions" };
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
    const authorityEvents = authorityResult.status === "fulfilled" ? authorityResult.value.events : [];
    const authorityHistoryNote = authorityResult.status === "fulfilled" ? authorityResult.value.note : null;
    const authoritySignaturesSampled = authorityResult.status === "fulfilled" ? authorityResult.value.signaturesSampled : 0;
    const authorityHistorySource = authorityResult.status === "fulfilled" ? authorityResult.value.source : null;
    const authorityHistoryStatus: SolanaData["authorityHistoryStatus"] = authorityResult.status !== "fulfilled" ? "unavailable"
      : authorityEvents.length ? "events_found" : "no_events_in_sample";
    const authorityHistoryIncomplete = authorityResult.status !== "fulfilled" || authoritySignaturesSampled >= 1000 || Boolean(authorityHistoryNote);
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
      authorityHistoryStatus, authoritySignaturesSampled, authorityHistorySource, authorityHistoryIncomplete, authorityHistoryNote,
      error: [...optionalErrors, ...(extensionDecodeError ? [extensionDecodeError] : [])].length
        ? [...optionalErrors, ...(extensionDecodeError ? [extensionDecodeError] : [])].join(" ") : null,
    };
  } catch (error) {
    return { ...empty(true, error instanceof Error ? error.message : "Unable to inspect the Solana mint."), exists: null };
  }
}
