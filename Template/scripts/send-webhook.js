// Sends a signed mock webhook to the local server, exactly as GitHub would.
// Usage: npm run webhook:mock -- <event> [payload.json]
//   npm run webhook:mock -- ping
//   npm run webhook:mock -- pull_request fixtures/pull_request.opened.json
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { signWebhookPayload } from '../src/github.js';

const [event = 'ping', file = `fixtures/${event}.json`] = process.argv.slice(2);
const secret = process.env.GITHUB_WEBHOOK_SECRET;
if (!secret) {
  console.error('GITHUB_WEBHOOK_SECRET is not set (copy .env.example to .env).');
  process.exit(1);
}

const rawBody = readFileSync(file);
const target = `http://localhost:${process.env.PORT ?? 3000}/webhook`;
const res = await fetch(target, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-github-event': event,
    'x-github-delivery': randomUUID(),
    'x-hub-signature-256': signWebhookPayload({ secret, rawBody }),
  },
  body: rawBody,
});
console.log(`${res.status} ${(await res.text()).trim()}`);
process.exit(res.ok ? 0 : 1);
