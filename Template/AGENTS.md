# AGENTS.md

Guidance for coding agents working in this template. See `README.md` for the human-facing setup guide.

## What this is

A GitHub App that runs entirely on `localhost`: OAuth login, server-to-server API calls, and a signed webhook endpoint. It has no npm dependencies and no build step.

## Commands

| Task | Command |
| :--- | :--- |
| Run the tests | `npm test` |
| Start the server | `npm start` |
| Start with restart-on-change | `npm run dev` |
| Send a signed mock webhook (server must be running) | `npm run webhook:mock -- <event> [payload.json]` |
| Forward live webhooks from Smee | `npm run webhook:smee` |

Run `npm test` after every change. The tests start the server on a random port and make no calls to GitHub, so they work offline and without a `.env`.

## Layout

- `src/server.js`: HTTP routes. `createApp(config)` returns an `http.Server`; the file only listens when run directly.
- `src/github.js`: every outbound GitHub call, plus JWT signing and webhook signature helpers.
- `src/webhooks.js`: one handler per webhook event name.
- `scripts/`: the mock webhook sender and the Smee forwarder.
- `fixtures/`: sample webhook payloads, named `<event>.json` or `<event>.<action>.json`.
- `test/app.test.js`: the `node:test` suite.

## Conventions

- Keep it dependency-free. Use Node built-ins (`node:http`, `node:crypto`, global `fetch`) rather than adding packages such as Express or Octokit, unless the user asks for them.
- ES modules only, Node 20.12 or newer.
- Read configuration through `loadConfig()` in `src/server.js`. When adding a setting, also add it to `.env.example` and the README.
- Put new GitHub API calls in `src/github.js` and call them through `githubApi()`.
- Escape anything interpolated into HTML with `escapeHtml()`.

## Common changes

**Add a webhook event**

1. Add a handler to `handlers` in `src/webhooks.js`, keyed by the `X-GitHub-Event` name. Return a short summary string.
2. Add a payload to `fixtures/`.
3. Add a test in `test/app.test.js` using the `deliver()` helper.

**Add a route**

Add a `'METHOD /path'` entry to `routes` in `createApp()`. Thrown errors are caught and rendered as a 500 page.

## Constraints

- GitHub cannot reach `localhost`. Callback, Setup and Homepage URLs work locally because the browser follows the redirect; the Webhook URL does not. Test webhook logic with mock payloads, and do not assume live deliveries arrive unless a tunnel is running.
- The webhook signature must be computed over the raw request body. Do not parse or re-serialise the body before verifying it.
- Keep the `timingSafeEqual` comparison in `verifyWebhookSignature` and the `state` check in `/callback`.
- Never trust `installation_id` from the `/setup` query string without confirming it through the API.
- The code-for-token exchange goes to `https://github.com/login/oauth/access_token`, not `api.github.com`.

## Secrets

- Never commit, print or log `.env`, `*.pem`, access tokens, or the webhook secret. Both file patterns are git-ignored; keep them that way.
- Do not read `.env` or the private key unless the task requires it.
- Tests must use generated keys and dummy secrets, never real credentials.
