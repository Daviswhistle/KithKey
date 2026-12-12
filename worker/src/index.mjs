import { verifyMessage } from 'viem';
import { generateNonce, isOriginAllowed, issueSessionToken, rateLimitKeyHash, sha256Hex, verifySessionToken } from './auth.mjs';
import { relayExecuteHandover } from './relay.mjs';
import { dispatchEmailAlert, dispatchTelegramAlert } from './alerts.mjs';

const GET_PLAN_STATUS_SELECTOR = '0xd83adc35'; // keccak256('getPlanStatus(address)')[0..4]

async function readPlanStatusRpc(rpcUrl, contractAddress, ownerAddress) {
  if (!rpcUrl) return null;
  const paddedOwner = ownerAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to: contractAddress, data: `${GET_PLAN_STATUS_SELECTOR}${paddedOwner}` }, 'latest'],
    }),
  });
  const json = await res.json();
  if (!json.result || json.result === '0x') return null;
  return Number(BigInt(json.result));
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env?.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function jsonResponse(data, env, status = 200) {
  return jsonResponse(data, { status, headers: corsHeaders(env) });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'kithkey-watcher' }, env);
    }

    if (request.method === 'GET' && url.pathname === '/api/auth/nonce') {
      const nowSec = Math.floor(Date.now() / 1000);
      const bucket = Math.floor(nowSec / 60);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const rlKey = await rateLimitKeyHash(ip, env.SIWE_SECRET, bucket);
      const rlRow = await env.DB.prepare('SELECT count FROM rate_limits WHERE key_hash = ?1 AND expires_at > ?2')
        .bind(rlKey, nowSec)
        .first();
      if (rlRow && rlRow.count >= 10) {
        return jsonResponse({ error: 'Rate limit exceeded' }, env, 429);
      }
      await env.DB.prepare(
        `INSERT INTO rate_limits (key_hash, count, expires_at) VALUES (?1, 1, ?2)
         ON CONFLICT(key_hash) DO UPDATE SET count = count + 1, expires_at = excluded.expires_at`,
      )
        .bind(rlKey, nowSec + 120)
        .run();

      const nonce = generateNonce();
      const nonceHash = await sha256Hex(nonce);
      const expiresAt = Math.floor(Date.now() / 1000) + 600;
      await env.DB.prepare('INSERT INTO auth_nonces (nonce_hash, expires_at) VALUES (?1, ?2)')
        .bind(nonceHash, expiresAt)
        .run();
      return jsonResponse({ nonce, expiresAt }, env);
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/verify') {
      if (!isOriginAllowed(request.headers.get('Origin'), env.ALLOWED_ORIGIN)) {
        return jsonResponse({ error: 'Origin not allowed' }, env, 403);
      }
      const body = await request.json().catch(() => null);
      if (!body || !/^0x[a-fA-F0-9]{40}$/.test(body.address || '') || !body.nonce || !body.signature) {
        return jsonResponse({ error: 'Invalid auth payload' }, env, 400);
      }
      const nonceHash = await sha256Hex(body.nonce);
      const now = Math.floor(Date.now() / 1000);
      const deleted = await env.DB.prepare(
        'DELETE FROM auth_nonces WHERE nonce_hash = ?1 AND expires_at > ?2 RETURNING nonce_hash',
      )
        .bind(nonceHash, now)
        .first();

      if (!deleted) {
        return jsonResponse({ error: 'Nonce expired or already used' }, env, 401);
      }

      const validSig = await verifyMessage({
        address: body.address,
        message: body.message,
        signature: body.signature,
      }).catch(() => false);
      if (!validSig || !String(body.message || '').includes(body.nonce)) {
        return jsonResponse({ error: 'Invalid wallet signature' }, env, 401);
      }
      const token = await issueSessionToken(body.address, env.SIWE_SECRET);
      return jsonResponse({ token, address: body.address.toLowerCase() }, env);
    }

    if (url.pathname === '/api/watchers') {
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const session = await verifySessionToken(token, env.SIWE_SECRET).catch(() => null);
      if (!session) {
        return jsonResponse({ error: 'Unauthorized' }, env, 401);
      }

      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT * FROM watchers WHERE owner_address = ?1')
          .bind(session.sub)
          .first();
        return jsonResponse({ watcher: row || null }, env);
      }

      if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM watchers WHERE owner_address = ?1')
          .bind(session.sub)
          .run();
        return jsonResponse({ ok: true }, env);
      }

      if (request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (!body || !/^0x[a-fA-F0-9]{40}$/.test(body.contractAddress || '')) {
          return jsonResponse({ error: 'Invalid contractAddress' }, env, 400);
        }
        const mode = body.mode === 'safe' ? 'safe' : 'allowance';
        const now = Math.floor(Date.now() / 1000);
        await env.DB.prepare(
          `INSERT INTO watchers (owner_address, mode, contract_address, notify_email, notify_telegram, tier, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
           ON CONFLICT(owner_address) DO UPDATE SET
             mode = excluded.mode,
             contract_address = excluded.contract_address,
             notify_email = excluded.notify_email,
             notify_telegram = excluded.notify_telegram,
             tier = excluded.tier,
             updated_at = excluded.updated_at`,
        )
          .bind(
            session.sub,
            mode,
            body.contractAddress.toLowerCase(),
            body.notifyEmail || null,
            body.notifyTelegram || null,
            body.tier === 'pro' ? 'pro' : 'free',
            now,
          )
          .run();
        return jsonResponse({ ok: true, ownerAddress: session.sub }, env);
      }
    }

    return jsonResponse({ error: 'Not found' }, env, 404);
  },

  async scheduled(_event, env) {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('DELETE FROM auth_nonces WHERE expires_at <= ?1').bind(now).run();
    await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at <= ?1').bind(now).run();

    const { results } = await env.DB.prepare(
      'SELECT owner_address, contract_address, notify_email, notify_telegram, tier FROM watchers LIMIT 200',
    ).all();

    for (const w of results) {
      const status = await readPlanStatusRpc(env.BASE_RPC_URL, w.contract_address, w.owner_address);
      if (status === 2 || status === 3) {
        const eventType = status === 3 ? 'CLAIM_FILED_7D' : 'HEARTBEAT_EXPIRED';
        const recent = await env.DB.prepare(
          'SELECT id FROM alert_log WHERE owner_address = ?1 AND event_type = ?2 AND sent_at > ?3',
        )
          .bind(w.owner_address, eventType, now - 86400)
          .first();
        if (recent) continue;

        const msg =
          status === 3
            ? '[KithKey 긴급] 지정 수령인의 비상 인계 신청이 접수되었습니다. 7일 내 기한을 연장하면 취소됩니다.'
            : '[KithKey 알림] 확인 기한이 만료되었습니다. 지갑에서 기한을 연장해 주세요.';

        await Promise.all([
          dispatchEmailAlert(env, w.notify_email, '[KithKey] 비상 인계 상태 알림', msg),
          dispatchTelegramAlert(env, w.notify_telegram, msg),
        ]);
        await env.DB.prepare(
          'INSERT INTO alert_log (owner_address, event_type, sent_at) VALUES (?1, ?2, ?3)',
        )
          .bind(w.owner_address, eventType, now)
          .run();
      } else if (status === 4 && w.tier === 'pro') {
        const res = await relayExecuteHandover(env, w.contract_address, w.owner_address).catch(() => null);
        if (res && res.relayed) {
          await env.DB.prepare(
            'INSERT INTO alert_log (owner_address, event_type, sent_at) VALUES (?1, ?2, ?3)',
          )
            .bind(w.owner_address, `RELAYED:${res.hash}`, now)
            .run();
        }
      }
    }
  },
};
