import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import { generateNonce, isOriginAllowed, issueSessionToken, rateLimitKeyHash, sha256Hex, verifySessionToken } from '../src/auth.mjs';

const TEST_SECRET = 'kithkey-local-test-secret-0123456789';

test('generateNonce produces 32-char random hex and sha256Hex hashes deterministically', async () => {
  const n1 = generateNonce();
  const n2 = generateNonce();
  assert.equal(n1.length, 32);
  assert.notEqual(n1, n2);
  assert.equal(await sha256Hex(n1), await sha256Hex(n1));
});

test('issueSessionToken and verifySessionToken round-trip and reject tampering', async () => {
  const addr = '0x71C7656EC7ab88b098defB751B7401B5f6d89A4e';
  const token = await issueSessionToken(addr, TEST_SECRET, 3600);
  const verified = await verifySessionToken(token, TEST_SECRET);
  assert.equal(verified.sub, addr.toLowerCase());

  const tampered = token.slice(0, -2) + 'xx';
  assert.equal(await verifySessionToken(tampered, TEST_SECRET), null);
  assert.equal(await verifySessionToken(token, 'wrong-secret-0123456789'), null);
});

test('verifySessionToken rejects expired tokens', async () => {
  const token = await issueSessionToken('0x0000000000000000000000000000000000000001', TEST_SECRET, -10);
  assert.equal(await verifySessionToken(token, TEST_SECRET), null);
});

test('rateLimitKeyHash scopes by IP and minute bucket, and isOriginAllowed enforces allowlist', async () => {
  const k1 = await rateLimitKeyHash('1.2.3.4', TEST_SECRET, 100);
  const k2 = await rateLimitKeyHash('1.2.3.4', TEST_SECRET, 101);
  const k3 = await rateLimitKeyHash('5.6.7.8', TEST_SECRET, 100);
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);

  assert.equal(isOriginAllowed('https://kithkey.xyz', 'https://kithkey.xyz/'), true);
  assert.equal(isOriginAllowed('https://evil.xyz', 'https://kithkey.xyz'), false);
  assert.equal(isOriginAllowed(null, '*'), true);
});
