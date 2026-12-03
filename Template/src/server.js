import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  createAppJwt,
  createInstallationToken,
  exchangeCodeForUserToken,
  githubApi,
  loadPrivateKey,
  verifyWebhookSignature,
} from './github.js';
import { handleWebhook } from './webhooks.js';

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT ?? 3000),
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    appSlug: env.GITHUB_APP_SLUG,
    privateKeyPath: env.GITHUB_APP_PRIVATE_KEY_PATH,
    webhookSecret: env.GITHUB_WEBHOOK_SECRET,
  };
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="font:16px/1.5 system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem">
<h1>${escapeHtml(title)}</h1>${body}<p><a href="/">Home</a></p></body>`;

const STATE_TTL_MS = 10 * 60 * 1000;

export function createApp(config = loadConfig()) {
  const pendingStates = new Map(); // state -> expiry; CSRF protection for OAuth

  const appJwt = () =>
    createAppJwt({ clientId: config.clientId, privateKey: loadPrivateKey(config.privateKeyPath) });

  const send = (res, status, body, type = 'text/html; charset=utf-8') => {
    res.writeHead(status, { 'content-type': type });
    res.end(body);
  };

  const routes = {
    // Homepage URL
    'GET /': (req, res) => {
      const install = config.appSlug
        ? `<li><a href="https://github.com/apps/${encodeURIComponent(config.appSlug)}/installations/new">Install the app</a> (returns to /setup)</li>`
        : '';
      send(res, 200, page('Local GitHub App', `<ul>
        <li><a href="/login">Log in with GitHub</a> (OAuth, returns to /callback)</li>
        ${install}
        <li><a href="/installations">List installations</a> (server-to-server, uses the private key)</li>
      </ul>`));
    },

    'GET /login': (req, res, url) => {
      if (!config.clientId) return send(res, 500, page('Missing config', '<p>Set GITHUB_CLIENT_ID in .env.</p>'));
      const state = randomBytes(16).toString('hex');
      pendingStates.set(state, Date.now() + STATE_TTL_MS);
      const authorize = new URL('https://github.com/login/oauth/authorize');
      authorize.searchParams.set('client_id', config.clientId);
      authorize.searchParams.set('redirect_uri', `${url.origin}/callback`);
      authorize.searchParams.set('state', state);
      res.writeHead(302, { location: authorize.href });
      res.end();
    },

    // Callback URL: GitHub redirects the *browser* here, so localhost works.
    'GET /callback': async (req, res, url) => {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const expiry = pendingStates.get(state);
      pendingStates.delete(state);
      if (!code || !expiry || expiry < Date.now()) {
        return send(res, 400, page('Login failed', '<p>Missing code or unknown/expired state. <a href="/login">Try again</a>.</p>'));
      }
      const { access_token: token } = await exchangeCodeForUserToken({
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        code,
        redirectUri: `${url.origin}/callback`,
      });
      // User-to-server request. A real app would store the token in a session.
      const user = await githubApi('/user', { token });
      send(res, 200, page(`Hello, ${user.login}`, `<p>Signed in as <strong>${escapeHtml(user.name ?? user.login)}</strong> (id ${escapeHtml(user.id)}).</p>`));
    },

    // Setup URL: the browser lands here after installing the app.
    'GET /setup': async (req, res, url) => {
      const installationId = url.searchParams.get('installation_id');
      const action = url.searchParams.get('setup_action') ?? 'unknown';
      if (!/^\d+$/.test(installationId ?? '')) {
        return send(res, 400, page('Setup', '<p>No installation_id in the query string.</p>'));
      }
      // Never trust installation_id from the URL alone: confirm it via the API.
      const { token } = await createInstallationToken({ jwt: appJwt(), installationId });
      const { total_count: count, repositories } = await githubApi('/installation/repositories', { token });
      const list = repositories.map((r) => `<li>${escapeHtml(r.full_name)}</li>`).join('');
      send(res, 200, page('App installed', `<p>Installation ${escapeHtml(installationId)} (${escapeHtml(action)}) can access ${escapeHtml(count)} repositories:</p><ul>${list}</ul>`));
    },

    'GET /installations': async (req, res) => {
      const installations = await githubApi('/app/installations', { token: appJwt() });
      const list = installations
        .map((i) => `<li>${escapeHtml(i.account?.login)} &mdash; installation ${escapeHtml(i.id)}</li>`)
        .join('');
      send(res, 200, page('Installations', list ? `<ul>${list}</ul>` : '<p>Not installed anywhere yet.</p>'));
    },

    // Webhook URL: GitHub's servers cannot reach localhost. Feed this endpoint
    // with mock payloads (npm run webhook:mock) or a Smee/ngrok tunnel.
    'POST /webhook': async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);
      const signature = req.headers['x-hub-signature-256'];
      if (!verifyWebhookSignature({ secret: config.webhookSecret, rawBody, signature })) {
        return send(res, 401, 'invalid signature\n', 'text/plain');
      }
      let payload;
      try {
        payload = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return send(res, 400, 'invalid JSON\n', 'text/plain');
      }
      const event = req.headers['x-github-event'] ?? 'unknown';
      const result = await handleWebhook(event, payload);
      console.log(`[webhook] ${req.headers['x-github-delivery'] ?? '-'} ${result}`);
      send(res, 200, `${result}\n`, 'text/plain');
    },
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return send(res, 404, 'not found\n', 'text/plain');
    try {
      await route(req, res, url);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(res, 500, page('Error', `<pre>${escapeHtml(error.message)}</pre>`));
      else res.end();
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  createApp(config).listen(config.port, '127.0.0.1', () => {
    console.log(`GitHub App listening on http://localhost:${config.port}`);
  });
}
