# Local GitHub App Template

A zero-dependency GitHub App that runs entirely on `localhost`. It covers OAuth login, server-to-server API calls, and a signed webhook endpoint you can exercise offline.

Requires Node.js 20.12 or newer. There is nothing to `npm install`.

## What works locally, and what doesn't

| Capability | Tunnel needed? | Why |
| :--- | :--- | :--- |
| OAuth login and redirects | No | GitHub redirects your *browser* to `http://localhost:<port>/callback`. Your server then makes an outbound request to exchange the code for a token. |
| GitHub API calls | No | User-to-server and server-to-server requests (JWT from the private key, then an installation token) are all outbound from your machine. |
| Testing webhook handlers | No | POST mock JSON payloads straight to `http://localhost:<port>/webhook`. |
| Live webhooks from GitHub.com | **Yes** | Webhooks are inbound POSTs from GitHub's servers, which cannot route to `localhost`. You need a bridge such as Smee or ngrok. |

## GitHub App URL settings

| Setting | Works with `localhost`? | Value for this template |
| :--- | :--- | :--- |
| Homepage URL | Yes | `http://localhost:3000` |
| Callback URL | Yes | `http://localhost:3000/callback` |
| Setup URL | Yes | `http://localhost:3000/setup` |
| Webhook URL | No | Your Smee channel or tunnel URL, or leave webhooks inactive |

You can register up to 10 callback URLs, so local and production URLs can live on the same app.

## Quick start

1. Create an app at <https://github.com/settings/apps/new> using the URLs above. Untick **Webhook → Active** unless you plan to use a tunnel.
2. On the app's settings page, generate a **client secret** and a **private key**. Save the `.pem` in this folder as `private-key.pem`.
3. Configure and run:

   ```sh
   cp .env.example .env   # then fill in the values
   npm start              # or: npm run dev (restarts on change)
   ```

4. Open <http://localhost:3000>.

`.env` and `*.pem` are git-ignored.

## Routes

| Route | App setting | What it does |
| :--- | :--- | :--- |
| `GET /` | Homepage URL | Links to the flows below |
| `GET /login` | | Redirects to GitHub's authorize page with a CSRF `state` |
| `GET /callback` | Callback URL | Exchanges `code` for a user token and calls `GET /user` |
| `GET /setup` | Setup URL | Mints an installation token and lists the repositories it can access |
| `GET /installations` | | Lists installations using the app JWT |
| `POST /webhook` | Webhook URL | Verifies `X-Hub-Signature-256` and dispatches by `X-GitHub-Event` |

## Webhooks

Handlers live in `src/webhooks.js`, one per event name. Each returns a short string that is logged and sent back as the response body.

### Offline, with mock payloads

With the server running:

```sh
npm run webhook:mock -- ping
npm run webhook:mock -- push
npm run webhook:mock -- pull_request fixtures/pull_request.opened.json
```

The script signs the payload with `GITHUB_WEBHOOK_SECRET`, so it goes through the same signature check as a real delivery. Add your own payloads to `fixtures/`; the "Recent Deliveries" tab of your app's advanced settings is a good source of real ones.

The same thing with `curl`:

```sh
BODY=fixtures/ping.json
SIG=$(openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" < "$BODY" | awk '{print $NF}')
curl -X POST http://localhost:3000/webhook \
  -H "X-GitHub-Event: ping" \
  -H "X-Hub-Signature-256: sha256=$SIG" \
  --data-binary @"$BODY"
```

### Live, through a bridge

- **Smee.io**: create a channel at <https://smee.io/new>, set it as the app's Webhook URL and as `SMEE_URL` in `.env`, then run `npm run webhook:smee` alongside the server. This downloads `smee-client` through `npx` on first use.
- **ngrok / Cloudflare Tunnel**: run `ngrok http 3000` and set the app's Webhook URL to `https://<your-subdomain>/webhook`.

Smee channels are public to anyone who knows the URL, so use them for development only and keep the webhook secret set.

## Tests

```sh
npm test
```

The tests start the server on a random port and cover signature verification, event routing, the OAuth redirect and state check, and JWT signing. They make no network calls to GitHub.

## Layout

```
src/server.js           HTTP routes
src/github.js           JWT, token exchange, API client, webhook signatures
src/webhooks.js         Event handlers
scripts/send-webhook.js Signed mock deliveries
scripts/smee.js         Smee forwarder
fixtures/               Sample payloads
test/app.test.js        node:test suite
```

## Before production

This template keeps things minimal. A real deployment needs sessions for user tokens instead of discarding them, persistent OAuth `state` storage if you run more than one process, HTTPS, and refresh handling if your app uses expiring user tokens.
