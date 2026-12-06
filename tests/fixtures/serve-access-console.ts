/**
 * Starts the synthetic Access API (access-console.ts) for a dry run of the opt-in live
 * test, without a real console:
 *
 *   node tests/fixtures/serve-access-console.ts <info.json> <token file>
 *
 * It answers every generated Access operation for that token, with sample data, and puts
 * an `activities_resource` target into every system-log hit, so that the log resource read
 * runs. The notification WebSocket accepts the token and sends one message per documented
 * notification. Any other token is refused (`CODE_UNAUTHORIZED`, or 401 on the upgrade).
 * Writes `{ "port": …, "pin": "sha256/…" }` to <info.json>. On SIGTERM it writes the
 * method and path of every request it received to `<info.json>.requests` and exits.
 */
import { X509Certificate } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spkiSha256 } from '@unifi-local-mcp/unifi-api';
import type * as z from 'zod';
import { ACCESS_OPERATIONS, accessResponder, envelope } from './access-console.ts';
import { MockConsole, sendJson } from './mock-console.ts';
import { testPki } from './test-pki.ts';
import { ServerWebSocket } from './ws-server.ts';
import { sample } from './zod-samples.ts';

const [out, tokenFile] = process.argv.slice(2);
if (out === undefined || tokenFile === undefined) {
  throw new Error('usage: serve-access-console.ts <info.json> <token file>');
}
const token = readFileSync(tokenFile, 'utf8').trim();
const authorised = (headers: Record<string, unknown>) =>
  headers['authorization'] === `Bearer ${token}`;
const LOGS = 'POST /api/v1/developer/system/logs';
const NOTIFICATIONS = 'GET /api/v1/developer/devices/notifications';

/** One message per documented notification (the union's last option is the fallback). */
function notifications(): unknown[] {
  const output = ACCESS_OPERATIONS[NOTIFICATIONS]?.output as unknown as {
    _zod: { def: { options: z.ZodType[] } };
  };
  return output._zod.def.options.slice(0, -1).map((variant) => sample(variant));
}

const pki = testPki();
const mock = await MockConsole.start({ key: pki.serverKey, cert: pki.serverCert });
const respond = accessResponder(token);
mock.respond = (request, response) => {
  const logs = ACCESS_OPERATIONS[LOGS];
  if (
    logs !== undefined &&
    `${request.method} ${request.url.split('?')[0] ?? ''}` === LOGS &&
    authorised(request.headers)
  ) {
    const payload = sample(logs.output) as {
      data: { hits: { _source: { target: { type: string }[] } }[] };
    };
    for (const hit of payload.data.hits) {
      for (const target of hit._source.target) target.type = 'activities_resource';
    }
    sendJson(response, 200, envelope(payload));
    return;
  }
  respond(request, response);
};
mock.upgrade = (request, socket) => {
  if (`GET ${request.url}` !== NOTIFICATIONS || !authorised(request.headers)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const ws = new ServerWebSocket(request, socket);
  for (const message of notifications()) ws.sendJson(message);
};
const pin = `sha256/${spkiSha256(new X509Certificate(pki.serverCert))}`;
writeFileSync(out, JSON.stringify({ port: mock.port, pin }));
process.on('SIGTERM', () => {
  const requests = mock.requests.map((r) => `${r.method} ${r.url.split('?')[0] ?? ''}`);
  writeFileSync(`${out}.requests`, JSON.stringify(requests));
  void mock.stop().then(() => process.exit(0));
});
