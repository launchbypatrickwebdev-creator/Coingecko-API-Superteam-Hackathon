import type { Assessment } from "@/types";
export interface JasnyxAssessmentAttachment {
  schemaVersion: "2.0";
  source: "jasnyx-market-integrity-agent";
  assessmentId: string;
  dealId: string;
  mintAddress: string;
  recommendation: Assessment["recommendation"];
  riskLevel: Assessment["riskLevel"];
  indicatorScore: number | null;
  confidence: Assessment["confidence"];
  assessedAt: string;
  policyViolations: string[];
  evidence: Assessment["evidence"];
  dataQuality: Assessment["dataQuality"];
  marketGraph: Assessment["marketGraph"];
  transactionIntelligence: Assessment["transactionIntelligence"];
  riskScenarios: Assessment["riskScenarios"];
  nextEvidenceNeeded: Assessment["nextEvidenceNeeded"];
  solanaControls: {
    tokenProgram: Assessment["solana"]["tokenProgram"];
    mintAuthority: Assessment["solana"]["mintAuthority"];
    freezeAuthority: Assessment["solana"]["freezeAuthority"];
    extensions: Assessment["solana"]["extensions"];
    transferHook: Assessment["solana"]["transferHook"];
    ownerConcentration: Assessment["solana"]["ownerConcentration"];
  };
  passportVersion: "2.0";
  decisionAuthority: "jasnyx-deal-lifecycle-and-wallet-owner";
}
export function toJasnyxAttachment(a: Assessment, dealId: string): JasnyxAssessmentAttachment {
  return {
    schemaVersion: "2.0",
    source: "jasnyx-market-integrity-agent",
    assessmentId: a.id,
    dealId,
    mintAddress: a.mintAddress,
    recommendation: a.recommendation,
    riskLevel: a.riskLevel,
    indicatorScore: a.indicatorScore,
    confidence: a.confidence,
    assessedAt: a.assessedAt,
    policyViolations: a.policyViolations,
    evidence: a.evidence,
    dataQuality: a.dataQuality,
    marketGraph: a.marketGraph,
    transactionIntelligence: a.transactionIntelligence,
    riskScenarios: a.riskScenarios,
    nextEvidenceNeeded: a.nextEvidenceNeeded,
    solanaControls: {
      tokenProgram: a.solana.tokenProgram,
      mintAuthority: a.solana.mintAuthority,
      freezeAuthority: a.solana.freezeAuthority,
      extensions: a.solana.extensions,
      transferHook: a.solana.transferHook,
      ownerConcentration: a.solana.ownerConcentration,
    },
    passportVersion: "2.0",
    decisionAuthority: "jasnyx-deal-lifecycle-and-wallet-owner",
  };
}
