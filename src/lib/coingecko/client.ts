const DEFAULT_BASE = "https://pro-api.coingecko.com/api/v3";
export class CoinGeckoError extends Error { constructor(message: string, public status?: number, public endpoint?: string) { super(message); this.name="CoinGeckoError"; } }
export async function cgGet(path: string, params: Record<string,string> = {}) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new CoinGeckoError("COINGECKO_API_KEY is not configured.", 0, path);
  const base=(process.env.COINGECKO_API_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
  const url=new URL(base+path); Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  const response=await fetch(url,{headers:{"x-cg-pro-api-key":key,accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!response.ok){
    const body=await response.text().catch(()=>"");
    const reason=response.status===401||response.status===403?"Key rejected or endpoint not enabled for this API plan.":response.status===429?"CoinGecko rate limit reached.":`CoinGecko returned HTTP ${response.status}.`;
    throw new CoinGeckoError(`${reason}${body?` ${body.slice(0,180)}`:""}`,response.status,path);
  }
  return response.json();
}
export function num(v: unknown): number|null { if(v===null||v===undefined||v==="")return null; const n=Number(v);return Number.isFinite(n)?n:null; }
export function firstNum(...values: unknown[]): number|null { for(const v of values){const n=num(v);if(n!==null)return n;}return null; }
