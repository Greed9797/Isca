import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import handler from '../api/track.js';

const sha256 = value => createHash('sha256').update(value).digest('hex');

function mockRes() {
    const res = { headers: {}, statusCode: 0, body: null };
    res.setHeader = (key, value) => { res.headers[key] = value; };
    res.status = code => { res.statusCode = code; return res; };
    res.json = body => { res.body = body; return res; };
    res.end = () => { res.ended = true; return res; };
    return res;
}

function mockReq({ body, headers = {}, method = 'POST' }) {
    return { method, body, headers, socket: { remoteAddress: '10.0.0.9' } };
}

async function run(req, { respond } = {}) {
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        calls.push({ url, payload: JSON.parse(options.body) });
        return respond
            ? respond()
            : { ok: true, status: 200, json: async () => ({ events_received: 1 }) };
    };
    process.env.META_ACCESS_TOKEN = 'test-token';
    try {
        const res = mockRes();
        await handler(req, res);
        return { res, calls };
    } finally {
        globalThis.fetch = originalFetch;
        delete process.env.META_ACCESS_TOKEN;
    }
}

test('envia identidade completa do visitante para a Meta', async () => {
    const { res, calls } = await run(mockReq({
        body: {
            event_name: 'Lead',
            event_id: 'Lead_1700000000000',
            event_source_url: 'https://cg.leonardoames.com.br/',
            external_id: '  AAAA-BBBB-CCCC  ',
            fbp: 'fb.1.1700000000000.111',
            fbc: 'fb.1.1700000000000.222',
            em: 'Lead@Example.com ',
            ph: '(11) 99999-8888',
        },
        headers: {
            'x-forwarded-for': '189.1.2.3, 10.0.0.1',
            'user-agent': 'Mozilla/5.0 (Macintosh)',
        },
    }));

    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 1);

    const { user_data: userData, event_id: eventId } = calls[0].payload.data[0];
    assert.equal(userData.external_id, sha256('aaaa-bbbb-cccc'));
    assert.equal(userData.fbp, 'fb.1.1700000000000.111');
    assert.equal(userData.fbc, 'fb.1.1700000000000.222');
    assert.equal(userData.client_ip_address, '189.1.2.3');
    assert.equal(userData.client_user_agent, 'Mozilla/5.0 (Macintosh)');
    assert.equal(userData.em, sha256('lead@example.com'));
    assert.equal(userData.ph, sha256('11999998888'));
    assert.equal(eventId, 'Lead_1700000000000');
});

test('cai para x-real-ip e depois para o socket quando não há x-forwarded-for', async () => {
    const real = await run(mockReq({
        body: { event_name: 'PageView' },
        headers: { 'x-real-ip': '203.0.113.7' },
    }));
    assert.equal(real.calls[0].payload.data[0].user_data.client_ip_address, '203.0.113.7');

    const socket = await run(mockReq({ body: { event_name: 'PageView' } }));
    assert.equal(socket.calls[0].payload.data[0].user_data.client_ip_address, '10.0.0.9');
});

test('omite fbp, fbc e external_id quando não vierem no body', async () => {
    const { calls } = await run(mockReq({ body: { event_name: 'PageView' } }));
    const userData = calls[0].payload.data[0].user_data;
    assert.equal('fbp' in userData, false);
    assert.equal('fbc' in userData, false);
    assert.equal('external_id' in userData, false);
    assert.equal(userData.client_user_agent, '');
});

test('segue exigindo event_name', async () => {
    const { res, calls } = await run(mockReq({ body: { event_id: 'x' } }));
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
});

test('origem permitida recebe ACAO igual à origem e Vary', async () => {
    const { res } = await run(mockReq({
        body: { event_name: 'PageView' },
        headers: { origin: 'https://w3ecommerce.com.br' },
    }));
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://w3ecommerce.com.br');
    assert.equal(res.headers.vary || res.headers.Vary, 'Origin');
    assert.equal(res.headers['Access-Control-Allow-Methods'], 'POST, OPTIONS');
    assert.equal(res.headers['Access-Control-Allow-Headers'], 'Content-Type');
    assert.equal(res.headers['Access-Control-Max-Age'], '86400');
});

test('origem desconhecida não recebe ACAO', async () => {
    const { res } = await run(mockReq({
        body: { event_name: 'PageView' },
        headers: { origin: 'https://evil.example.com' },
    }));
    assert.equal('Access-Control-Allow-Origin' in res.headers, false);
    assert.equal('Vary' in res.headers, false);
});

test('OPTIONS responde 2xx e não chama a Meta', async () => {
    const { res, calls } = await run(mockReq({
        method: 'OPTIONS',
        headers: { origin: 'https://w3ecommerce.com.br' },
    }));
    assert.ok(res.statusCode === 200 || res.statusCode === 204);
    assert.equal(res.ended, true);
    assert.equal(calls.length, 0);
});

test('evento fora da allowlist é rejeitado sem chamar a Meta', async () => {
    const { res, calls } = await run(mockReq({ body: { event_name: 'Purchase' } }));
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { error: 'event not allowed' });
    assert.equal(calls.length, 0);
});

