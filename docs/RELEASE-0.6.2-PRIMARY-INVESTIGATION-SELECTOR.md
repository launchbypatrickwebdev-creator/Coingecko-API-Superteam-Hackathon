# Release 0.6.2 — Primary investigation selector

## What changed

- Added a prominent **Choose an investigation** section directly below the dashboard heading.
- Added two equally visible, interactive workspace cards: **Token Intelligence** and **Wallet Intelligence**.
- Each card switches to its corresponding existing investigation workspace and its own input/assessment controls.
- Preserved the existing Token Intelligence assessment form and its policy controls.
- Preserved the existing Wallet Intelligence implementation, network selector, public-address investigation flow, results, evidence and token cross-investigation action.
- Kept the sidebar workspace links in place; the new selector makes the two primary investigation paths visible in the main dashboard rather than relying on sidebar navigation.
- Added responsive styling so the two options sit side-by-side on wider screens and stack on narrow screens.

## Scope

This is a dashboard navigation and presentation correction. It does not add new wallet data providers, alter wallet-analysis logic, change API routes, or claim new network/endpoint coverage.

## Validation

The patch is intended to be applied over the supplied `jasnyx-market-integrity-agent zip (6)` project. Run the project's typecheck, lint and production build after applying it.
