import type { EvidenceItem } from "@/types";
export function makeEvidence(input:Omit<EvidenceItem,"id"|"observedAt">):EvidenceItem{return {...input,id:crypto.randomUUID(),observedAt:new Date().toISOString()};}
