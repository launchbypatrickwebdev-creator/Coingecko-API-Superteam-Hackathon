import {
  ExtensionType, getExtensionTypes, getTransferHook, getTransferFeeConfig,
  getPermanentDelegate, getDefaultAccountState, getMintCloseAuthority,
  getInterestBearingMintConfigState, getMetadataPointerState, getTokenMetadata,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import type { HookProgramInspection, TokenExtension } from "@/types";
import { getSolanaConnection } from "./connection";

const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const descriptions: Record<string, { control: boolean; description: string }> = {
  TransferFeeConfig: { control: true, description: "Transfer fees can be charged and withheld. Review fee basis points, maximum fee and fee authorities." },
  TransferHook: { control: true, description: "Every transfer invokes an additional program. Inspect the hook program and its upgrade authority; this is not a code audit." },
  PermanentDelegate: { control: true, description: "A permanent delegate can transfer or burn tokens from token accounts." },
  DefaultAccountState: { control: true, description: "New token accounts can be initialized in a configured state, including frozen." },
  NonTransferable: { control: true, description: "The mint is configured with non-transferable token behaviour." },
  Pausable: { control: true, description: "A pause authority can pause token transfers." },
  PausableConfig: { control: true, description: "A pause authority can pause token transfers." },
  ConfidentialTransferMint: { control: true, description: "Confidential transfer functionality is enabled; additional review is required." },
  InterestBearingConfig: { control: false, description: "The mint has interest-bearing configuration." },
  MetadataPointer: { control: false, description: "The mint points to external or separately stored metadata." },
  TokenMetadata: { control: false, description: "Token metadata extension is present." },
  MintCloseAuthority: { control: true, description: "A configured authority may close the mint account when program rules permit." },
  GroupPointer: { control: false, description: "Token group pointer metadata is present." },
  GroupMemberPointer: { control: false, description: "Token group-member pointer metadata is present." },
};
function publicKeyValue(value: any): string | null {
  return value && typeof value.toBase58 === "function" ? value.toBase58() : null;
}
export async function readToken2022Extensions(mint: any, mintAddress: PublicKey, connection = getSolanaConnection()): Promise<TokenExtension[]> {
  const types = getExtensionTypes(mint.tlvData);
  return Promise.all(types.map(async (type) => {
    const name = ExtensionType[type] || `Extension ${type}`;
    const d = descriptions[name] || { control: false, description: "An unclassified extension is present; inspect its configuration before relying on token behaviour." };
    let configuration: Record<string, string | number | boolean | null> | undefined;
    try {
      if (name === "TransferFeeConfig") {
        const fee = getTransferFeeConfig(mint) as any;
        if (fee) configuration = {
          feeConfigAuthority: publicKeyValue(fee.transferFeeConfigAuthority),
          withdrawWithheldAuthority: publicKeyValue(fee.withdrawWithheldAuthority),
          olderFeeBasisPoints: Number(fee.olderTransferFee?.transferFeeBasisPoints ?? 0),
          olderFeeEpoch: Number(fee.olderTransferFee?.epoch ?? 0n),
          olderMaximumFeeRaw: String(fee.olderTransferFee?.maximumFee ?? ""),
          newerFeeBasisPoints: Number(fee.newerTransferFee?.transferFeeBasisPoints ?? 0),
          newerFeeEpoch: Number(fee.newerTransferFee?.epoch ?? 0n),
          newerMaximumFeeRaw: String(fee.newerTransferFee?.maximumFee ?? ""),
        };
      } else if (name === "PermanentDelegate") {
        configuration = { delegate: publicKeyValue((getPermanentDelegate(mint) as any)?.delegate) };
      } else if (name === "DefaultAccountState") {
        const state = Number((getDefaultAccountState(mint) as any)?.state);
        configuration = { defaultAccountState: ({ 0: "Uninitialized", 1: "Initialized", 2: "Frozen" } as Record<number, string>)[state] ?? "unknown" };
      } else if (name === "MintCloseAuthority") {
        configuration = { closeAuthority: publicKeyValue((getMintCloseAuthority(mint) as any)?.closeAuthority) };
      } else if (name === "InterestBearingConfig") {
        const interest = getInterestBearingMintConfigState(mint) as any;
        if (interest) configuration = {
          rateAuthority: publicKeyValue(interest.rateAuthority),
          initializationTimestamp: Number(interest.initializationTimestamp),
          preUpdateAverageRate: Number(interest.preUpdateAverageRate),
          lastUpdateTimestamp: Number(interest.lastUpdateTimestamp),
          currentRate: Number(interest.currentRate),
        };
      } else if (name === "MetadataPointer") {
        const pointer = getMetadataPointerState(mint) as any;
        if (pointer) configuration = {
          authority: publicKeyValue(pointer.authority),
          metadataAddress: publicKeyValue(pointer.metadataAddress),
        };
      } else if (name === "TokenMetadata") {
        const metadata = await getTokenMetadata(connection, mintAddress) as any;
        if (metadata) configuration = {
          name: String(metadata.name ?? ""),
          symbol: String(metadata.symbol ?? ""),
          uri: String(metadata.uri ?? ""),
          updateAuthority: publicKeyValue(metadata.updateAuthority),
        };
      }
    } catch {
      configuration = { decodeStatus: "present-but-configuration-decode-failed" };
    }
    return { name, control: d.control, description: d.description, ...(configuration ? { configuration } : {}) };
  }));
}

async function inspectVerifiedProgramSource(programId: string): Promise<{
  sourceVerification: HookProgramInspection["sourceVerification"];
  sourceUrl: string | null; sourceAnalysis: string | null;
}> {
  const baseUrl = process.env.SOLANA_PROGRAM_SOURCE_API_URL;
  if (!baseUrl) return { sourceVerification: "not_attempted", sourceUrl: null, sourceAnalysis: null };
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("programId", programId);
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { sourceVerification: "unavailable", sourceUrl: null, sourceAnalysis: `Configured source provider returned HTTP ${response.status}.` };
    const data = await response.json() as { verified?: boolean; sourceCode?: string; sourceUrl?: string };
    if (data.verified !== true || typeof data.sourceCode !== "string" || !data.sourceCode.trim()) {
      return { sourceVerification: "unverified", sourceUrl: typeof data.sourceUrl === "string" ? data.sourceUrl : null, sourceAnalysis: "Provider did not supply verified source code. No code-level conclusion is available." };
    }
    const code = data.sourceCode.slice(0, 2_000_000);
    const checks = [
      ["transfer rejection / conditional failure", /require!\s*\(|return\s+Err|err!\s*\(/gi],
      ["allowlist / denylist controls", /allow.?list|white.?list|deny.?list|black.?list/gi],
      ["pause / freeze controls", /pause|freeze|halt/gi],
      ["privileged authority controls", /admin|authority|owner|governance|role/gi],
      ["fees / withholding logic", /fee|withheld|commission|bps/gi],
      ["address or amount restrictions", /destination|source|amount|limit|threshold/gi],
    ] as const;
    const findings = checks.map(([label, regex]) => {
      const matches = code.match(regex);
      return matches?.length ? `${label}: ${matches.length} keyword/pattern matches` : null;
    }).filter((x): x is string => Boolean(x));
    const digest = createHash("sha256").update(code).digest("hex");
    return {
      sourceVerification: "verified_source_available",
      sourceUrl: typeof data.sourceUrl === "string" ? data.sourceUrl : null,
      sourceAnalysis: `Source provider marked source as verified. SHA-256 ${digest}. Static keyword screening only: ${findings.join("; ") || "no configured keyword patterns matched"}. This is not a semantic security audit, bytecode equivalence check or proof of runtime behaviour.`,
    };
  } catch (error) {
    return { sourceVerification: "unavailable", sourceUrl: null, sourceAnalysis: error instanceof Error ? error.message : "Verified source provider unavailable." };
  }
}
export async function inspectTransferHook(mint: any): Promise<{ extension: TokenExtension | null; inspection: HookProgramInspection | null }> {
  let extension: TokenExtension | null = null;
  let programId = "";
  try {
    const hook = getTransferHook(mint);
    if (!hook?.programId) return { extension: null, inspection: null };
    programId = hook.programId.toBase58();
    extension = {
      name: "TransferHook",
      control: true,
      description: "Transfers invoke the configured hook program. Its account metadata is inspected; source code and runtime behaviour are not audited.",
      configuration: { hookProgramId: programId, hookAuthority: hook.authority?.toBase58() ?? null },
    };
    const connection = getSolanaConnection();
    const programKey = new PublicKey(programId);
    const programAccount = await connection.getAccountInfo(programKey, "confirmed");
    if (!programAccount) return { extension, inspection: {
      programId, accountExists: false, executable: null, ownerProgram: null, upgradeAuthority: null,
      upgradeAuthorityKnown: false, lastDeployedSlot: null, note: "Hook program account was not found at inspection time.",
      sourceVerification: "unverified", sourceUrl: null, sourceAnalysis: null,
    } };
    let upgradeAuthority: string | null = null;
    let upgradeAuthorityKnown = false;
    let lastDeployedSlot: number | null = null;
    if (programAccount.owner.toBase58() === UPGRADEABLE_LOADER
      && programAccount.data.length >= 36 && programAccount.data.readUInt32LE(0) === 2) {
      try {
        const programDataKey = new PublicKey(programAccount.data.subarray(4, 36));
        const programData = await connection.getAccountInfo(programDataKey, "confirmed");
        if (programData && programData.owner.toBase58() === UPGRADEABLE_LOADER
          && programData.data.length >= 13 && programData.data.readUInt32LE(0) === 3) {
          lastDeployedSlot = Number(programData.data.readBigUInt64LE(4));
          const optionTag = programData.data[12];
          if (optionTag === 0) { upgradeAuthority = null; upgradeAuthorityKnown = true; }
          else if (optionTag === 1 && programData.data.length >= 45) {
            upgradeAuthority = new PublicKey(programData.data.subarray(13, 45)).toBase58();
            upgradeAuthorityKnown = true;
          }
        }
      } catch { /* Preserve unknown when loader metadata cannot be decoded. */ }
    }
    const source = await inspectVerifiedProgramSource(programId);
    return { extension, inspection: {
      programId, accountExists: true, executable: programAccount.executable,
      ownerProgram: programAccount.owner.toBase58(), upgradeAuthority, upgradeAuthorityKnown, lastDeployedSlot,
      note: source.sourceVerification === "verified_source_available"
        ? "Verified source was retrieved from the configured source provider and screened with limited static keyword checks. This is not a security audit or bytecode-equivalence verification."
        : "Account metadata only. Program source, deployed bytecode, governance and runtime behaviour have not been audited.",
      sourceVerification: source.sourceVerification,
      sourceUrl: source.sourceUrl ?? `https://explorer.solana.com/address/${programId}`,
      sourceAnalysis: source.sourceAnalysis,
    } };
  } catch (error) {
    return {
      extension,
      inspection: programId ? {
        programId, accountExists: false, executable: null, ownerProgram: null, upgradeAuthority: null,
        upgradeAuthorityKnown: false, lastDeployedSlot: null,
        note: error instanceof Error ? `Hook program inspection unavailable: ${error.message}` : "Hook program inspection unavailable.",
        sourceVerification: "unavailable", sourceUrl: `https://explorer.solana.com/address/${programId}`, sourceAnalysis: error instanceof Error ? error.message : null,
      } : null,
    };
  }
}
