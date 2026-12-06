# Plan and phase checklist

Spec §16 defines the phases and gates. A phase is complete only when it has code, tests,
operator documentation and updated API coverage (milestone rule). Deferred work is listed
explicitly, never dropped silently.

## Phase 0 — Research and contract baseline ✅ (completed 2026-11-10)

### Tasks

- [x] Confirm official local API availability per application → [ADR 0005](adr/0005-official-local-unifi-api-contracts.md)
- [x] Verify Network v11.0.97 documentation and source artefacts; distinguish local from
      cloud → `api-specs/network/11.0.97/`, cloud connector recorded as forbidden
- [x] Verify MCP TypeScript SDK v2 APIs → [ADR 0003](adr/0003-mcp-sdk-v2-and-protocol-eras.md), `tests/contract/mcp-sdk-v2-eras.test.ts`
- [x] Select the Node.js LTS line → [ADR 0002](adr/0002-runtime-and-toolchain.md) (26.13.0 "Lithium")
- [x] Record official Access integration guidance, local auth and ports → `api-specs/access/2026-03-23/`, ADR 0005 (12445 vs 12455 discrepancy)
- [x] API/version/source inventory and ADRs → `api-specs/README.md`, `docs/adr/0001`–`0006`

### Deliverables

- [x] `docs/adr/0001-*` (plus 0002–0006)
- [x] `api-specs/README.md` with provenance, terms and checksums
- [x] Initial API coverage inventory: `docs/api-coverage/` (Network 73, Protect 74, Access 107 operations)
- [x] Threat-model notes: [threat-model.md](threat-model.md)
- [x] Dependency lockfile: `package-lock.json` (`npm audit`: 0 vulnerabilities)
- [x] Repository skeleton: 14 workspace packages, lint/format/typecheck/test tooling, `AGENTS.md`

### Gate

- [x] **No undocumented endpoints in the roadmap.** All 254 inventoried operations trace to
      a vendor artefact with a recorded SHA-256. `npm run api:reconcile` passes, and
      Network/Protect `llms.txt` indexes equal their OpenAPI operation sets.
- [x] **Local authentication and URL bases documented from official sources.** See each
      `provenance.json` and ADR 0005.
- [x] **Unverified assumptions explicitly flagged.** See the `unverified` arrays in
      `provenance.json`, the coverage pages and the ADR 0005 table.

### Deferred from Phase 0 (by design)

- Dockerfile and Compose examples → Phase 1 (§16 Phase 1 "safe Docker examples"); done
  in Phase 1 step 11.
- CI workflows (`.github/`) → Phase 1 adds a basic check workflow (done in step 11);
  Phase 5 adds the security and supply-chain jobs.
- Operator manual pages other than `docs/index.md` → written alongside Phase 1 features.

## Phase 1 — Secure platform core ✅ (gate passed 2026-11-10)

All gate items below are met. Carried forward: `docs/client-codex.md` (waiting for the
owner's trial of Codex 0.161.0), the arm64 hardware run (Phase 5), retention of automatic
backups, and the Phase 5 items listed under the steps.

### Implementation order (plan)

1. ✅ **storage** (2026-11-10): `node:sqlite` port (ADR 0004), migrations in transactions, AEAD secret
   records with key id, master-key loading that fails closed, backup and integrity check.
   → `packages/storage`, [ADR 0007](adr/0007-storage-encryption-migrations-backups.md),
   [configuration.md](configuration.md), [backup-restore.md](backup-restore.md). Also done:
   verified key rotation, backup verification, validated offline restore, automatic
   pre-migration backups. Tests: `tests/unit/storage/`, `tests/security/storage-master-key.test.ts`.
   Still open, carried into later steps: ~~`linux/arm64` run of the storage tests~~ (done
   2026-11-10 under QEMU emulation: 63 of 63; see ADR 0017);
   ~~CLI `crypto generate-key|rotate-key` and `db backup|restore|check`~~ (done in step 9);
   retention of automatic backups; ~~single-instance guard per data directory~~ (done in
   step 9).
2. ✅ **telemetry** (2026-11-10): JSON logger with redaction, audit writer (fails safe on storage
   exhaustion), liveness/readiness. → `packages/telemetry`, storage migration 2
   (`audit_entries`), [ADR 0008](adr/0008-telemetry-logging-audit-health.md),
   [monitoring.md](monitoring.md). Also done: hash-chained, update-proof audit entries with
   audited pruning and chain verification; readiness recovery probe; disk space check.
   Tests: `tests/unit/telemetry/`, `tests/security/telemetry-redaction.test.ts`.
   Still open, carried into later steps: mounting `/livez` and `/readyz` and a Docker
   `HEALTHCHECK` (steps 7 and 11); token string pattern in redaction once the token format
   exists (step 7); audit-before-act wiring in the dispatcher (step 4); retention setting
   and scheduled pruning (done in step 7), CLI audit and chain-verification commands
   (done in step 9).
3. ✅ **policy** (2026-11-10): evaluation order §6.1, deployment hard lock, runtime mode, scope
   intersection, default deny for writes and sensitive reads. → `packages/policy`, storage
   migration 3 (`security_policy`), [ADR 0009](adr/0009-policy-evaluation-model.md),
   [security.md](security.md). Also done: strict schemas for global, console and client
   policy; risk elevation (raise only); default-disabled operations; credential exposure
   always denied; versioned, audited policy store with compare-and-set;
   `UNIFI_MCP_FORCE_READ_ONLY` unset means locked. Tests: `tests/unit/policy/`,
   `tests/security/policy-invariants.test.ts`.
   Still open, carried into later steps: running `evaluate()` at enqueue, dispatch and
   resume (step 4); binding approvals to the policy version (step 5); storing console and
   client policies with `bumpPolicyVersion` (steps 6 and 7); `policy show|validate|set-runtime-mode`
   and YAML import (done in step 9).
4. ✅ **core** (2026-11-10): `OperationDescriptor` registry, central dispatcher (checks at enqueue _and_
   dispatch), bounded queues, rate limits, resource locks, durable operation IDs.
   → `packages/core`, storage migration 4 (`operation_executions`),
   [ADR 0010](adr/0010-operation-registry-and-dispatcher.md), [security.md](security.md#write-safety).
   Also done: contract-inventory check at registration; strict request and argument
   schemas; segment-encoded path rendering; audit before act; `outcome_unknown` without
   retry; idempotency keys; restart recovery; fair round-robin scheduling; drain.
   Tests: `tests/unit/core/`, `tests/security/dispatcher-gates.test.ts`.
   Still open, carried into later steps: `ApprovalGate` and resume (step 5); the real
   `OperationExecutor`, capability probes and the inventory loader from `api-specs/`
   (step 6); MCP tools on top of the dispatcher and limits configuration (step 7);
   read-back reconciliation of `outcome_unknown` writes (Phase 2 adapters).
5. ✅ **approvals** (2026-11-10): prepare → pending → approved → resumed/executed state machine with
   atomic compare-and-set transitions, TTLs and argument digests. → `packages/approvals`,
   `Dispatcher.resume`, storage migration 5 (`approval_requests`),
   [ADR 0011](adr/0011-human-approval-workflow.md), [approval-workflow.md](approval-workflow.md).
   Also done: approvers only `admin` (recent sign-in, optional MFA) or `cli`; proposals bound
   to client, target, digest and policy version; arguments encrypted at rest and deleted on
   close; consumption atomic with the execution record; lazy and swept expiry; full audit.
   Fixed on the way: `presharedKey`-style field names were not redacted (ADR 0008).
   Tests: `tests/unit/approvals/`, `tests/security/approval-gates.test.ts`.
   Still open, carried into later steps: MCP resume/status tools (step 7); CLI
   `approvals list|show|approve|reject` (done in step 9); admin UI page with recent-auth and MFA
   (step 10); periodic `expireStale()` in the service (step 7); console-state diff and
   preconditions (Phase 2).
6. ✅ **unifi-api** (2026-11-10): HTTPS client with TLS verify, CA and pinning, egress allowlist, DNS
   re-validation, redirects refused, timeouts and size caps. Synthetic mock console server
   for tests. → `packages/unifi-api`, storage migration 6 (`consoles`, `console_modules`),
   [ADR 0012](adr/0012-unifi-transport-egress-and-console-registry.md),
   [security.md](security.md#connections-to-consoles). Also done: console registry with
   write-only encrypted credentials, audited changes and policy-version bumps; module
   endpoints checked against provenance; runtime contract inventory from `operations.json`;
   capability from observed versions and `apiVersionRange`; declared argument placement
   (path, query, body) enforced at registration. Fixed on the way: `agent: false` would
   bypass the verified socket. Tests: `tests/unit/unifi-api/`,
   `tests/contract/module-endpoints.test.ts`, `tests/security/unifi-transport-gates.test.ts`.
   Still open, carried into later steps: wiring `ConsoleRegistry` and the client store into
   the `SecurityContextProvider` (step 7); CLI `console add|list|check|disable` (done in step 9);
   module capability probes and application-level response checks (Phase 2–4).
7. ✅ **mcp-server** (2026-11-10): bearer gate and Host/Origin allowlist in front of `createMcpHandler`;
   per-client tool factory; `unifi_list_consoles`, `unifi_list_sites` (stub until Phase 2),
   `unifi_list_modules`, `unifi_list_operations`, `unifi_describe_operation`,
   `unifi_execute`, `unifi_get_operation_status`, resume. → `packages/mcp-server`, storage
   migration 7 (`clients`, `client_tokens`), [ADR 0013](adr/0013-mcp-server-tokens-gate-and-tools.md),
   [networking.md](networking.md), [client-generic-mcp.md](client-generic-mcp.md). Also done:
   token store (digest only, constant-time, rotation, revocation closing streams), failed-auth
   throttle, plaintext refusal on non-loopback binds, private non-cacheable tool lists,
   service startup/shutdown and `main.ts`, health endpoints, approval sweep and audit
   retention timers. `unifi_list_sites` is registered once an adapter provides site listing
   (Phase 2). Tests: `tests/unit/mcp-server/`, `tests/integration-mock/`.
   Still open, carried into later steps: stdio bridge (step 8); CLI for clients and consoles
   (done in step 9); Claude Code and Codex client guides verified against their releases (step 12).
8. ✅ **stdio-bridge** (2026-11-10): spike and decide the transport-relay design (ADR 0003, Proposed).
   → `packages/stdio-bridge`, [ADR 0014](adr/0014-stdio-bridge-transport-relay.md) (relay
   accepted), [client-generic-mcp.md](client-generic-mcp.md#connecting-over-stdio). Also done:
   storage-free logger export; strict configuration (loopback-only plaintext, token file
   preferred, env token removed); no redirects; JSON-RPC errors instead of hangs; exit
   codes; console redirection. Tests: `tests/unit/stdio-bridge/`,
   `tests/integration-mock/stdio-bridge.test.ts`, `tests/security/stdio-bridge-isolation.test.ts`.
   Still open, carried into later steps: packaging the bridge for client machines (step 11).
9. ✅ **cli** (2026-11-10): `admin bootstrap/reset-password`, `client`, `console`, `policy`,
   `approvals`, `config`, `crypto`, `db`, `audit`, `doctor`, `api coverage`.
   → `packages/cli`, `packages/admin-api` (accounts and Argon2id), storage migration 8
   (`admins`), [ADR 0015](adr/0015-host-administration-cli.md),
   [administration.md](administration.md), `deploy/example-bootstrap.yaml`. Also done:
   interactive-only approval with typed confirmation; secrets only from files or hidden
   prompts; terminal-safe output (control, C1 and bidi characters escaped, found while
   reviewing the approval screen); `--dry-run` through the stores' own validators;
   idempotent, never-deleting bootstrap apply in one transaction; `console check` with
   certificate pin and no request; single-instance data-directory lock (open since step 1),
   enforced for the service, key rotation and restore; open responses re-checked every 5 s
   so CLI revocations reach running streams (a gap found here: the in-process listener of
   step 7 never sees another process); key rotation and its audit entry in one
   transaction; `config validate` checks embedded policies. Tests: `tests/unit/cli/`,
   `tests/unit/admin-api/`, `tests/unit/storage/instance-lock.test.ts`,
   `tests/security/cli-invariants.test.ts`, `tests/integration-mock/cli-beside-service.test.ts`,
   `tests/integration-mock/instance-lock.test.ts`; 29 mutation checks.
   Still open, carried into later steps: `admin reset-mfa` with MFA (Phase 5); Docker
   commands for offline maintenance and the `unifi-mcp` command in the image (step 11);
   retention of automatic backups.
10. ✅ **admin-api / admin-ui** (2026-11-10): separate listener (off by default, loopback,
    own port, TLS and Host allowlist), sessions, CSRF, approvals page.
    → `packages/admin-api` (`AdminSessionStore`, `AdminHttpService`), `packages/admin-ui`
    (server-rendered pages, no JavaScript), storage migration 9 (`admin_sessions`),
    [ADR 0016](adr/0016-admin-listener-sessions-and-ui.md),
    [administration.md](administration.md#admin-web-interface),
    [networking.md](networking.md#the-admin-listener). Also done: `__Host-` Secure HttpOnly
    SameSite=Strict cookie with digest-only storage; idle and absolute session limits;
    sessions ended by sign-out, host password reset and disabled accounts; sign-in throttle
    per username and address; same-origin `Origin` check and HMAC CSRF token on every
    POST; strict CSP without scripts and other security headers; password required for
    every approval (recent re-authentication); dashboard and audit pages; shared
    `displaySafe` escaping (core) for the CLI and HTML; Trojan Source hygiene test.
    Tests: `tests/integration-mock/admin-http.test.ts`, `tests/unit/admin-api/sessions.test.ts`,
    `tests/unit/admin-ui/`, `tests/contract/source-hygiene.test.ts`; 16 mutation checks.
    Deferred to Phase 5 (with the spec's "admin MFA" task): the other §13.1 pages (editing
    consoles, clients and policy, permission preview, settings and maintenance, audit
    export), TOTP MFA with recovery codes and `admin reset-mfa`. Until then the CLI covers
    them.
11. ✅ **Packaging** (2026-11-10): Dockerfile (multi-stage, non-root, read-only rootfs),
    `deploy/compose.single.yml`, health checks. → `Dockerfile`, `.dockerignore`,
    `deploy/compose.single.yml`, `deploy/bin/`, `packages/mcp-server/src/healthcheck.ts`,
    `.github/workflows/check.yml`, [ADR 0017](adr/0017-container-image-and-compose.md),
    [installation.md](installation.md). Also done: base image pinned by multi-arch digest;
    production dependencies without lifecycle scripts; no npm, npx or corepack in the
    final image; UID 10001; `unifi-mcp` and `unifi-mcp-bridge` on the `PATH`; Compose with
    `read_only`, `cap_drop: ALL`, `no-new-privileges`, init, limits, hard lock on, MCP
    port on host loopback only and the admin port commented out; bridge from the image;
    basic CI (check job and image smoke job, actions pinned by SHA). Verified with a local
    Compose smoke test (health, read-only root, no capabilities, CLI via exec, rotation
    refused while running, bridge relay, clean stop, offline `db check`); the CI image job
    script was run locally, the workflow itself has not run on GitHub yet. Tests:
    `tests/contract/packaging.test.ts`, `tests/integration-mock/healthcheck.test.ts`.
    `linux/arm64` (2026-11-10, under QEMU emulation, ADR 0017): the image builds and the
    storage tests pass (63 of 63). The full suite passes 573 of 582 with the default
    limits; the other 9 pass with longer ones. The service and CLI from the image start
    only with `--wasm-enforce-bounds-checks`, because Node.js's WebAssembly type stripper
    fails under emulation. With that flag, the smoke test passes.
    Still open: ~~a run on arm64 hardware (or a native arm64 CI runner, Phase 5)~~
    (native runner, done in Phase 5 step 10);
    dual-network and TLS Compose examples (Phase 5); registry publishing, SBOM and signing
    (Phase 5).
12. **Docs** (in progress): quickstart, installation, configuration, security, approval
    workflow, administration, client guides.
    Done (2026-11-10): [quickstart.md](quickstart.md), [installation.md](installation.md),
    [configuration.md](configuration.md), [security.md](security.md),
    [approval-workflow.md](approval-workflow.md), [administration.md](administration.md),
    [client-generic-mcp.md](client-generic-mcp.md); a link checker
    (`tests/contract/doc-links.test.ts`) for every relative link and heading anchor;
    [client-claude-code.md](client-claude-code.md), verified with Claude Code 2.1.322 in a
    separate configuration (HTTP with a `${…}` header reference, and the stdio bridge;
    `claude mcp list` connected, negotiated `2026-07-28` and fetched the tool list);
    [troubleshooting.md](troubleshooting.md), with the refusals and messages checked
    against the running image and bridge. Found while doing so: the plaintext refusal was
    partly redacted in the log (`Bearer [REDACTED]`); reworded, and a test now requires
    startup refusals to survive redaction.
    Open: `client-codex.md`. Codex 0.161.0 offers `codex mcp add` with `--url`
    and `--bearer-token-env-var`, and stdio servers with `--env`; the owner will try it before
    the guide is written. Using the tools inside a Claude Code session has not been
    checked yet (it needs a model session).

### Gate (spec §16)

- [x] 2025-era and 2026-era MCP clients connect over Streamable HTTP and stdio
      (`tests/integration-mock/mcp-http.test.ts`, `tests/integration-mock/stdio-bridge.test.ts`)
- [x] Two differently scoped tokens see different tool lists; revocation blocks calls and subscriptions
      (`tests/integration-mock/mcp-http.test.ts`: different tools; next call refused; open
      responses, including listen streams, closed; also for revocations made with the CLI
      in another process: `tests/integration-mock/cli-beside-service.test.ts`)
- [x] No configured console: safe start, no write tools (`tests/integration-mock/mcp-http.test.ts`)
- [x] Hard lock denies registered writes via `unifi_execute`, queued work and previously approved actions
      (`tests/integration-mock/mcp-http.test.ts`, `tests/security/dispatcher-gates.test.ts`,
      `tests/security/approval-gates.test.ts`)
- [x] Generic execution cannot reach an unregistered path, alternate URL or arbitrary verb
      (`tests/security/dispatcher-gates.test.ts`, `tests/security/unifi-transport-gates.test.ts`;
      `unifi_execute` has a strict schema and calls the same dispatcher)
- [x] High-risk action requires independent CLI/UI approval and cannot be approved via MCP
      (not via MCP: `tests/integration-mock/mcp-http.test.ts`,
      `tests/security/approval-gates.test.ts`; CLI approval end to end, MCP request →
      interactive `approvals approve` in another process → single MCP resume:
      `tests/integration-mock/cli-beside-service.test.ts`,
      `tests/security/cli-invariants.test.ts`; the admin UI approval page is step 10 and
      gets its own tests there)
- [x] Reused, expired, parameter-changed, wrong-client and policy-changed approvals all fail
      (`tests/security/approval-gates.test.ts`; reuse also through the MCP resume tool)
- [x] Wrong or missing master key and failed migration fail closed; migrations and backups tested
      (`tests/security/storage-master-key.test.ts`, `tests/unit/storage/`; the service entry
      point exits 1 with `MASTER_KEY_NOT_CONFIGURED` when no key is configured)
- [x] stdio bridge has no UniFi key or DB access and writes nothing to stdout except protocol frames
      (`tests/security/stdio-bridge-isolation.test.ts`, `tests/integration-mock/stdio-bridge.test.ts`)
- [x] Admin interface is local-only by default; MCP and admin listeners use separate auth and ports
      (`tests/integration-mock/admin-http.test.ts`: off unless enabled, loopback default,
      separate port, MCP tokens refused on admin and admin cookies refused on MCP;
      `tests/unit/mcp-server/clients.test.ts`: same port and remote plaintext refused)

## Phase 2 — UniFi Network ✅ (gate passed 2026-11-11)

All gate items below are met. Carried forward: the optional manual write runbook on a real
console (owner's choice, never required); the 17 reads that had nothing to read or
returned empty lists on the test console, and `network.networks.get_references`, which
the console fails for networks in use (documented limitation), are not live-validated; the Phase 1 carry-forwards (Codex guide, arm64
hardware, Phase 5 items).

Baseline: Network Integration API v11.0.97 (73 operations: 41 reads, 32 writes),
`api-specs/network/11.0.97/`.

### Implementation order (plan)

1. ✅ **Schema generator** (2026-11-10): OpenAPI 3.1 → zod code in
   `packages/unifi-network/src/generated/`, strict for requests, tolerant of added fields
   for responses, no vendor prose copied (ADR 0006 item 6). `api:reconcile` fails when the
   generated file is stale. → `scripts/generate-adapter-schemas.ts`,
   `scripts/lib/openapi-zod.ts`, [ADR 0018](adr/0018-network-adapter.md). Tests:
   `tests/unit/scripts/openapi-zod.test.ts`, `tests/contract/network-generated-schemas.test.ts`.
   Reviewed deviation: the device-tag `filter` (an object schema for a query string) is
   left out.
2. ✅ **Core contract additions** (2026-11-10): JSON bodies travel as one `body` argument
   (several Network bodies are discriminated unions); a pagination hook for page
   responses; `version_unknown` for unprobed consoles and an `operation_unsupported`
   message that names the observed version and the verified range (ADR 0018 §2).
3. ✅ **Version probe** (2026-11-10): `GET /v1/info` through the reviewed
   `network.info.get`; a service monitor (start, every 30 s for unknown versions, 6-hour
   refresh, backoff, `console_versions` health check); `unifi-mcp console probe`; supported
   range `>=11.0.97 <12` (ADR 0018 §3). First Network operation registered at startup.
4. ✅ **Reads** (41, 2026-11-10): reviewed security metadata (`network.<category>.read`,
   low risk; client reads tagged `personal_identifier` and `network_identity`), credential
   removal at any depth (Wi-Fi `passphrase`, voucher `code`), page results split into
   `data` and `pagination`, named tools `network_list_sites|devices|clients|networks` and
   `network_get_device`. Every read tested end to end against the synthetic console for
   every response variant, with credential and undocumented-field sentinels
   (`tests/integration-mock/network-reads.test.ts`); the review table is pinned in
   `tests/contract/network-security-review.test.ts`;
   [applications-network.md](applications-network.md) (ADR 0018 §4).
5. ✅ **Writes** (32, 2026-11-10): 27 high risk with human approval, 5 medium; device
   removal and bulk voucher deletion off by default; site-level locks per kind; every
   write tested against the synthetic console for every body variant (approval, single
   resume, exact body, no credential in audit, logs, approval summaries or results;
   refusal under read-only grants, hard lock and read-only module; idempotency;
   `outcome_unknown`) in `tests/integration-mock/network-writes.test.ts` (ADR 0018 §5).
6. ✅ **Coverage** (2026-11-10): the matrix derives status, reviewed metadata and test
   evidence from the registered adapters (`packages/mcp-server/src/adapters.ts`);
   `api:reconcile` check 7 and `tests/contract/api-coverage-matrix.test.ts` fail on drift;
   `unifi-mcp api coverage` counts implemented operations (ADR 0018 §6).
7. ✅ **Live read-only test and write runbook** (2026-11-10): `npm run test:live`
   (opt-in, never in CI), dry-run against the synthetic console; reviewed reports feed
   `liveReadValidation`; [runbook-network-writes.md](runbook-network-writes.md)
   (ADR 0018 §7). Run against a real console on 2026-11-11 (gate below).
8. ✅ **Docs** (2026-11-11): [applications-network.md](applications-network.md),
   [runbook-network-writes.md](runbook-network-writes.md), ADR 0018 §1–§7; updates to the
   client guides (body argument, paging, named tools, client-data grants), security,
   approval workflow (no concurrency precondition in the Network contract),
   administration, monitoring, troubleshooting, quickstart, index, README and the status
   notes.

### Gate (spec §16)

- [x] Every Network v11.0.97 operation in the coverage report with status and test evidence
      ([network/11.0.97.md](api-coverage/network/11.0.97.md): 73 of 73 implemented, evidence per operation)
- [x] Version probe; incompatible versions get a clear unsupported error with no guessed fallback
      (`tests/integration-mock/network-version-probe.test.ts`)
- [x] All documented reads mock-tested with sanitised output; writes tested for authz, approval and duplicates
      (`tests/integration-mock/network-reads.test.ts`, `tests/integration-mock/network-writes.test.ts`)
- [x] Optional live read-only test (console, site, device, client, network); no state-changing request
      Run 2026-11-11 against a console with Network 11.0.99, GET only
      ([record](api-coverage/live/network-11.0.97.json)): 33 reads matched the contract, 7
      had nothing to read, and `network.networks.get_references` fails in the console
      (HTTP 500 for four of five networks; a documented limitation). Refreshed 2026-11-12:
      23 reads returned data and matched, 10 returned empty lists (no longer counted as
      validated), 7 had nothing to read. The owner then checked the references of all 10
      networks by hand: HTTP 500 for every network used by clients or devices (the one
      without clients is assigned to switch ports); it worked for every network used only
      by a Wi-Fi broadcast, or by nothing. Assigning one unused switch port to an empty
      network that had answered made it fail too: a device reference alone is enough.
      Later the same day the owner's direct requests showed `network.networks.list`
      returning all 10 networks and `network.networks.get` answering for each of them,
      those in use included: only the references read fails, and reading a network never
      calls it (`tests/integration-mock/network-networks.test.ts`). The cause of the
      references failure is not known.
      `tests/contract/live-tests.test.ts` keeps the test opt-in and read-only.
- [x] Field shapes, pagination, filtering and errors compared against official docs
      Field shapes come from the official contract (generated schemas, strict requests,
      documented required fields enforced on responses), and 33 real responses matched.
      Errors pass on only the HTTP status and the documented `code`; real errors matched
      (HTTP 401 for a Site Manager key, HTTP 500 `api.unexpected-error`). Paging worked
      across two pages, and a documented filter was accepted.
- [x] Manual human-approved write runbook (not CI) ([runbook-network-writes.md](runbook-network-writes.md))
- [x] Resolve flagged unknowns: key scope across apps, read-only keys, filtering/pagination
      Key scope: a Network key also authorises Protect (checked against a random-key
      control). Read-only keys: none; the Create API Key dialog asks only for a name
      (Network 11.0.99). Filtering/pagination: checked live (above). Keys stay treated as
      console-wide administrator credentials (ADR 0005).

## Phase 3 — UniFi Protect ✅ (gate passed 2026-11-12)

All gate items below are met. Carried forward: device reads, the snapshot and device
events are not live-validated (the test console has no Protect devices); event resources
are not yet verified with Claude Code, and the Codex guide is still open (spec §17 client
versions); there is no operator status view of event connections (logs and resource
reads only; the admin interface and metrics, Phase 5); the 7.4.96 model update
subscription waits for an official release that documents it; the optional manual write
runbook on a real console (owner's choice); the Phase 1 and 2 carry-forwards.

Baselines: Protect integration API v7.3.74, the current official release (74 operations),
and v7.4.96, the newest documented (83 operations: 38 HTTP reads, 3 WebSocket
subscriptions, 42 writes), in `api-specs/protect/` ([ADR 0019](adr/0019-protect-adapter.md)).

### Implementation order (plan)

1. ✅ **Contract baseline** (2026-11-11): 7.4.96 replaces the Phase 0 record of 7.3.74 (a
   strict superset: 9 added, none removed, one documented 409 added). ADR 0019 §1.
2. ✅ **Schemas** (2026-11-11): the generator names operations from method and path,
   records transport and response type, returns `image/jpeg` as bytes, and translates
   `oneOf`/`anyOf`, `const`, nullable types, typed maps, `pattern` and the other
   constructs Protect uses → `packages/unifi-protect/src/generated/protect-7.4.96.ts`
   (82 operations). The multipart upload is a reviewed omission (its form field is not
   documented). ADR 0019 §2. Tests: `tests/unit/scripts/openapi-zod.test.ts`,
   `tests/contract/protect-generated-schemas.test.ts`.
3. ✅ **Binary content** (2026-11-11): `responseType: 'image/jpeg'` on GET reads; the
   executor checks the content type and the JPEG signature, the dispatcher returns the
   bytes as `media` (audited by the fact only), and MCP sends them as an `image` content
   block outside the JSON. ADR 0019 §3. Tests: `tests/unit/core/`,
   `tests/unit/unifi-api/executor.test.ts`, `tests/integration-mock/mcp-http.test.ts`.
   The `camera_image` grant comes with the snapshot in step 5.
4. ✅ **Adapter skeleton and version probe** (2026-11-11): `protectOperation`, the probe
   on `GET /v1/meta/info`, supported range `>=7.4.96 <8`, credential removal (`url`,
   `pin_code`), registered in `ADAPTERS`; [applications-protect.md](applications-protect.md)
   started. ADR 0019 §4. Tests: `tests/integration-mock/protect-version-probe.test.ts`,
   `tests/contract/protect-security-review.test.ts`, `tests/unit/unifi-protect/`.
5. ✅ **Reads** (2026-11-11): all 38 documented HTTP reads; `camera_image` (snapshot),
   `location` (fobs), `personal_identifier` (users); RTSPS stream URLs reduced to which
   qualities exist. ADR 0019 §5. Tests: `tests/integration-mock/protect-reads.test.ts`,
   `tests/contract/protect-security-review.test.ts`.
   6b. ✅ **Official release 7.3.74** (2026-11-11): the owner's console runs 7.3.74 and no
   update is offered. Both revisions kept; each operation built from the oldest revision
   that documents it (71 from 7.3.74, 8 from 7.4.96); `api:reconcile` check 8 proves the
   later differences additive. ADR 0019 §7. Tests: `tests/unit/scripts/revision-compat.test.ts`,
   `tests/integration-mock/protect-version-probe.test.ts`.
6. ✅ **Writes** (2026-11-11): 41 of 42 (the upload is the reviewed omission); 25 high
   with approval (alarm manager, anything that silences alarms or monitoring, physical
   actions), 16 medium; the permanent microphone disable and talkback off by default; PINs
   redacted. ADR 0019 §6. Tests: `tests/integration-mock/protect-writes.test.ts`.
7. ✅ **Events** (2026-11-12): WebSocket subscriptions over the same TLS and egress controls, a connection
   manager, MCP resources with `subscriptions/listen`, per-client filtering; tests for
   expiry, revocation, client and upstream disconnects, reconnect storms and slow
   consumers. ADR 0020.
   - 7a ✅ (2026-11-12): our own bounded, read-only WebSocket client over the verified
     socket; the UniFi event connector; event streams as reviewed registry entries;
     `StreamAccess`, the one authorisation point for streams and messages; the event hub
     (on demand, bounded buffer, gaps, opaque cursors, backoff with jitter, a global
     attempt limit, credential changes). Tests: `tests/unit/unifi-api/websocket.test.ts`,
     `tests/unit/unifi-api/events.test.ts`, `tests/unit/core/event-hub.test.ts`.
   - 7b ✅ (2026-11-12): event resources per client with cursors; `subscriptions/listen`
     filtered in the HTTP gate; one SDK handler per client; re-authorisation, lifetime,
     per-client limit and slow-consumer closing; service wiring; works through the stdio
     bridge; 2025-era clients read only. ADR 0020 §5. Tests:
     `tests/integration-mock/events.test.ts`, `tests/unit/mcp-server/event-uris.test.ts`.
   - 7c ✅ (2026-11-12): the Protect event and device streams with their security review
     (identity events need `personal_identifier` and `biometric_or_access_identity`; device
     changes need the grants of the read for that device); bulk device messages tried first
     (the contract makes them a superset); a scan of every generated union for shadowed
     branches; coverage 73/74 (7.3.74) and 81/83 (7.4.96). ADR 0020 §6. Tests:
     `tests/contract/protect-streams.test.ts`, `tests/integration-mock/protect-events.test.ts`.
8. ✅ **Coverage, live read-only test and write runbook** (2026-11-12). Live test:
   `tests/integration-live-readonly/protect.test.ts` runs every Protect read the console's
   version supports, an optional snapshot, and a WebSocket upgrade probe (key and random
   key) of `/v1/subscribe/events`; the guard and helpers are shared with Network
   (`shared.ts`). Dry-run against the synthetic console (now Network and Protect).
   Owner's run (2026-11-12, Protect 7.3.74, no devices): 19 of 20 reads matched; events
   authenticate with the API key (101 with it, 401 with a random key); `GET /v1/nvrs` left
   out the required `armMode.armProfileId`, now a reviewed exception in the generator
   (`optionalResponseProperties`). Empty lists are recorded as `ok (empty)` and no longer
   count as validated. ADR 0019 §8. Rerun (2026-11-12): all 20 reads matched,
   `protect.nvrs.list` included; 5 count as validated (NVRs and the four user reads), 15
   lists were empty. The same run refreshed the Network record (23 validated, 10 empty,
   `get_references` still failing in the console). Coverage: the matrix lists every
   operation with its status, reviewed metadata and test evidence, and marks the 5 reads
   with live data. Write runbook: [runbook-protect-writes.md](runbook-protect-writes.md),
   manual and approved step by step (an arm profile created, renamed, refused and deleted
   without devices; device renames and RTSPS streams with devices).
   `tests/contract/runbooks.test.ts` checks that both runbooks name registered operations
   with their reviewed risk and only existing CLI commands and options.
9. ✅ **Docs** (2026-11-12): [events.md](events.md), the manual page for events (spec §18
   item 10): what is available and which grants each event needs, how 2026- and 2025-era
   clients get events, the read format and cursors, what is and is not guaranteed,
   reconnects and console changes, subscription limits, states and codes, logs and audit,
   troubleshooting. Linked from the Protect page, the client guides, networking (proxies
   must keep subscription streams open for an hour), monitoring, troubleshooting, the
   index and the README. Event resources with Claude Code are not verified yet (noted in
   `client-claude-code.md`). There is no operator status view of event connections yet
   (logs and resource reads only; metrics are Phase 5).
   `tests/contract/doc-commands.test.ts` checks every `unifi-mcp` command and option shown
   in the manual against the CLI (mutation-checked).

### Gate (spec §16)

Reviewed 2026-11-12 with `npm run check` (73 files, 1013 tests), `npm run api:reconcile`,
and the image smoke test of the CI job run locally (healthy with a read-only root and no
capabilities, `doctor` passes, `api coverage` lists Protect 73/74 and 81/83 from the image,
clean stop).

- [x] Same coverage and tests as Network
      Every operation of both revisions in the coverage report with status, reviewed
      metadata and test evidence ([protect/7.3.74.md](api-coverage/protect/7.3.74.md): 73 of
      74; [protect/7.4.96.md](api-coverage/protect/7.4.96.md): 81 of 83, the omissions
      reviewed). Version probe and supported range
      (`tests/integration-mock/protect-version-probe.test.ts`); all reads and writes
      mock-tested (`protect-reads.test.ts`, `protect-writes.test.ts`: authz, approval,
      idempotency, uncertain outcomes); field shapes from the official contract with one
      reviewed exception (ADR 0019 §8); optional live read-only test
      ([record](api-coverage/live/protect-7.3.74.json): 20 of 20 matched); manual write
      runbook ([runbook-protect-writes.md](runbook-protect-writes.md)). Flagged unknowns:
      how subscriptions authenticate was answered live (the API key, ADR 0019 §8); snapshot
      size and rate limits are undocumented and bounded by the service (a snapshot size
      limit, the request rate limits).
- [x] Permission-filtered image and event content
      Snapshots only with `camera_image`; people only with `personal_identifier`; fob
      presence only with `location` (`protect-reads.test.ts`, refused without sending
      anything). Each event is decided like a read: NFC and fingerprint events need the
      identity grants, device changes the grants of that device's read, decided again at
      subscription, notification and read; notifications reach only their own client
      (`tests/integration-mock/protect-events.test.ts`, `events.test.ts`,
      `tests/unit/core/event-hub.test.ts`; mutation-checked, ADR 0020).
- [x] Documented WebSocket subscriptions with event reconnection, disconnect and revocation
      Both 7.3.74 subscriptions, over the same egress and TLS controls as requests
      (`tests/unit/unifi-api/websocket.test.ts`, `events.test.ts`). Reconnect with backoff
      and gap markers, a global attempt limit against reconnect storms, reconnect on
      changed settings or keys, upstream drop; closing on client disconnect (upstream
      closed after the last client), revocation, withdrawn grants, lifetime and slow
      consumers (`tests/integration-mock/events.test.ts`, `event-hub.test.ts`). 2025-era
      clients get the documented degraded mode; the stdio bridge relays subscriptions.
- [x] Privacy and redaction
      Credentials removed from every result and event at any depth (talkback URLs, PINs,
      RTSPS URLs, which only report which qualities exist); arm-profile PINs never logged,
      audited, shown to approvers or returned; undocumented fields dropped; event content
      never logged (credential sentinels in every synthetic message,
      `protect-reads.test.ts`, `protect-writes.test.ts`, `protect-events.test.ts`). Live
      reports hold no names, ids or data (`tests/contract/api-coverage-matrix.test.ts`).
- [x] No undocumented video or stream endpoints
      Only inventoried operations can be registered (`tests/contract/module-endpoints.test.ts`,
      `protect-security-review.test.ts`); the contract documents no video download. RTSPS
      stream URLs and the talkback endpoint are never returned, and talkback is off by
      default. The 7.4.96 update subscription is not implemented (ADR 0020 §6).
- [x] High-consequence operations need independent approval
      25 high-risk writes with human approval (alarm manager, anything that silences
      alarms or monitoring, sirens, relays, alarm outputs); the permanent microphone
      disable and talkback off by default (`protect-writes.test.ts`, ADR 0019 §6). No MCP
      tool can approve (Phase 1).

### After the gate (2026-11-12)

- Fixed in the generator: a documented union variant that misses one of its own fields
  is refused (`upstream_contract_mismatch`) instead of being returned as the base object
  without that variant's fields; Network and Protect schemas regenerated (ADR 0018 §1).
  Contract mismatches and console errors are logged with field paths, HTTP status, the
  documented error code and request id (`docs/monitoring.md`, `docs/troubleshooting.md`).
- Networks in use (the owner's choice of recommendations 1–3): the references read's known
  failure is explained and not retried; network update and delete approvals carry a
  caution; the network delete is offered without `force` (ADR 0018, reviewed deviation).
  Open, owner's choice: a runbook check that the console refuses a delete without `force`
  of a network in use.
- ✅ **Live rerun** (2026-11-12): the owner ran `npm run test:live` after the stricter
  union schemas and per-network checks. Network 11.0.99: 23 reads returned data and
  matched, 10 lists were empty, 7 reads had nothing to read; all 10 network details
  matched. `network.networks.get_references`
  (`GET /v1/sites/{siteId}/networks/{networkId}/references`) worked for 3 networks and
  returned HTTP 500 `api.unexpected-error` for 7. That known failure is the only failing
  read and still fails the Network live test; it has not been suppressed or counted as
  validated. Protect 7.3.74 passed: all 20 reads with something to read matched (5 with
  data, 15 empty lists), and event authentication again answered 101 with the key and
  401 with a random key. No new contract mismatch was recorded. The reviewed Network
  record is refreshed; the Protect record is unchanged. Device reads, snapshots and
  device events remain unvalidated on this console without Protect devices.
- **Protect device adopted** (owner, 2026-11-14): the test console now has a Protect
  device, so device reads, the snapshot and device events can be checked live. The live
  test now also opens both documented subscriptions (events, device changes) for a bounded
  window (default 60 s) with the service's own WebSocket client, checks every message
  against its contract schema and classifies it as the event hub does; the record keeps
  counts, event types, device kinds and mismatching field paths only. A subscription with
  no messages is skipped, not validated. Dry-run against the synthetic console (which now
  sends sampled messages), including a mismatching message, a non-JSON message and silence.
  **Open:** the owner's run with `UNIFI_LIVE_PROTECT_SNAPSHOT=1`, and a refreshed
  `docs/api-coverage/live/protect-7.3.74.json`.
- ✅ **Phase 4 contract review** (2026-11-12): see Phase 4 below and
  [ADR 0021](adr/0021-access-contract-version-evidence.md).

## Phase 4 — Access and other documented modules

Update (2026-12-06): the owner reports that Access is now installed on their local
system; see the gate review below. The constraint as it stood until then:

Test-console constraint (owner confirmed 2026-11-12): only Network and Protect are
installed; Access is not installed. The owner therefore cannot supply an installed Access
version or download its documentation from this console, verify its token-scope UI, or
run live Access reads and event checks. Official-contract research and synthetic mock
preparation can proceed without installing Access. The cached Access PDF has no version
label ([provenance](../api-specs/access/2026-03-23/provenance.json), ADR 0005); its
binding to application versions is decided in ADR 0021 §5 (declared version, bound
4.2.16), which is not verified contract evidence. Do not infer a compatibility range
from the PDF date or its API minimum version, or mark the Phase 4 gate complete without
verified contract evidence. Access remains in scope, not silently deferred or declared
unsupported because it is absent from the test console.

### Contract review (2026-11-12, [ADR 0021](adr/0021-access-contract-version-evidence.md), Accepted 2026-11-13)

- The hosted PDF is unchanged since Phase 0, and is still the vendor's only Access
  contract: developer.ui.com lists no Access API. The PDF states **lower bounds only**.
  59 operations print their own minimum (1.20.11 to 4.0.10), and the other 48 have only
  the §1.5 minimum 1.9.1. §13 Change Logs runs from V2.2.6 to v4.2.16. These values are
  now in `operations.json` and on the coverage page. Phase 0's "up to 3.1.30" was wrong
  and is corrected.
- Release timing suggests the PDF was published for Access 4.2.16 (inference, not
  vendor-stated). Releases 4.2.27 to 4.3.24 followed without a PDF update.
- **No documented Access operation reports the application version**, so the version
  probe the platform relies on cannot exist for Access. Every Access operation fails
  closed (`version_unknown`) until an administrator declares the version (ADR 0021 §5).
- Corrected: `docs/events.md` and ADR 0020 said Access documents no event subscription.
  §11.1 documents a local WebSocket.

**Evidence still needed for the gate:**

- (A) A version-labelled contract, e.g. the in-app "Download API documentation" from an
  installed version, compared with the hosted PDF by SHA-256.
- (B) A way to learn the installed version.
- (C) A live read-only run on that version.

A and C need an installed Access. B is answered by the owner's decision below, as a
declared, not observed, version.

### Decision: declared version, bounded at 4.2.16 (2026-11-13)

The owner chose ADR 0021 §5 **B2 with U1**: a host administrator declares a console's
Access version through the CLI (never over MCP); it is labelled "declared, not observed",
audited, and expires after 30 days. Each operation's range is
`>=<stated minimum> <=4.2.16`. Current Access releases (4.3.x) are therefore refused
(`operation_unsupported`) until evidence A or C covers them. This deviates from spec §2
decision 23 ("capability detection"); the deviation is recorded in ADR 0021. The CLI
command and its storage are built with the adapter.

### Implementation order (plan)

1. ✅ **Transcription format** (2026-11-13, [ADR 0022](adr/0022-access-contract-transcription.md)):
   the PDF is transcribed by hand into `api-specs/access/2026-03-23/transcription.json`, an
   OpenAPI 3.1 document in which every field cites its PDF page and row. The existing
   translator generates the adapter schemas from it. Request fields come from field tables
   only; response fields from tables and samples, optional and nullable; rows that
   contradict themselves are declined with a reason. A dependency-free PDF text extraction
   checks the transcription against the pinned PDF in both directions in
   `api:reconcile`.
2. ✅ **Tooling** (2026-11-13): dependency-free PDF text extraction
   (`scripts/lib/pdf-text.ts`); the structural and two-way checks
   (`scripts/lib/access-transcription.ts`, `api:reconcile` check 9); the translator's
   transcription mode; the Access entry in the generator with all 107 operations pending
   and the 44 error codes transcribed. The check already confirms every inventory
   operation's URL, method and permission key on its page. Evidence in ADR 0022.
3. ✅ **Transcription** (2026-11-13), one PDF chapter per commit, each with the
   regenerated module. Complete: 107 operations, 98 generated, 9 not generated with
   reasons, 39 PDF rows declined with reasons (ADR 0022, Evidence).
   - ✅ §3 users (2026-11-13): 29 operations, pages 12 to 51; §3.30 (multipart) omitted
     from generation. Declined with reasons: `touch_pass` in the user schema, `expand[]`,
     `bundles`, the §3.27 `emails` map. The detector learned the row shapes found in
     the whole PDF.
   - ✅ §4 visitors (2026-11-13): 13 operations, pages 52 to 72; §4.13 (license plates)
     is not generated because the PDF prints no body table. ADR 0022 §3 gained the
     representative-row and empty-sample rules.
   - ✅ §5 access policies, holiday groups, schedules (2026-11-13): 15 operations, pages
     73 to 101. Declined: `id`-only response tables, a body `Id` on a list read, the §5.16
     response table.
   - ✅ §6 credentials (2026-11-13): 16 operations, pages 102 to 124; §6.18 (PNG) and
     §6.19 (CSV upload) not generated. Declined: timestamp fields typed Object, bare
     `bundles` arrays. For the security review: §6.1 returns a PIN code, §6.17 spends
     money.
   - ✅ §7 spaces (2026-11-13): 13 operations, pages 125 to 146. The remote unlock's
     field versions come from the change log (`x-minimum-version-source`). Declined: the
     String-typed `resources` and `is_bind_hub` rows, the unlock's `extra` map.
   - ✅ §8 devices (2026-11-13): 4 operations, pages 147 to 154; §8.3 (access-method
     settings) not generated: table and samples disagree on its body.
   - ✅ §9 system logs (2026-11-13): 4 operations, pages 155 to 161; §9.3 (CSV export)
     and §9.5 (static files) not generated.
   - ✅ §10 UniFi Identity (2026-11-13): 6 operations, pages 162 to 169.
   - ✅ §11 notifications and webhooks, §12 API server (2026-11-13): 7 operations;
     §11.1 (WebSocket) and §12.1 (private key upload) not generated. Webhook reads return
     the endpoint `secret` (security review).
4. ✅ **Access transport** (2026-11-13, [ADR 0023](adr/0023-access-adapter.md) §1): the
   module's result envelope in the executor (success only with `SUCCESS`; error codes
   classified by code, whatever the HTTP status; `msg` never passed on); TLS by pinning
   the Access certificate beside the console's (no new storage); a synthetic Access API
   (`tests/fixtures/access-console.ts`). All 98 generated operations round-trip through
   the real executor. The operator guide for Access follows with step 6.
5. ✅ **Declared version** (2026-11-13, [ADR 0023](adr/0023-access-adapter.md) §2):
   `unifi-mcp console declare-version` (CLI only), storage migration 10, audit events,
   30-day expiry, policy-version bump on change; "declared, not observed" in results,
   approvals, `unifi_list_consoles`, the admin UI and messages; `doctor` warnings.
6. Reads with reviewed metadata; then writes, physical-access writes always high risk;
   negative tests.
   - ✅ **Reads** (2026-11-13, [ADR 0023](adr/0023-access-adapter.md) §3): 39 reads,
     sensitive grants for people, cards and logs, log reads bounded to 31 days and 100
     entries, PIN hashes and webhook secrets and headers removed, field versions enforced
     by the dispatcher, the PIN generator not offered. Operator guide started:
     [applications-access.md](applications-access.md).
   - ✅ **Writes** (2026-11-14, [ADR 0023](adr/0023-access-adapter.md) §4): 58 writes, 51
     high risk with human approval (everything that opens, locks or rings a door or
     changes who may open which door, when or with what; every deletion; webhooks,
     invitations, Identity grants, purchases, the certificate), 7 medium (creations that
     grant nothing yet, a card rename, ending enrollment), 7 off by default (both PIN
     assignments, the emergency state, webhook create and update, Touch Pass purchase,
     certificate removal). Door control has its own permission (`access.doors.write`); the
     unlock refuses `actor_id` and `actor_name` and sends no body. Negative tests in
     `tests/integration-mock/access-writes.test.ts`; writes section of
     [applications-access.md](applications-access.md). Coverage: 97 of 107.
7. Non-JSON operations and the §11.1 notifications: decided one by one (ADR 0022 §5).
   - ✅ **Omissions** (2026-11-14, [ADR 0023](adr/0023-access-adapter.md) §5): refused
     (shown as `unsupported` with the reason): the PIN generator, the QR code download,
     the certificate upload, the CSV log export, the NFC card import, the profile picture
     upload. Deferred until a console or the contract shows more: static files, a
     visitor's license plates, a reader's access methods. Recorded in code
     (`ACCESS_OMISSIONS`, and `PROTECT_OMISSIONS` for Protect's two); the coverage report
     shows every reason. Fixed: `unifi-mcp api coverage` counted 0 Access operations
     (date revisions); it now shares the coverage report's rule and counts refused
     operations.
   - ✅ **Notifications** (2026-11-15, [ADR 0023](adr/0023-access-adapter.md) §6,
     [ADR 0022](adr/0022-access-contract-transcription.md) §5 amendment): the three §11.1
     messages transcribed from their samples (a required `event` discriminator, checked
     against the PDF; `x-transport` marks the WebSocket); offered as
     `unifi://consoles/<id>/access/notifications` with `access.notifications.read`.
     Doorbell calls need nothing more and lose their `token`; remote unlocks also need the
     door read and `access_log`. Coverage: 98 of 107 (6 refused, 3 deferred).

8. ✅ **Other applications** (2026-11-15, [ADR 0024](adr/0024-other-applications-as-disabled-slots.md)):
   disabled slots in one table (`MODULE_SLOTS`), with no endpoint, credential, contract,
   operation or event stream. Talk, Connect and Drive show
   `unavailable: official_local_api_not_documented`; InnerSpace, which has a published
   local API but no adapter (ADR 0005), shows `unavailable: adapter_not_implemented`.
   Shown by `unifi_list_modules`, `unifi_list_operations`, the new `unifi-mcp api modules`,
   and the refusals of `--module`, console policies and bootstrap files; listed in the
   coverage matrix (`unavailableModules`). `tests/contract/module-slots.test.ts` keeps a
   slot from gaining an endpoint, an operation or a contract by itself. Vendor
   publications checked again on 2026-11-15 (evidence in the ADR). Guide:
   [applications-other.md](applications-other.md). Also corrected: the summary table of
   `docs/api-coverage/README.md` (it showed 0 Access operations) is now tested against the
   generated matrix, and `CHANGELOG.md` gained its missing Phase 4 section.

### Gate review (2026-11-15): open

Spec §16 gate: "verified source contracts, special treatment of physical-access writes
and sensitive events, full coverage report and negative tests; no unsupported API
assumptions."

| Gate part                                | State    | Evidence                                                                                                                                                                             |
| ---------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Verified source contracts                | **Open** | The PDF is pinned by SHA-256 and transcribed with two-way checks (ADR 0022), but it has no version label, and no installed Access has confirmed it (evidence A and C above).         |
| Physical-access writes, sensitive events | Met      | 51 writes high risk with approval, pinned by `tests/contract/access-security-review.test.ts`; per-event grants and the doorbell token removed (ADR 0023 §4, §6). Synthetic API only. |
| Full coverage report                     | Met      | `docs/api-coverage/access/2026-03-23.md`: 98 of 107 implemented, 6 refused and 3 deferred, each with its reason. Other applications listed as unavailable.                           |
| Negative tests                           | Met      | `tests/integration-mock/access-writes.test.ts`, `access-events.test.ts`; for the other applications, `tests/contract/module-slots.test.ts`.                                          |
| No unsupported API assumptions           | Met\*    | Every operation traces to a PDF page; Access versions above 4.2.16 are refused. \*The version binding itself is a declared assumption (ADR 0021 §5), which is why the gate is open.  |
| Operator documentation (milestone rule)  | Met      | [applications-access.md](applications-access.md), [applications-other.md](applications-other.md).                                                                                    |

**The gate cannot pass without an installed UniFi Access.** It needs one of:

- (A) the in-app "Download API documentation" of an installed Access, compared with the
  hosted PDF by SHA-256, or
- (C) a live read-only run against an installed Access, with a declared version.

Until then Access stays as it is: implemented, tested against a synthetic API only, and
labelled so in every guide. Nothing else in Phase 4 is waiting.

**Owner's decisions (2026-11-16):**

- Phase 5 starts while this gate is open. The Access evidence item below stays open and
  is carried into the Phase 5 gate review; it is not waived.
- InnerSpace stays unavailable (`unavailable: adapter_not_implemented`, ADR 0024).

**Access installed (2026-12-06).** The owner installed Access, so both kinds of evidence can
now be gathered ([ADR 0021](adr/0021-access-contract-version-evidence.md) §6):

- [ ] Evidence A (owner): the installed version, and the SHA-256 of the documentation
      downloaded from it, compared with the pinned PDF.
- [x] Live read-only test (2026-12-06): `tests/integration-live-readonly/access.test.ts`.
      Every read and the notification WebSocket, a declared version, the reads without the
      4.2.16 bound in the test process only, the system-log query as the one POST the
      read-only guard lets through (now checked by behaviour in
      `tests/contract/live-tests.test.ts`, 2 mutation checks), a random token as a
      control. Dry-run against `tests/fixtures/serve-access-console.ts`: every read
      answered; broken answers, an older version, a wrong pin and a wrong token each named
      their cause. The coverage matrix labels a declared version "as declared, not
      observed". Docs: [applications-access.md](applications-access.md#testing-against-a-real-console).
- [ ] Evidence C (owner): one run of that test on the installed Access. Then: commit the
      record as `docs/api-coverage/live/access-2026-03-23.json`; add it to the list in
      `tests/contract/api-coverage-matrix.test.ts` and let its live checks accept `access`
      operation ids and the POST log query; update the provenance note, the Limitations of
      `applications-access.md` and ADR 0021 (bound).
- Still open: whether the gate needs A **or** C (this review) or A **and** C (ADR 0021
  §4). Doing both settles it.

**Open, owner's choice (before 2026-12-06):** how to get evidence A or C (install Access on the test
console, or use another console), or to accept the phase as "complete on synthetic
evidence" with the gate item recorded as not met. The second is a deviation from the
milestone rule and would need an ADR.

**Found during the review, and closed:** the developer portal now labels the Protect API
**v7.4.99** (2026-11-15). Its `openapi.json` is byte-identical to the 7.4.96 one recorded
here (same SHA-256), and its `llms.txt` differs only in the version label. No new
revision was needed; the fact is noted in `api-specs/protect/7.4.96/provenance.json` and
ADR 0019 §7.

- [ ] Verified installed-version contract (machine-readable if available), distinct auth and port
- [x] Physical-access writes always high risk; sensitive events handled; negative tests
      Writes: 51 high with approval, the physical-access list pinned by
      `tests/contract/access-security-review.test.ts` (ADR 0023 §4). Events: §11.1
      notifications with per-event grants, the doorbell token removed (ADR 0023 §6).
      Negative tests: `tests/integration-mock/access-writes.test.ts`,
      `access-events.test.ts`. Synthetic API only (see the first item).
- [x] Other applications: adapter scaffolds only, reported as `unavailable: official_local_api_not_documented`
      Disabled slots for Talk, Connect and Drive; InnerSpace as
      `unavailable: adapter_not_implemented` (ADR 0024).

## Phase 5 — Production and release hardening (in progress)

Started 2026-11-16 by the owner's decision, with the Phase 4 gate open on one item
(verified Access contract evidence, which needs an installed Access).

**Owner's decision (2026-11-16, later the same day): no GHCR.** The project delivers
source; the owner builds the image locally, pushes it to their own container registry
and runs it locally. The GHCR jobs were removed from `release.yml`
([ADR 0029](adr/0029-supply-chain-and-release.md) decision 5); the "optional GHCR
workflow" of the spec's Phase 5 tasks is therefore not built.

Spec §16 tasks: dual-network Docker tests, TLS pinning/CA and override warnings, admin
MFA, Prometheus metrics, backup/restore drills, docs completeness, CI/security checks,
AMD64/ARM64 builds, performance/queue tests, SBOM and optional GHCR workflow. Also
carried here from earlier phases: the remaining §13.1 admin pages, `admin reset-mfa`,
dual-network and TLS Compose examples, a native arm64 run, retention of automatic
backups, `client-codex.md`, `development.md` and `release.md`.

### Implementation order (plan)

1. ✅ **Prometheus metrics** (2026-11-16, [ADR 0025](adr/0025-prometheus-metrics.md);
   spec §12, §7.3): a dependency-free registry whose labels have fixed value lists
   (`packages/telemetry/src/metrics.ts`); 27 metrics from three observation hooks
   (dispatcher, console executor, MCP HTTP gate) and scrape-time gauges
   (`packages/mcp-server/src/metrics.ts`); a third listener, off by default, that serves
   `GET /metrics` only to the token in `UNIFI_MCP_METRICS_TOKEN_FILE`
   (`metrics-http.ts`); `unifi-mcp crypto generate-token`; `doctor` and
   `config show-effective`. Tests: `tests/unit/telemetry/metrics.test.ts`,
   `tests/contract/metrics-catalogue.test.ts` (pinned catalogue, manual in step),
   `tests/integration-mock/metrics-http.test.ts` (authentication, throttling, counters
   after real calls, a scrape free of the setup's identifiers). Docs:
   [monitoring.md](monitoring.md#metrics), configuration, networking, Compose example.
   **Open:** a run against a real Prometheus server. The scrape configuration and the
   example queries are unverified; a Prometheus container could not be started from this
   session.
2. ✅ **Admin MFA** (2026-11-16, [ADR 0026](adr/0026-admin-two-step-sign-in.md);
   spec §7.2): TOTP on `node:crypto` checked against the RFC 4226 and RFC 6238 vectors
   (`packages/admin-api/src/totp.ts`); the key encrypted as a secret record, ten hashed
   one-time recovery codes, codes that work once (`mfa.ts`, storage migration 11); the
   code in the sign-in form and on every approval; `UNIFI_MCP_ADMIN_REQUIRE_MFA`; an
   Account page; `admin enable-mfa`, `admin new-recovery-codes`, `admin reset-mfa`;
   `admin list` and `doctor`. Setting it up or removing it is a host action and ends the
   account's sessions. Tests: `tests/unit/admin-api/totp.test.ts`, `mfa.test.ts`,
   `tests/integration-mock/admin-http.test.ts` (two-step sign-in), `tests/unit/cli/`;
   5 mutation checks. Docs: [administration.md](administration.md#two-step-sign-in),
   configuration, security, troubleshooting.
   Not done, by decision in the ADR: a QR code at setup (the key is typed in), and setup
   from the web interface. **Not verified:** a sign-in with a real authenticator app;
   the codes are checked against the RFC vectors only.
3. **Admin interface pages** (spec §13.1 items 2, 3, 4, 6, 7;
   [ADR 0027](adr/0027-admin-pages-for-consoles-clients-policy.md)).
   - ✅ **Read-only pages, audit search and export** (2026-11-16): consoles, clients with
     their effective permissions (the client's own tool list), policy, settings and
     maintenance; audit filters by actor id and time; CSV (formula-safe) and JSON export,
     audited. View models without any field for a secret
     (`packages/mcp-server/src/admin-views.ts`, `packages/admin-ui/src/pages-manage.ts`).
     Tests in `tests/integration-mock/admin-http.test.ts`.
   - ✅ **Changes from the web interface** (2026-11-16, ADR 0027 §3): off unless
     `UNIFI_MCP_ADMIN_MANAGEMENT=true`. Consoles (add, details, TLS trust, credential,
     port, policy, connection check, removal), clients (create with the token shown once,
     policy, rotate, revoke, remove), runtime mode and global policy; policies edited as
     JSON with a preview of each client's gained and lost operations. Every change calls
     the CLI's store method as `admin:<username>`
     (`packages/mcp-server/src/admin-actions.ts`) and needs a password check no older
     than five minutes. Version declarations, administrators, maintenance and the hard
     lock stay on the host. Tests in `tests/integration-mock/admin-http.test.ts`; 4
     mutation checks. Docs: [administration.md](administration.md#changes-from-the-web-interface).
     **Not verified:** the pages in a real browser. They are tested as HTTP requests and
     HTML text; nobody has clicked through them yet.
4. ✅ **Networking** (2026-11-16, [ADR 0028](adr/0028-compose-examples-and-container-tests.md);
   spec §9, §7.3): `deploy/compose.dual.yml` (ipvlan on two host interfaces, MCP bound to
   the client side, admin and metrics to the management side, forwarding off, console
   addresses required, no published ports), `deploy/dual.env.example`,
   `deploy/compose.tls.yml`, `deploy/example-reverse-proxy.md`. Container tests
   (`npm run test:containers`, `tests/container-network/`, 12 tests, 4 mutation checks)
   run the three shipped Compose files with the image built from the tree; static checks
   of all three in `tests/contract/packaging.test.ts`; a CI job. Docs:
   [networking.md](networking.md#two-networks) with a diagram and the verification
   commands.
   **Not verified:** ipvlan on two physical interfaces, IPv6, the host's own forwarding
   and firewall, the nginx illustration.
5. ✅ **TLS trust review** (2026-11-16, [ADR 0012](adr/0012-unifi-transport-egress-and-console-registry.md),
   review section; spec §4.4, §17): verify by default and the per-console override were
   in place. Added: a warning at every start, the `console_tls` health check (degraded,
   never critical), a notice on approval requests for such a console, a warning from the
   bootstrap commands, and tests that Node.js's `NODE_TLS_REJECT_UNAUTHORIZED=0` does not
   reach console connections; the stdio bridge refuses to start with it over HTTPS.
   Tests: `tests/integration-mock/tls-override.test.ts`, `tests/unit/unifi-api/`,
   `tests/unit/stdio-bridge/config.test.ts`. Docs: security, monitoring, troubleshooting.
6. ✅ **Backup and restore drills** (2026-11-16, [ADR 0007](adr/0007-storage-encryption-migrations-backups.md),
   additions; spec §8, §17): the procedures of [backup-restore.md](backup-restore.md) run
   as drills. Through the CLI (`tests/integration-mock/backup-restore-drill.test.ts`): a
   console credential, a client token and an administrator's TOTP key survive backup,
   loss and restore, and a key rotation; damaged and foreign backups are refused. On the
   image (`tests/container-network/drill.test.ts`): backup while running, offline
   operations refused until stopped, restore by a one-off container, `SIGKILL`, a
   corrupted database (`DATABASE_CORRUPT`, then repaired by restore), rotation with the
   old key refused (`MASTER_KEY_MISMATCH`). Retention of automatic backups, open since
   Phase 1: `db backups`, `db prune-backups --keep <n>`, a `doctor` line. Found and
   fixed: a second restore within one second replaced the first set-aside database.
   Not drilled on the image: an upgrade across a schema migration (covered by unit tests
   with synthetic migrations; there is no older released image to upgrade from).
7. ✅ **Performance and queue tests** (2026-11-16, [ADR 0010](adr/0010-operation-registry-and-dispatcher.md),
   "Configuration and load tests"; spec §10, §17): `tests/performance/` runs the
   dispatcher under hundreds of simultaneous requests (caps reached and never passed,
   bounded queues, fairness, deadlines, rates, exactly-once writes, unknown outcomes,
   cancellation) and the whole service over HTTP with its shipped limits (200 reads from
   8 clients, all answered, metrics and audit adding up). Part of `npm run check`.
   Also done here, open since Phase 1 step 4: the limits are deployment settings
   (`UNIFI_MCP_RATE_*`, `UNIFI_MCP_CONCURRENCY_*`, `UNIFI_MCP_QUEUE_*`,
   [configuration.md](configuration.md#limits)). One observation of throughput on the
   development machine is in the ADR (about 500 audited reads per second); it is not a
   benchmark, and nothing was measured against a real console.
8. ✅ **Supply chain and CI** (2026-11-16, [ADR 0029](adr/0029-supply-chain-and-release.md);
   spec §14): a secret, pin and address scanner (`scripts/lib/secret-scan.ts`) over the
   tracked files in `npm run check` and over the whole history in `npm run scan:secrets`
   (clean; a fix after the step's commit made the scanner pass its own scan, see the
   ADR); static release checks (`npm run release:verify`);
   SBOM in CycloneDX and SPDX (`npm run sbom`, 17 production components); `npm audit`
   (0 vulnerabilities) and `npm audit signatures`; CI jobs for all of these, and the
   container tests and image smoke test on amd64 and arm64 runners; `release.yml`, which
   verifies and tests a version tag and publishes nothing (GHCR jobs removed by the
   owner's decision, see above); Dependabot;
   issue templates. No third-party action added. Docs: [release.md](release.md).
   **Not done, recorded in the ADR:** container vulnerability scanning and image signing
   (they need a scanner or signer the owner chooses), and a general-purpose secret
   scanner before publication. **First run on GitHub** (2026-11-16): both `containers`
   jobs failed at `docker compose up --wait` (helper containers with a disabled health
   check, which the runners' Compose refuses); fixed in 224b0a8, after which all seven
   jobs passed ([ADR 0029](adr/0029-supply-chain-and-release.md)). `release.yml` and
   publishing have not run.
9. **Manual completeness** (spec §18): `development.md` (contributor workflow and the
   adapter guide), `release.md`, `client-codex.md` (needs the owner's trial of Codex), and
   every page checked against the commands and the interface.
   - ✅ **Names checked against the code** (2026-11-16): `tests/contract/doc-interface.test.ts`
     checks that every variable the service, CLI and bridge read is documented, that every
     `UNIFI_MCP_*` name in the manual, `.env.example`, the Dockerfile and the Compose files
     is read by the code or is a Compose variable, and that every tool the manual names
     exists and the client guide lists them all (5 mutation checks). With
     `doc-commands.test.ts` and `doc-links.test.ts`, the commands, links, variables and
     tools of the manual are now checked on every `npm run check`. Found and fixed:
     `.env.example` set `UNIFI_MCP_ONLINE_CHECKS_ENABLED`, which nothing reads, and
     lacked the Phase 5 settings; `UNIFI_MCP_API_SPECS_DIR` was undocumented; the client
     guide listed only the Network named tools; status notes on seven pages still
     described Phase 5 work as future, and `approval-workflow.md` said MFA was to come;
     the index was a table by phase and now groups pages by task.
   - ✅ **`development.md`** (2026-11-16; spec §18 item 13): setup, commands, layout, what
     may be implemented, adding an operation step by step (the adapter guide), new
     contract revisions and applications, the test folders and synthetic consoles,
     documentation and commits. Linked from the index, `README.md` and `CONTRIBUTING.md`;
     the README's repository map no longer calls the adapters skeletons.
   - ✅ **Emergency stop** (2026-11-16; spec §18 item 12, "emergency read-only
     response"): [security.md](security.md#stopping-writes-in-an-emergency), linked from
     troubleshooting and the index: runtime mode `read_only`, revoking the client, the
     hard lock across restarts, replacing a console key, the audit trail, a compromised
     host. New test in `tests/integration-mock/cli-beside-service.test.ts`: the CLI
     switches a running service to read-only; the next write is refused, the resume tool
     is withdrawn, reads go on, and an approval given before the stop stays invalid after
     writes are switched on again (1 mutation check: the runtime-mode gate disabled).
   - Spec §18 coverage, checked item by item: 1 quickstart and installation; 2 security
     and threat model; 3 the application pages and the quickstart (keys, their scope,
     rotation with `console set-credential`); 4 configuration and administration; 5
     networking; 6 administration; 7 the two client guides, **Codex open**; 8 the generic
     client guide and approval workflow; 9 the application pages; 10 events; 11
     monitoring and troubleshooting; 12 backup and restore, installation (upgrades),
     security (emergency stop); 13 development; 14 release and `SECURITY.md`.
   - **Open:** `client-codex.md`, waiting for the owner's trial of Codex 0.161.0 (the
     guide must be checked against the release, spec §18); a click-through of the admin
     pages in a browser.
10. ✅ **ARM64 on a native runner** (2026-11-16; spec §14, §17;
    [ADR 0017](adr/0017-container-image-and-compose.md)): on GitHub's `ubuntu-24.04-arm`
    the image builds natively, starts read-only and healthy, passes `doctor`, stops
    cleanly, and passes the 17 container tests, as on amd64. Not run on arm64: the unit
    and integration suite (`npm run check` runs on amd64 only), and any arm64 machine of
    the project's own.
11. **Gate review** (2026-11-16): every §17 item mapped to its evidence, below. Two
    items had no direct test and got one: two consoles behind one service
    (`tests/integration-mock/multi-console.test.ts`, 2 mutation checks: the console
    permission check and routing to the named console), and health and shutdown while a
    console is unavailable (`tests/integration-mock/console-unavailable.test.ts`, 1
    mutation check: connections left open at shutdown). The gate is **not passed**: the
    open items are listed under it.

### Spec §17 review (2026-11-16)

✅ met, with the evidence named; ◐ partly met, with what is missing. Local runs, and
since 2026-11-16 also `check.yml` on GitHub (all seven jobs, amd64 and arm64).

Functional:

| §17 item                                                                                        |     | Evidence                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two or more consoles, console and site targeting                                                | ✅  | `tests/integration-mock/multi-console.test.ts` (each request reaches only the named console with its own key; a client reaches only its consoles and sites; a refusal sends nothing); `tests/unit/policy/engine.test.ts`                                                                  |
| stdio and Streamable HTTP; tested with Claude Code, Codex and a generic client                  | ◐   | `tests/integration-mock/mcp-http.test.ts`, `stdio-bridge.test.ts` with the MCP SDK v2 client; Claude Code 2.1.322 connected over both ([client-claude-code.md](client-claude-code.md)). **Open:** Codex (the owner's trial); tool use inside a Claude Code session; no MCP Inspector run. |
| 2025-era and 2026-era clients                                                                   | ✅  | `tests/integration-mock/mcp-http.test.ts` (both modes), `stdio-bridge.test.ts`, `tests/contract/mcp-sdk-v2-eras.test.ts`                                                                                                                                                                  |
| Every documented operation in the coverage matrix                                               | ✅  | `tests/contract/api-coverage-matrix.test.ts`, `npm run api:reconcile`; [api-coverage](api-coverage/README.md) lists every operation with its status or reason                                                                                                                             |
| Every operation has schemas, version range, permission, risk, sensitivity, timeout, retry class | ✅  | The registry refuses a descriptor without them (`packages/core/src/registry.ts`; `tests/unit/core/primitives.test.ts`); the review tables in `tests/contract/*-security-review.test.ts`; the generated-schema tests                                                                       |
| No cloud endpoint                                                                               | ✅  | `tests/contract/module-endpoints.test.ts` (local base URLs equal `provenance.json`), `tests/security/unifi-transport-gates.test.ts`, `dispatcher-gates.test.ts` (no URL can be smuggled in)                                                                                               |
| Events only through documented APIs; failures visible; safe recovery                            | ✅  | `tests/contract/protect-streams.test.ts`, `access-streams.test.ts`; `tests/integration-mock/events.test.ts`, `protect-events.test.ts`, `access-events.test.ts`; feed state in the logs, a resource read and metrics. Access only against a synthetic API.                                 |

Security:

| §17 item                                                                              |     | Evidence                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The hard lock blocks generic, named, resumed and queued writes                        | ✅  | `tests/security/policy-invariants.test.ts` (every write variant), `tests/integration-mock/mcp-http.test.ts` (every path; write tools hidden), `tests/security/approval-gates.test.ts` (approved actions denied); evaluation at enqueue, dispatch and resume (`dispatcher-gates.test.ts`) |
| A read-only client sees no write tool and cannot guess one                            | ✅  | `tests/integration-mock/mcp-http.test.ts` (tool lists per token; a hidden operation is `unknown_operation`)                                                                                                                                                                              |
| Isolated scopes and audit identities; revocation                                      | ✅  | `tests/integration-mock/mcp-http.test.ts`, `cli-beside-service.test.ts` (revoke, rotate, disable close open responses), `stdio-bridge.test.ts`, `tests/unit/mcp-server/clients.test.ts`                                                                                                  |
| Sensitive data minimised; credentials never returned                                  | ✅  | The adapter read tests with credential sentinels (`network-reads`, `protect-reads`, `access-reads`), sensitive grants, `tests/security/telemetry-redaction.test.ts`, the admin pages (`admin-http.test.ts`)                                                                              |
| Human approval independent of the agent                                               | ✅  | `tests/security/approval-gates.test.ts`, `tests/integration-mock/cli-beside-service.test.ts` (terminal and confirmation), `admin-http.test.ts` (password, and code, again)                                                                                                               |
| Approval bound, expiring, single-use; resumption re-checks                            | ✅  | `tests/security/approval-gates.test.ts` (reuse, double resume, expiry, altered arguments, wrong client, policy change)                                                                                                                                                                   |
| No arbitrary destination, path, header or method; no SSRF                             | ✅  | `tests/security/dispatcher-gates.test.ts`, `unifi-transport-gates.test.ts`, the egress checks in `tests/unit/unifi-api/consoles.test.ts` and `executor.test.ts`; `tests/container-network/dual-network.test.ts` (no proxy or tunnel)                                                     |
| No plaintext remote tokens; verified TLS by default; explicit per-console override    | ✅  | `tests/unit/mcp-server/clients.test.ts` (plaintext on a non-loopback bind refused), `stdio-bridge.test.ts`, `tests/integration-mock/tls-override.test.ts`, `unifi-transport-gates.test.ts`                                                                                               |
| Separate admin authentication, optional MFA, CSRF, no default credentials             | ✅  | `tests/integration-mock/admin-http.test.ts`, `tests/unit/admin-api/`; the first administrator is created on the host only (`admins.test.ts`). **Not verified:** a real authenticator app; the pages in a browser.                                                                        |
| Master key outside the database; fails closed; secrets out of repository, logs, audit | ✅  | `tests/security/storage-master-key.test.ts`, `telemetry-redaction.test.ts`, `tests/contract/release-readiness.test.ts` and `npm run scan:secrets` (tree and history clean)                                                                                                               |
| Two networks: no routing or forwarding, services bound to their interface             | ◐   | `tests/container-network/dual-network.test.ts` on Docker bridge networks. **Not verified:** ipvlan on two physical interfaces, IPv6 ([networking.md](networking.md)).                                                                                                                    |

Reliability and operations:

| §17 item                                                              |     | Evidence                                                                                                                                                                                                                    |
| --------------------------------------------------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Limits, queue caps, safe retries, unknown outcomes are deterministic  | ✅  | `tests/performance/`, `tests/unit/core/dispatcher.test.ts`, `primitives.test.ts`                                                                                                                                            |
| Restart, migration, key rotation, backup and restore tested           | ✅  | `tests/integration-mock/backup-restore-drill.test.ts`, `tests/container-network/drill.test.ts`, `tests/unit/storage/`. Not drilled on the image: an upgrade across a migration (no older image exists).                     |
| Logs and audit redacted and correlatable; metrics without identifiers | ✅  | `tests/security/telemetry-redaction.test.ts` (correlation fields kept), `tests/integration-mock/metrics-http.test.ts` (scrape free of the setup's identifiers), `tests/contract/metrics-catalogue.test.ts`                  |
| Health and graceful shutdown with unavailable consoles                | ✅  | `tests/integration-mock/console-unavailable.test.ts`, `tests/unit/telemetry/health.test.ts`, `tls-override.test.ts`, `tests/container-network/single-host.test.ts` (SIGTERM)                                                |
| Offline operation with the internet blocked                           | ✅  | The two-network container test runs the service on Docker networks marked `internal` (no route out) and reads through MCP (`tests/container-network/compose.dual.test.yml`); the service fetches nothing (ADR 0006)         |
| AMD64 and ARM64 images build and run with the same features           | ✅  | Built natively on GitHub's `ubuntu-24.04` and `ubuntu-24.04-arm` runners; on both, the image smoke test (healthy, `doctor`, clean stop) and the 17 container tests pass. The unit and integration suite runs on amd64 only. |
| Compose examples runnable and secure by default                       | ✅  | `npm run test:containers` runs all three shipped Compose files; `tests/contract/packaging.test.ts`                                                                                                                          |
| The manual matches the commands and has passed a user walkthrough     | ◐   | Commands, links, variables and tools checked on every `npm run check` (`doc-commands`, `doc-links`, `doc-interface`). **Open:** a walkthrough by a user; the Codex guide.                                                   |

### Gate (spec §16)

- [ ] All §17 invariants pass; public-repo secret scan clean. Every security item is met
      except the two-network check on physical interfaces. The project's own scan of the
      tree and history is clean; a general-purpose scanner has not been run (ADR 0029).
- [x] AMD64 and ARM64 images build and boot; single- and dual-network modes tested.
      Both architectures on GitHub's native runners, with both network modes on Docker
      networks (2026-11-16). Two physical interfaces: not verified (see the security
      review).
- [ ] TLS pinning/CA, admin MFA, Prometheus metrics, backup/restore drills, SBOM, optional
      GHCR workflow. All implemented and tested, except the GHCR workflow, which the owner
      decided against (images go to the owner's own registry). Not verified: a real
      Prometheus server, a real authenticator app.
- [ ] Manual matches actual commands and UI. Checked mechanically; open: a user
      walkthrough, a browser click-through of the admin pages, and the Codex guide.
