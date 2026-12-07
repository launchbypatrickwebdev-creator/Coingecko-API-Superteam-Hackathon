import type { EvidenceItem } from "@/types";
export class EvidenceCollector{private items:EvidenceItem[]=[];add(item:EvidenceItem){this.items.push(item);}all(){return [...this.items];}}
