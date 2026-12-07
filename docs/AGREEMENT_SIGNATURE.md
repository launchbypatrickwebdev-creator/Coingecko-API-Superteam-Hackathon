# Signed agreement evidence for Transaction Truth verification

The transaction verifier can optionally verify an Ed25519-signed agreement object. This proves that the submitted terms were signed by the public key in `signerPublicKey`; it does not prove that the key belongs to a particular human, organization, agent or authoritative Jasnyx deal unless a trusted identity/deal registry independently establishes that link.

## Agreement terms

Create a JSON file containing these fields:

```json
{
  "dealId": "your-deal-reference",
  "network": "solana",
  "mint": "TOKEN_MINT_PUBLIC_KEY",
  "recipient": "RECIPIENT_WALLET_PUBLIC_KEY",
  "sourceAddress": "OPTIONAL_SENDER_WALLET_PUBLIC_KEY",
  "minimumAmount": "100.00",
  "expiresAt": "2026-12-31T23:59:59.000Z"
}
```

The signing script adds `signerPublicKey` derived from the supplied Solana keypair. The detached signature covers the complete canonical JSON terms object, including `signerPublicKey`.

## Sign locally

Use a 32-byte Ed25519 seed or 64-byte Solana secret key, base58 encoded. Keep it in a temporary shell environment variable; do not place it in `.env.local`, the project, screenshots, terminal recordings or Git.

PowerShell example:

```powershell
$env:JASNYX_AGREEMENT_SIGNER_SECRET_KEY = "YOUR_BASE58_SECRET_KEY"
node scripts/sign-agreement.mjs .\agreement-terms.json
Remove-Item Env:JASNYX_AGREEMENT_SIGNER_SECRET_KEY
```

The script writes `agreement-terms.signed.json` containing `{ "terms": { ... }, "signature": "..." }` and uses restrictive file permissions where supported. Paste the `terms` object into the Transaction Truth workspace's signed-agreement JSON field and the detached `signature` into its signature field.

## Verification behaviour

The server:

1. Verifies the detached Ed25519 signature over canonicalized terms.
2. Checks expiry.
3. Checks `network`, `mint`, `recipient`, `minimumAmount` and the optional deal reference against the request.
4. Checks whether `signerPublicKey` appears among the transaction's observed signers.
5. Records the detached signature and a SHA-256 hash of the canonical signed terms, and reports agreement signature/terms verification separately from the observed token-balance outcome.

If the agreement is invalid, expired, mismatched or signed by a key absent from the transaction signers, the record is not labelled as a fully matched agreement-to-execution result.

This is a portable signed-evidence format, not a live lookup of an authoritative Jasnyx deal record, a legal-signature service, a wallet authorization, or proof of agent mandate enforcement. The private key never needs to be placed on the web server.
