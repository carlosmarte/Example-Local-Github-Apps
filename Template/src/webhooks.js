// Webhook business logic. Add a key per event name (the X-GitHub-Event header).
// Handlers receive the parsed payload and return a short string for the log
// and the HTTP response, which makes them easy to assert on in tests.
export const handlers = {
  ping: (payload) => `pong: ${payload.zen ?? 'no zen'}`,

  push: (payload) =>
    `push to ${payload.repository?.full_name} ${payload.ref} (${payload.commits?.length ?? 0} commits)`,

  pull_request: (payload) =>
    `PR #${payload.number} ${payload.action} in ${payload.repository?.full_name}: ${payload.pull_request?.title}`,

  installation: (payload) =>
    `installation ${payload.installation?.id} ${payload.action} by ${payload.sender?.login}`,
};

export async function handleWebhook(event, payload) {
  const handler = handlers[event];
  if (!handler) return `ignored: no handler for "${event}"`;
  return handler(payload);
}
