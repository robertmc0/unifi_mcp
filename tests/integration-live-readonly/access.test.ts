/**
 * OPT-IN live read-only test of the Access adapter against a real console (spec §4.1, §16
 * Phase 4; ADR 0021 evidence C, ADR 0023). Never part of `npm run check` or CI:
 *
 *   UNIFI_LIVE_HOST=<console address> \
 *   UNIFI_LIVE_ACCESS_TOKEN_FILE=<file with an Access API token, view:* scopes only> \
 *   UNIFI_LIVE_ACCESS_TLS_PIN=sha256/…      (the certificate on the Access port, not 443) \
 *   UNIFI_LIVE_ACCESS_VERSION=<x.y.z>       (as UniFi Access shows it) \
 *   [UNIFI_LIVE_ACCESS_PORT=12445] \
 *   [UNIFI_LIVE_ACCESS_REPORT=docs/api-coverage/live/access-2026-03-23.json] \
 *   [UNIFI_LIVE_ACCESS_LISTEN_SECONDS=60]   (how long to read notifications; 0: not at all) \
 *   npm run test:live -- tests/integration-live-readonly/access.test.ts
 *
 * Safety:
 * - Only the Access reads are registered; no write descriptor exists in this process.
 * - The read-only guard refuses anything that is not a GET of a read. The one read that
 *   the PDF documents as a POST, the system-log query (§9.2), is named to it explicitly.
 * - The hard lock is on, and the client has read grants only.
 * - Access reports no version, so the test declares the given one, as an administrator
 *   would (ADR 0021 §5). The reads keep their vendor-stated minimum, but not the service's
 *   upper bound (4.2.16, ADR 0021 §5 U1): this run is the evidence that decides whether the
 *   bound can move, so it has to reach a newer Access. The report says whether the version
 *   is inside the bound. The service itself is unchanged.
 * - The system-log query asks for one page of at most 10 entries per topic, over 30 days.
 * - The notification WebSocket is read for a bounded time; each message is checked against
 *   its contract schema and classified as the service would, then dropped.
 * - Last, one read with a random token nobody issued, as a control (one failed sign-in).
 * - Nothing the console returns is printed or written: the report holds operation ids,
 *   outcomes, the declared version, the port and status codes, never names, ids or data.
 */
import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Dispatcher,
  ExecutionStore,
  mismatchSummary,
  OperationRegistry,
  satisfies,
  type EventStreamDescriptor,
  type OperationDescriptor,
} from '@unifi-local-mcp/core';
import { ClientPolicySchema, PolicyStore } from '@unifi-local-mcp/policy';
import { databasePathFor, MasterKey, openStorage } from '@unifi-local-mcp/storage';
import { AuditLog, createLogger } from '@unifi-local-mcp/telemetry';
import {
  ACCESS_CONTRACT_REVISION,
  ACCESS_EVENT_STREAMS,
  ACCESS_MAX_VERSION,
  ACCESS_READS,
  MAX_LOG_WINDOW_SECONDS,
  NOTIFICATION_EVENTS,
} from '@unifi-local-mcp/unifi-access';
import {
  ConsoleRegistry,
  EgressGuard,
  loadContractInventory,
  PLAUSIBLE_VERSION,
  UnifiEventConnector,
  UnifiExecutor,
} from '@unifi-local-mcp/unifi-api';
import { afterAll, describe, expect, it } from 'vitest';
import { httpDetail, identifier, type Outcome, ReadOnlyGuard, writeReport } from './shared.ts';

const env = process.env;
const HOST = env['UNIFI_LIVE_HOST']?.trim() ?? '';
const TOKEN_FILE = env['UNIFI_LIVE_ACCESS_TOKEN_FILE']?.trim() ?? '';
const PIN = env['UNIFI_LIVE_ACCESS_TLS_PIN']?.trim() ?? '';
const VERSION = env['UNIFI_LIVE_ACCESS_VERSION']?.trim() ?? '';
const PORT = env['UNIFI_LIVE_ACCESS_PORT']?.trim() ?? '';
const REPORT = env['UNIFI_LIVE_ACCESS_REPORT']?.trim() ?? '';
const LISTEN_SECONDS = Number(env['UNIFI_LIVE_ACCESS_LISTEN_SECONDS']?.trim() || '60');
if (!Number.isInteger(LISTEN_SECONDS) || LISTEN_SECONDS < 0 || LISTEN_SECONDS > 600) {
  throw new Error('UNIFI_LIVE_ACCESS_LISTEN_SECONDS must be a whole number from 0 to 600.');
}
if (PORT !== '' && !/^[1-9]\d{0,4}$/.test(PORT)) {
  throw new Error('UNIFI_LIVE_ACCESS_PORT must be a port number.');
}
if (VERSION !== '' && !(PLAUSIBLE_VERSION.test(VERSION) && /^\d+(\.\d+)*$/.test(VERSION))) {
  throw new Error('UNIFI_LIVE_ACCESS_VERSION must be the version Access shows, such as 4.3.24.');
}
const ENABLED = HOST !== '' && TOKEN_FILE !== '' && PIN !== '' && VERSION !== '';

const CLI = { type: 'cli', id: 'live-test' } as const;
const PRINCIPAL = { clientId: 'live-viewer' };
const LOG_QUERY = 'access.logs.list';
const LOG_TOPICS = [
  'critical',
  'door_openings',
  'updates',
  'device_events',
  'admin_activity',
  'visitor',
] as const;
const LOG_WINDOW_SECONDS = Math.min(30 * 24 * 60 * 60, MAX_LOG_WINDOW_SECONDS);
const LOG_PAGE_SIZE = '10';

/** The service's upper bound is left out here; the vendor-stated minimum stays. */
function withoutUpperBound<T extends { operationId: string; apiVersionRange: string }>(d: T): T {
  const suffix = ` <=${ACCESS_MAX_VERSION}`;
  if (!d.apiVersionRange.endsWith(suffix)) {
    throw new Error(`${d.operationId} has an unexpected range: ${d.apiVersionRange}`);
  }
  return { ...d, apiVersionRange: d.apiVersionRange.slice(0, -suffix.length) };
}
const ACCESS_LIVE_READS = ACCESS_READS.map(withoutUpperBound);
const ACCESS_LIVE_STREAMS = ACCESS_EVENT_STREAMS.map(withoutUpperBound);

/**
 * The items a result holds, or undefined for a single object: list items, devices across
 * their hubs (§8.1 returns a list per hub), log hits, and identity resources by type.
 */
function itemsOf(operationId: string, data: unknown): unknown[] | undefined {
  const list = (value: unknown): value is unknown[] => Array.isArray(value);
  if (operationId === 'access.devices.list' && list(data)) return data.flat();
  if (operationId === LOG_QUERY) {
    const hits = (data as { hits?: unknown } | null)?.hits;
    return list(hits) ? hits : [];
  }
  if (
    operationId.startsWith('access.identity.list_') &&
    data !== null &&
    typeof data === 'object'
  ) {
    return (Object.values(data) as unknown[]).flat();
  }
  return list(data) ? data : undefined;
}

/** A string field of the first item, kept in memory only to address the next read. */
function first(result: Result | undefined, key = 'id'): string | undefined {
  if (result?.data === undefined) return undefined;
  const item = itemsOf(result.operationId, result.data)?.[0] as Record<string, unknown> | undefined;
  const value = item?.[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** A log resource id: a hit's target of type `activities_resource` (PDF §9.4). */
function logResource(result: Result | undefined): string | undefined {
  for (const hit of itemsOf(LOG_QUERY, result?.data) ?? []) {
    const targets = (hit as { _source?: { target?: unknown } } | null)?._source?.target;
    for (const target of Array.isArray(targets) ? targets : []) {
      const { type, id } = (target ?? {}) as { type?: unknown; id?: unknown };
      if (type === 'activities_resource' && typeof id === 'string' && id !== '') return id;
    }
  }
  return undefined;
}

interface Result extends Outcome {
  data?: unknown;
}

describe.skipIf(!ENABLED)('live read-only: UniFi Access', () => {
  const outcomes: Outcome[] = [];
  const report: Record<string, unknown> = {
    module: 'access',
    revision: ACCESS_CONTRACT_REVISION,
    date: new Date().toISOString().slice(0, 10),
    applicationVersion: VERSION,
    versionSource: 'declared',
    bound: `<=${ACCESS_MAX_VERSION}`,
    withinBound: satisfies(VERSION, `<=${ACCESS_MAX_VERSION}`),
  };
  let dir = '';
  let close: (() => void) | undefined;

  afterAll(async () => {
    close?.();
    if (REPORT !== '') await writeReport(REPORT, { ...report, results: outcomes });
    if (dir !== '') await rm(dir, { recursive: true, force: true });
  });

  it(
    'reads Access with GET requests and the documented log query only, and every read matches the contract',
    async () => {
      dir = await mkdtemp(join(tmpdir(), 'unifi-live-access-'));
      const storage = await openStorage({
        databasePath: databasePathFor(join(dir, 'data')),
        masterKey: MasterKey.fromBytes(randomBytes(32)),
      });
      close = () => {
        storage.close();
        close = undefined;
      };
      const logger = createLogger({ level: 'error', sink: { write: () => undefined } });
      const audit = new AuditLog(storage.db, { logger });
      const policyStore = new PolicyStore(storage.db, audit);
      policyStore.current();
      const consoles = new ConsoleRegistry({
        db: storage.db,
        audit,
        secrets: storage.secrets,
        logger,
      });
      const view = consoles.add(
        { alias: 'live', host: HOST, tls: { mode: 'pinned', pins: [PIN] } },
        CLI,
      );
      if (PORT !== '') consoles.setModulePort(view.id, 'access', Number(PORT), CLI);
      const token = (await readFile(TOKEN_FILE, 'utf8')).trim();
      consoles.setCredential(view.id, 'access', token, CLI);
      consoles.setPolicy(view.id, { modules: { access: { state: 'read_only' } } }, CLI);
      consoles.declareVersion(view.id, 'access', VERSION, CLI);
      const port = consoles.connection(view.id, 'access')?.port;
      report['port'] = port === 12445 || port === 12455 ? port : 'custom';

      const address = isIP(HOST) === 0 ? (await lookup(HOST)).address : HOST;
      const egress = new EgressGuard({ allow: [`${address}/${isIP(address) === 6 ? 128 : 32}`] });
      const guard = new ReadOnlyGuard(new UnifiExecutor({ consoles, egress, logger }), {
        postReads: [LOG_QUERY],
      });
      const inventory = await loadContractInventory(join(import.meta.dirname, '../../api-specs'));
      const registry = new OperationRegistry(inventory);
      for (const descriptor of ACCESS_LIVE_READS) registry.register(descriptor);
      registry.seal();
      const descriptorOf = (operationId: string): OperationDescriptor => {
        const descriptor = registry.get(operationId);
        if (descriptor === undefined) throw new Error(`${operationId} is not registered.`);
        return descriptor;
      };

      const client = ClientPolicySchema.parse({
        clientId: PRINCIPAL.clientId,
        consoles: { [view.id]: { sites: '*' } },
        allow: ['access.*.read'],
        sensitive: [
          'personal_identifier',
          'biometric_or_access_identity',
          'access_log',
          'recording',
        ],
      });
      const dispatcher = new Dispatcher({
        registry,
        executor: guard,
        security: {
          clientPolicy: (id) => (id === client.clientId ? client : undefined),
          consolePolicy: (id) => consoles.policy(id),
          capability: (id, descriptor) => consoles.capability(id, descriptor),
          moduleVersion: (id, moduleId) => consoles.moduleVersion(id, moduleId),
          declaresVersion: (moduleId) => moduleId === 'access',
        },
        policyStore,
        deployment: { forceReadOnly: true },
        audit,
        executions: new ExecutionStore(storage.db),
        logger,
      });

      /** Asks again for a response that missed its schema, and says where it missed. */
      const diagnose = async (
        descriptor: OperationDescriptor,
        args: Record<string, unknown>,
      ): Promise<string[]> => {
        const input = descriptor.inputSchema.safeParse(args);
        if (!input.success) return ['(the test sent arguments outside the contract)'];
        const outcome = await guard.execute({
          descriptor,
          arguments: input.data,
          target: { consoleId: view.id },
          signal: AbortSignal.timeout(descriptor.timeoutMs),
          correlationId: 'live-diagnose',
          attempt: 1,
        });
        if (!outcome.ok) return [`(the second request failed: ${outcome.error.code})`];
        const output = descriptor.outputSchema.safeParse(outcome.data);
        return output.success
          ? ['(the second response matched)']
          : mismatchSummary(output.error.issues);
      };

      /** One read through the dispatcher; the outcome names its cause, never its data. */
      const call = async (operationId: string, args: Record<string, unknown> = {}) => {
        const descriptor = descriptorOf(operationId);
        if (!satisfies(VERSION, descriptor.apiVersionRange)) {
          return { operationId, outcome: `skipped: needs ${descriptor.apiVersionRange}` } as Result;
        }
        let envelope;
        for (let attempt = 0; ; attempt++) {
          envelope = await dispatcher.execute(PRINCIPAL, {
            operationId,
            consoleId: view.id,
            arguments: args,
          });
          if (envelope.error?.code !== 'rate_limited' || attempt >= 10) break;
          const wait = (envelope.error as { retryAfterMs?: number }).retryAfterMs ?? 1000;
          await new Promise((resolve) => setTimeout(resolve, Math.min(wait + 50, 5000)));
        }
        if (envelope.status !== 'ok') {
          const code = envelope.error?.code ?? envelope.status;
          const detail = httpDetail(envelope.error?.message ?? '').trim();
          const mismatches =
            code === 'upstream_contract_mismatch' ? await diagnose(descriptor, args) : [];
          return {
            operationId,
            outcome: code,
            ...(detail === '' ? {} : { detail }),
            ...(mismatches.length === 0 ? {} : { mismatches }),
          } as Result;
        }
        const items = itemsOf(operationId, envelope.data);
        const outcome = items !== undefined && items.length === 0 ? 'ok (empty)' : 'ok';
        return { operationId, outcome, data: envelope.data } as Result;
      };
      const record = ({ operationId, outcome, detail, mismatches }: Result): void => {
        outcomes.push({
          operationId,
          outcome,
          ...(detail === undefined ? {} : { detail }),
          ...(mismatches === undefined ? {} : { mismatches }),
        });
      };
      const withDetail = (r: Result) =>
        r.detail === undefined ? r.outcome : `${r.outcome} ${r.detail}`;
      const run = async (operationId: string, args?: Record<string, unknown>) => {
        const result = await call(operationId, args);
        record(result);
        return result;
      };
      /**
       * A read that needs something an earlier read returned. Without it, the read is
       * skipped, and the outcome says why: a version, an empty or failed list, or `args`.
       */
      const runWith = async (operationId: string, args: Record<string, unknown> | string) => {
        if (typeof args === 'string') {
          const { apiVersionRange } = descriptorOf(operationId);
          const why = satisfies(VERSION, apiVersionRange) ? args : `needs ${apiVersionRange}`;
          outcomes.push({ operationId, outcome: `skipped: ${why}` });
          return undefined;
        }
        return run(operationId, args);
      };
      /** Arguments from the first item of an earlier result, or why there are none. */
      const from = (source: Result, key = 'id', name = key): Record<string, unknown> | string => {
        const value = first(source, key);
        if (value !== undefined) return { [name]: value };
        if (source.outcome.startsWith('ok')) return 'nothing to read';
        return `${source.operationId} ${source.outcome.startsWith('skipped') ? 'was skipped' : 'failed'}`;
      };

      // 1. Doors, door groups and the emergency state.
      await run('access.spaces.get_topology');
      await runWith(
        'access.spaces.get_door_group',
        from(await run('access.spaces.list_door_groups')),
      );
      const doors = await run('access.spaces.list_doors');
      await runWith('access.spaces.get_door', from(doors));
      await runWith('access.spaces.get_lock_rule', from(doors));
      await run('access.spaces.get_emergency_status');

      // 2. Devices, and the access methods of the first one.
      await runWith(
        'access.devices.get_access_methods',
        from(await run('access.devices.list'), 'id', 'device_id'),
      );

      // 3. Access policies, holiday groups and schedules.
      await runWith('access.policies.get', from(await run('access.policies.list')));
      await runWith(
        'access.policies.get_holiday_group',
        from(await run('access.policies.list_holiday_groups')),
      );
      await runWith(
        'access.policies.get_schedule',
        from(await run('access.policies.list_schedules')),
      );

      // 4. Users, user groups and UniFi Identity resources.
      const users = await run('access.users.list');
      await runWith('access.users.get', from(users));
      await runWith('access.users.list_access_policies', from(users));
      await runWith('access.identity.list_user_resources', from(users));
      await run('access.users.search');
      await run('access.identity.list_resources');
      const groups = await run('access.user_groups.list');
      for (const operationId of [
        'access.user_groups.get',
        'access.user_groups.list_users',
        'access.user_groups.list_all_users',
        'access.user_groups.list_access_policies',
        'access.identity.list_group_resources',
      ]) {
        await runWith(operationId, from(groups));
      }

      // 5. Visitors.
      await runWith('access.visitors.get', from(await run('access.visitors.list')));

      // 6. Credentials. An NFC enrollment session exists only after a write starts one.
      await runWith(
        'access.credentials.get_nfc_card',
        from(await run('access.credentials.list_nfc_cards'), 'token'),
      );
      await runWith(
        'access.credentials.get_nfc_enrollment',
        'needs an enrollment session that only a write starts',
      );
      const passes = await run('access.credentials.list_touch_passes');
      await runWith('access.credentials.get_touch_pass', from(passes));
      await runWith('access.credentials.search_touch_passes', from(passes, 'card_id', 'condition'));
      await run('access.credentials.list_assignable_touch_passes');

      // 7. System logs: every topic, one small page each; then one log resource.
      const until = Math.floor(Date.now() / 1000);
      const topics: Record<string, string> = {};
      const logs: Result[] = [];
      for (const topic of LOG_TOPICS) {
        const result = await call(LOG_QUERY, {
          page_size: LOG_PAGE_SIZE,
          body: { topic, since: until - LOG_WINDOW_SECONDS, until },
        });
        topics[topic] = withDetail(result);
        logs.push(result);
      }
      report['logTopics'] = topics;
      const logMismatches = [...new Set(logs.flatMap((r) => r.mismatches ?? []))];
      // One outcome for the query: the first failure, else data, else empty.
      const logOutcome = logs.find((r) => !r.outcome.startsWith('ok')) ??
        logs.find((r) => r.outcome === 'ok') ??
        logs[0] ?? { operationId: LOG_QUERY, outcome: 'skipped: no topic' };
      record({
        operationId: LOG_QUERY,
        outcome: logOutcome.outcome,
        ...(logOutcome.detail === undefined ? {} : { detail: logOutcome.detail }),
        ...(logMismatches.length === 0 ? {} : { mismatches: logMismatches.slice(0, 20) }),
      });
      const resource = logs.map(logResource).find((id) => id !== undefined);
      await runWith(
        'access.logs.get_resource',
        resource !== undefined
          ? { id: resource }
          : logs.every((r) => r.outcome.startsWith('ok'))
            ? 'no log entry with a resource in 30 days'
            : `${LOG_QUERY} failed`,
      );

      // 8. Webhook endpoints.
      await run('access.webhooks.list_endpoints');

      // 9. Notifications (§11.1), for a bounded time.
      const connector = new UnifiEventConnector({ consoles, egress, logger });
      const listen = async (stream: EventStreamDescriptor): Promise<void> => {
        const { operationId } = stream;
        if (LISTEN_SECONDS === 0) {
          outcomes.push({ operationId, outcome: 'skipped: not requested' });
          return;
        }
        if (!satisfies(VERSION, stream.apiVersionRange)) {
          outcomes.push({ operationId, outcome: `skipped: needs ${stream.apiVersionRange}` });
          return;
        }
        guard.sent.push(`GET ${stream.pathTemplate}`);
        const controller = new AbortController();
        let socket;
        try {
          socket = await connector.connect({ consoleId: view.id, stream }, controller.signal);
        } catch (error) {
          const { code, status } = error as { code?: unknown; status?: unknown };
          outcomes.push({
            operationId,
            outcome: identifier(code, 'connect_failed'),
            ...(typeof status === 'number' ? { detail: `(HTTP ${String(status)})` } : {}),
          });
          return;
        }
        const seen = { messages: 0, matched: 0, notJson: 0, notDelivered: 0 };
        const events: Record<string, number> = {};
        const mismatches = new Set<string>();
        socket.onMessage((text) => {
          seen.messages++;
          let value: unknown;
          try {
            value = JSON.parse(text) as unknown;
          } catch {
            seen.notJson++;
            return;
          }
          // Only the documented event names are recorded; anything else counts as `other`.
          const event = (value as { event?: unknown } | null)?.event;
          const kind =
            typeof event === 'string' && Object.hasOwn(NOTIFICATION_EVENTS, event)
              ? event
              : 'other';
          events[kind] = (events[kind] ?? 0) + 1;
          const parsed = stream.messageSchema.safeParse(value);
          if (!parsed.success) {
            for (const line of mismatchSummary(parsed.error.issues)) mismatches.add(line);
            return;
          }
          seen.matched++;
          if (stream.classify(parsed.data) === undefined) seen.notDelivered++;
        });
        const ended = await Promise.race([
          socket.closed,
          new Promise<undefined>((resolve) => {
            setTimeout(() => {
              resolve(undefined);
            }, LISTEN_SECONDS * 1000);
          }),
        ]);
        socket.close();
        controller.abort();
        report['notifications'] = {
          seconds: LISTEN_SECONDS,
          ...seen,
          events,
          ...(ended === undefined ? {} : { closedEarly: identifier(ended.code) }),
        };
        const outcome =
          mismatches.size > 0
            ? 'upstream_contract_mismatch'
            : seen.notJson > 0
              ? 'upstream_not_json'
              : ended !== undefined
                ? identifier(ended.code, 'closed')
                : seen.messages === 0
                  ? `skipped: no messages in ${String(LISTEN_SECONDS)} s`
                  : 'ok';
        outcomes.push({
          operationId,
          outcome,
          ...(mismatches.size === 0 ? {} : { mismatches: [...mismatches].slice(0, 20) }),
        });
      };
      if (LISTEN_SECONDS > 0) {
        console.info(
          `Reading Access notifications for ${String(LISTEN_SECONDS)} s. If you have a ` +
            'doorbell, ring it now, or unlock a door remotely in UniFi Access.',
        );
      }
      for (const stream of ACCESS_LIVE_STREAMS) await listen(stream);

      // 10. Control: the same read with a random token nobody issued (one failed sign-in).
      consoles.setCredential(view.id, 'access', randomBytes(24).toString('base64url'), CLI);
      report['randomToken'] = withDetail(await call('access.policies.list'));

      close();

      // 11. The report holds no free text (no URLs, no e-mail addresses), only GETs and the
      //     log query were sent, every read has an outcome, and every read either worked
      //     or was skipped. A random token must not be accepted.
      expect(JSON.stringify({ ...report, results: outcomes })).not.toMatch(/:\/\/|@/);
      const logPath = descriptorOf(LOG_QUERY).pathTemplate;
      expect(guard.sent.every((r) => r.startsWith('GET ') || r === `POST ${logPath}`)).toBe(true);
      expect(new Set(outcomes.map((o) => o.operationId))).toEqual(
        new Set([...ACCESS_READS, ...ACCESS_EVENT_STREAMS].map((d) => d.operationId)),
      );
      expect(report['randomToken'], 'Access answered a token nobody issued').not.toMatch(/^ok/);
      const failed = outcomes.filter(
        (o) => !o.outcome.startsWith('ok') && !o.outcome.startsWith('skipped'),
      );
      expect(failed, 'reads that failed against the live console').toEqual([]);
    },
    180_000 + LISTEN_SECONDS * 1000,
  );
});

describe.runIf(!ENABLED)('live read-only: UniFi Access (not configured)', () => {
  it.skip('set UNIFI_LIVE_HOST, UNIFI_LIVE_ACCESS_TOKEN_FILE, UNIFI_LIVE_ACCESS_TLS_PIN and UNIFI_LIVE_ACCESS_VERSION to run', () =>
    undefined);
});
