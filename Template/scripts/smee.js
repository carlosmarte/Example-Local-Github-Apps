// Forwards live webhooks from a smee.io channel to the local server.
// Usage: set SMEE_URL in .env, then `npm run webhook:smee`.
import { spawn } from 'node:child_process';

const url = process.env.SMEE_URL;
if (!url) {
  console.error('SMEE_URL is not set. Create a channel at https://smee.io/new and add it to .env.');
  process.exit(1);
}
const target = `http://localhost:${process.env.PORT ?? 3000}/webhook`;
spawn('npx', ['--yes', 'smee-client', '--url', url, '--target', target], { stdio: 'inherit' })
  .on('exit', (code) => process.exit(code ?? 0));
