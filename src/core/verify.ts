// Discord signs every interaction with Ed25519. Requests that fail this check must get a 401, and
// Discord tests that before it accepts the endpoint URL.
import { createPublicKey, verify, type KeyObject } from 'node:crypto';

// DER prefix for a raw 32-byte Ed25519 public key (SubjectPublicKeyInfo).
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const keys = new Map<string, KeyObject>();
function keyFor(publicKeyHex: string) {
  let key = keys.get(publicKeyHex);
  if (!key) {
    key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    keys.set(publicKeyHex, key);
  }
  return key;
}

export function verifyDiscordRequest(
  publicKeyHex: string,
  signatureHex: string | undefined,
  timestamp: string | undefined,
  rawBody: string,
): boolean {
  if (!signatureHex || !timestamp || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
  try {
    return verify(null, Buffer.from(timestamp + rawBody), keyFor(publicKeyHex), Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}
