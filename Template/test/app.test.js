import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { createApp } from '../src/server.js';
import { createAppJwt, signWebhookPayload } from '../src/github.js';

const secret = 'test-secret';
let server;
let base;

before(async () => {
  server = createApp({ webhookSecret: secret, clientId: 'Iv1.test' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const deliver = (event, rawBody, signature = signWebhookPayload({ secret, rawBody })) =>
  fetch(`${base}/webhook`, {
    method: 'POST',
    headers: { 'x-github-event': event, 'x-hub-signature-256': signature },
    body: rawBody,
  });

test('accepts a signed ping', async () => {
  const res = await deliver('ping', readFileSync('fixtures/ping.json'));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /^pong: Keep it logically awesome\./);
});

test('routes pull_request to its handler', async () => {
  const res = await deliver('pull_request', readFileSync('fixtures/pull_request.opened.json'));
  assert.equal(res.status, 200);
  assert.equal((await res.text()).trim(), 'PR #42 opened in octocat/hello-world: Add local development guide');
});

test('ignores events without a handler', async () => {
  const res = await deliver('star', Buffer.from('{}'));
  assert.equal(res.status, 200);
  assert.match(await res.text(), /ignored/);
});

test('rejects a bad signature', async () => {
  const res = await deliver('ping', Buffer.from('{}'), 'sha256=deadbeef');
  assert.equal(res.status, 401);
});

test('rejects a missing signature', async () => {
  const res = await fetch(`${base}/webhook`, { method: 'POST', body: '{}' });
  assert.equal(res.status, 401);
});

test('/login redirects to GitHub with a localhost callback', async () => {
  const res = await fetch(`${base}/login`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get('location'));
  assert.equal(location.origin + location.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(location.searchParams.get('redirect_uri'), `${base}/callback`);
  assert.ok(location.searchParams.get('state'));
});

test('/callback rejects an unknown state', async () => {
  const res = await fetch(`${base}/callback?code=abc&state=forged`);
  assert.equal(res.status, 400);
});

test('app JWT is RS256-signed and expires within 10 minutes', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = createAppJwt({ clientId: 'Iv1.test', privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }) });
  const [header, payload, signature] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  assert.equal(claims.iss, 'Iv1.test');
  assert.ok(claims.exp - claims.iat <= 600);
  assert.ok(createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, signature, 'base64url'));
});
