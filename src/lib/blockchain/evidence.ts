import type { BlockchainEvidenceRecord } from "./types";

export function createBlockchainEvidence(input: Omit<BlockchainEvidenceRecord, "observedAt"> & { observedAt?: string }): BlockchainEvidenceRecord {
  return { ...input, observedAt: input.observedAt ?? new Date().toISOString() };
}

export function explorerReference(baseUrl: string, nativeId: string): string {
  return `${baseUrl.replace(/\/$/, "")}/${encodeURIComponent(nativeId)}`;
}
