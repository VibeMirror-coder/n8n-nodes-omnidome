import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { createServer } from 'node:http';

// OFFLINE FIXTURE ONLY: local HTTP, synthetic Ed25519 authorizations, no USDC or x402 SDK.
// Demonstrates invariants expected from any real payer: unknown != failed;
// 409 may resend the SAME authorization, 503 must not create a new one.
const NETWORK = 'eip155:84532';
const PAYEE = 'synthetic-provider';
const AMOUNT = '10000';
const digest = s => createHash('sha256').update(s).digest('hex');
const signingKeys = generateKeyPairSync('ed25519');
const pubkey = signingKeys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
const operationKey = 'fixture-payment-' + digest('one logical purchase').slice(0, 16);
const originalRequestDigest = digest(JSON.stringify({ operation: 'demo-read' }));

async function scenario(mode) {
  const counters = { signed: 0, authorizedRequests: 0, executions: 0, identicalResends: 0 };
  let firstAuthorization = null;
  const server = createServer(async (req, res) => {
    const send = (status, obj, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(obj));
    };
    if (req.url !== '/one-purchase' || req.method !== 'POST') return send(404, { error: 'not_found' });
    const token = req.headers['x-synthetic-authorization'];
    if (!token) return send(402, {
      reason: 'payment_required', payee: PAYEE, network: NETWORK,
      amountAtomic: AMOUNT, operationKey, requestDigest: originalRequestDigest,
      synthetic: true,
    });
    let decoded;
    try {
      decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
      const bytes = Buffer.from(decoded.payload, 'base64url');
      const ok = verify(null, bytes, signingKeys.publicKey, Buffer.from(decoded.signature, 'base64url'));
      const p = JSON.parse(bytes.toString('utf8'));
      if (!ok || decoded.publicKey !== pubkey || p.operationKey !== operationKey ||
          p.network !== NETWORK || p.payee !== PAYEE || p.amountAtomic !== AMOUNT ||
          p.requestDigest !== originalRequestDigest) throw Error('invalid_auth');
    } catch { return send(403, { reason: 'invalid_authorization' }); }
    counters.authorizedRequests++;
    if (firstAuthorization && token !== firstAuthorization) return send(409, { reason: 'new_auth_for_same_purchase_denied' });
    if (firstAuthorization === token) counters.identicalResends++;
    else firstAuthorization = token;
    if (mode === 'in_flight' && counters.authorizedRequests === 1) {
      counters.executions++; // synthetic business commit already happened; reply says still in flight
      return send(409, { reason: 'operation_in_flight', retry: 'same_payment' }, { 'retry-after': '0' });
    }
    if (mode === 'unresolved') return send(503, { reason: 'payment_unresolved', retry: 'none' });
    if (mode === 'bad_402') return send(402, { reason: 'payment_required', synthetic: true });
    if (mode === 'instant') counters.executions++;
    return send(200, { ok: true, result: 'synthetic_result', operationKey });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/one-purchase';
  let decision = 'UNKNOWN';
  try {
    const request = headers => fetch(url, { method: 'POST', headers: headers || {} });
    const first = await request();
    assert.equal(first.status, 402);
    const quote = await first.json();
    assert.equal(quote.payee, PAYEE);
    assert.equal(quote.network, NETWORK);
    assert.equal(quote.amountAtomic, AMOUNT);
    assert.equal(quote.operationKey, operationKey);
    assert.equal(quote.requestDigest, originalRequestDigest);
    const payload = Buffer.from(JSON.stringify({
      operationKey, network: NETWORK, payee: PAYEE, amountAtomic: AMOUNT,
      requestDigest: originalRequestDigest,
    }));
    // This is a mock authorization, NOT a Base wallet signature or real x402 payment.
    counters.signed++;
    const authorization = Buffer.from(JSON.stringify({
      publicKey: pubkey,
      payload: payload.toString('base64url'),
      signature: sign(null, payload, signingKeys.privateKey).toString('base64url'),
    })).toString('base64url');
    const headers = { 'x-synthetic-authorization': authorization };
    let response = await request(headers);
    if (response.status === 409) {
      const status = await response.json();
      if (status.reason === 'operation_in_flight' && status.retry === 'same_payment') {
        response = await request(headers); // reuse EXACT bytes; NEVER sign again
      }
    }
    if (response.status === 200) decision = 'DELIVERED_SYNTHETIC';
    else if (response.status === 503) {
      const body = await response.json();
      assert.equal(body.reason, 'payment_unresolved');
      assert.equal(response.headers.has('retry-after'), false);
      decision = 'UNKNOWN_DO_NOT_REAUTHORIZE';
    } else if (response.status === 402) decision = 'UNSAFE_NEW_402_REFUSED';
    else if (response.status !== 200) decision = 'UNKNOWN_OTHER';
  } finally {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
  assert.equal(counters.signed, 1, 'one logical purchase must never sign twice');
  if (mode === 'in_flight') {
    assert.equal(decision, 'DELIVERED_SYNTHETIC');
    assert.deepEqual(counters, { signed: 1, authorizedRequests: 2, executions: 1, identicalResends: 1 });
  } else if (mode === 'unresolved') {
    assert.equal(decision, 'UNKNOWN_DO_NOT_REAUTHORIZE');
    assert.equal(counters.authorizedRequests, 1);
  } else if (mode === 'bad_402') {
    assert.equal(decision, 'UNSAFE_NEW_402_REFUSED');
    assert.equal(counters.authorizedRequests, 1);
  } else if (mode === 'instant') {
    assert.equal(decision, 'DELIVERED_SYNTHETIC');
    assert.equal(counters.executions, 1);
  }
  return { mode, decision, ...counters, realChainTransfers: 0 };
}

const results = [];
for (const mode of ['in_flight', 'unresolved', 'bad_402', 'instant']) results.push(await scenario(mode));
console.log(JSON.stringify({ suite: 'SYNTHETIC_ONLY_NO_FUNDS', results, passed: results.length }, null, 2));
