// Outbound calls to GitHub. Everything here is initiated from your machine,
// so none of it needs a public URL.
import { createSign, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API = 'https://api.github.com';

const b64url = (input) => Buffer.from(input).toString('base64url');

/** Short-lived JWT that authenticates as the App itself. */
export function createAppJwt({ clientId, privateKey, now = Date.now() }) {
  const iat = Math.floor(now / 1000) - 60; // tolerate clock drift
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat, exp: iat + 600, iss: clientId }));
  const signature = createSign('RSA-SHA256')
    .update(`${header}.${payload}`)
    .sign(privateKey, 'base64url');
  return `${header}.${payload}.${signature}`;
}

export function loadPrivateKey(path) {
  return readFileSync(path, 'utf8');
}

export async function githubApi(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'local-github-app-template',
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`GitHub ${method} ${path} -> ${res.status}: ${data.message ?? 'unknown error'}`);
  }
  return data;
}

/** OAuth step 2: swap the ?code= from the callback for a user access token. */
export async function exchangeCodeForUserToken({ clientId, clientSecret, code, redirectUri }) {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(`OAuth exchange failed: ${data.error_description ?? data.error}`);
  return data; // { access_token, token_type, scope, ... }
}

/** Server-to-server: token scoped to one installation of the App. */
export async function createInstallationToken({ jwt, installationId }) {
  return githubApi(`/app/installations/${installationId}/access_tokens`, {
    token: jwt,
    method: 'POST',
  });
}

/** Validates X-Hub-Signature-256 against the raw request body. */
export function verifyWebhookSignature({ secret, rawBody, signature }) {
  if (!secret || !signature) return false;
  const expected = Buffer.from(signWebhookPayload({ secret, rawBody }));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function signWebhookPayload({ secret, rawBody }) {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}
