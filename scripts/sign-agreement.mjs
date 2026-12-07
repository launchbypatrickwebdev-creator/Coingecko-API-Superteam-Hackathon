import { readFile, writeFile } from 'node:fs/promises';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function decodeBase58(value) {
  let number = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error('Secret key must be base58 encoded.');
    number = number * 58n + BigInt(digit);
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const body = number === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  return Buffer.concat([Buffer.alloc(value.match(/^1*/)?.[0].length ?? 0), body]);
}
function encodeBase58(bytes) {
  let number = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let result = '';
  while (number > 0n) {
    const remainder = Number(number % 58n);
    result = alphabet[remainder] + result;
    number /= 58n;
  }
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  return '1'.repeat(zeros) + result;
}
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

const input = process.argv[2];
if (!input) throw new Error('Usage: node scripts/sign-agreement.mjs <terms.json> [output.json]');
const secret = process.env.JASNYX_AGREEMENT_SIGNER_SECRET_KEY;
if (!secret) throw new Error('Set JASNYX_AGREEMENT_SIGNER_SECRET_KEY in the current shell. Never put it in .env.local or commit it.');
const secretBytes = decodeBase58(secret.trim());
if (secretBytes.length !== 64 && secretBytes.length !== 32) throw new Error('Expected a 32-byte Ed25519 seed or 64-byte Solana secret key, base58 encoded.');
const seed = secretBytes.subarray(0, 32);
const privateKey = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
const publicDer = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
const signerPublicKey = encodeBase58(publicDer.subarray(publicDer.length - 32));
const terms = JSON.parse(await readFile(input, 'utf8'));
terms.signerPublicKey = signerPublicKey;
for (const key of ['dealId', 'network', 'mint', 'recipient', 'minimumAmount', 'expiresAt']) {
  if (terms[key] === undefined || terms[key] === null || String(terms[key]).trim() === '') throw new Error(`Agreement terms are missing ${key}.`);
}
if (terms.network !== 'solana') throw new Error('This verifier currently supports network="solana" only.');
const signature = sign(null, Buffer.from(stable(terms)), privateKey);
const output = process.argv[3] || input.replace(/\.json$/i, '.signed.json');
await writeFile(output, `${JSON.stringify({ terms, signature: encodeBase58(signature) }, null, 2)}\n`, { mode: 0o600 });
console.log(`Signed agreement written to ${output}`);
console.log(`Signer public key: ${signerPublicKey}`);
console.log('The private key was not written to the output file.');
