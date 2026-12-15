import { NextRequest, NextResponse } from "next/server";
import { allowApiRequest } from "@/lib/request-guard";
import { investigateWallet } from "@/lib/wallet-intelligence";
import type { CounterpartyPassport } from "@/types";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const gate = await allowApiRequest(request);
  if (!gate.allowed) return NextResponse.json(
    { error: "Request rate limit reached. Try again shortly." },
    { status: 429, headers: { "retry-after": String(gate.retryAfter) } },
  );

  try {
    const body = await request.json();
    const address = typeof body?.address === "string" ? body.address.trim() : "";
    if (!address || address.length > 64) {
      return NextResponse.json({ error: "A Solana wallet address is required." }, { status: 400 });
    }
    const result = await investigateWallet(address, "solana");
    const passport: CounterpartyPassport = {
      address: result.address,
      observedAt: result.observedAt,
      accountExists: result.account.exists,
      oldestObservedTransaction: result.account.oldestObservedActivityAt,
      sampledTransactions: result.account.sampledTransactions,
      failedTransactions: result.account.failedTransactions ?? 0,
      successRatePct: result.account.successRatePct,
      uniqueCounterparties: result.counterparties.length,
      counterparties: result.counterparties.map(x => x.address),
      transferInstructionCount: result.activity.transferCount,
      coinGeckoBalances: {
        status: "unavailable",
        endpoint: "Not used for Solana wallet balances",
        tokenCount: result.portfolio.holdingsCount,
        data: result.portfolio.holdings,
        reason: "Solana native SOL, SPL and Token-2022 balances are read from Solana RPC. CoinGecko Wallet Lookup is not called for Solana.",
      },
      coinGeckoActivity: {
        transfersStatus: result.activity.transfersStatus,
        transferCount: result.activity.transferCount,
        transferPagesFetched: 0,
        transferSampleCapReached: result.activity.transferSampleCapReached,
        tradesStatus: "unavailable",
        tradeCount: result.activity.tradeCount,
        tradePagesFetched: 0,
        tradeSampleCapReached: result.activity.tradeSampleCapReached,
        pnlStatus: "unavailable",
        pnlData: null,
        endpointErrors: result.endpointChecks.filter(x => x.status === "unavailable").map(x => ({
          endpoint: x.endpoint, reason: x.reason ?? "Unavailable",
        })),
      },
      relationshipGraph: {
        nodes: result.relationshipGraph.nodes.filter(x => x.type === "wallet" || x.type === "counterparty").map(x => ({
          id: x.id, type: x.type as "wallet" | "counterparty", activityCount: x.activityCount,
        })),
        edges: result.relationshipGraph.edges.filter(x => x.type === "transfer" || x.type === "trade").map(x => ({
          from: x.from, to: x.to, type: x.type as "transfer" | "trade", count: x.count,
        })),
        sampleOnly: true,
      },
      limitations: result.limitations,
    };
    return NextResponse.json({ passport });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Counterparty research failed." },
      { status: 400 },
    );
  }
}
