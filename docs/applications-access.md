# UniFi Access

> **Status: Phase 4, in progress.** All 39 Access reads, 58 writes and the notification
> WebSocket are available and tested against a synthetic Access API. Access has not been
> tested against a real console yet, and the contract is a PDF transcribed by this project
> ([Limitations](#limitations)). A live read-only test is ready for an installed Access
> ([Testing against a real console](#testing-against-a-real-console)). What is carried
> forward: [phase-checklist.md](phase-checklist.md#phase-4--access-and-other-documented-modules).

The service uses the **official local** UniFi Access API on each console,
`https://<console>:12445/api/v1/developer/…`, with the API token you stored for the
`access` module ([ADR 0023](adr/0023-access-adapter.md)). Ubiquiti publishes this API only
as a PDF. Its request and response schemas are this project's transcription of that PDF,
checked against its text but not against a console
([ADR 0022](adr/0022-access-contract-transcription.md)).

## Supported versions

Access does not report its version through its API. **An administrator declares it**,
and the service labels it "declared, not observed" wherever it is used
([ADR 0021](adr/0021-access-contract-version-evidence.md) §5).

| Declared Access version                      | Result                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| From an operation's stated minimum, ≤ 4.2.16 | Supported. Each operation has its own minimum (1.9.1 for most, up to 4.0.10), as the PDF states. |
| Above 4.2.16 (for example 4.3.x)             | Refused as `operation_unsupported`. The PDF covers releases up to 4.2.16.                        |
| Not declared, or the declaration expired     | Refused as `version_unknown`, with a message saying an administrator must declare it.            |

Some arguments need a later version than their operation, for example `expand[]` on
`access.visitors.list` (1.22.16). A call that uses one on an older declared version is
refused before anything is sent, and the message names the argument and the version.

A declaration counts for **30 days**. Declare the version again after every Access update
and before it expires; `unifi-mcp doctor` warns 7 days before. Every declaration is
audited, and changing it invalidates pending approvals.

## Getting started

1. In UniFi Access, create an API token (Settings > General > Advanced > API Token) with
   the permission scopes the reads need (`view:user`, `view:space`, …). The token is shown
   once. Store it for the `access` module:
   `unifi-mcp console set-credential <alias> --module access --key-file <file>`.
2. Pin the Access certificate. Access serves its own self-signed certificate on port
   12445, different from the console's. `unifi-mcp console check <alias> --module access`
   shows its pin; store it beside the console's own:
   `unifi-mcp console set-tls <alias> --tls pinned --pin sha256/<console> --pin sha256/<access>`.
3. Enable the module, read-only:
   `unifi-mcp console enable-module <alias> --module access`. If your Access listens on
   another port (a Ubiquiti help article names 12455), add `--port <n>`.
4. Declare the installed Access version:
   `unifi-mcp console declare-version <alias> --module access --version <x.y.z>`.
5. Give a client the reads it needs, for example
   `unifi-mcp client create <id> --console <alias> --allow 'access.spaces.read'`.

## Reads

Every read is low risk and needs only the matching grant, for example
`access.spaces.read` (or `access.*.read` for all). Access has no sites: every operation is
aimed at a console. Lists that the PDF documents as paged return `pagination` with
`pageNum`, `pageSize`, `total` and, while more remain, `nextPageNum`.

| Operations                                                                                    | Named tool                             | What they return                                                          |
| --------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------- |
| `access.spaces.list_doors`, `access.spaces.get_door`                                          | `access_list_doors`, `access_get_door` | Doors: floor, lock state, door-position state, whether a hub can open it. |
| `access.spaces.get_topology`, `list_door_groups`, `get_door_group`                            |                                        | Buildings, floors, doors and door groups.                                 |
| `access.spaces.get_lock_rule`, `get_emergency_status`                                         |                                        | A door's temporary lock rule; lockdown or evacuation of all doors.        |
| `access.devices.list`, `get_access_methods`                                                   |                                        | Hubs, readers and intercoms; the access methods a reader accepts.         |
| `access.policies.*` (6)                                                                       |                                        | Access policies, schedules and holiday groups.                            |
| `access.user_groups.list`, `get`, `list_access_policies`; `access.users.list_access_policies` |                                        | User groups, and the policies of a user or group.                         |
| `access.identity.*` (3)                                                                       |                                        | UniFi Identity resources (Wi-Fi, VPN, EV stations) and their assignments. |
| `access.webhooks.list_endpoints`                                                              |                                        | Webhook endpoints and their events. **Never their secrets or headers.**   |
| `access.users.*` (3), `access.user_groups.list_users`, `list_all_users`                       |                                        | Users. **Sensitive** (below).                                             |
| `access.visitors.list`, `get`                                                                 |                                        | Visitors. **Sensitive.**                                                  |
| `access.credentials.*` (7)                                                                    |                                        | NFC cards, card enrollment and Touch Passes. **Sensitive.**               |
| `access.logs.list`, `get_resource`                                                            |                                        | System logs and the recordings they refer to. **Sensitive, bounded.**     |

### Sensitive reads

| Grant                          | Needed for                                                                  |
| ------------------------------ | --------------------------------------------------------------------------- |
| `personal_identifier`          | users, visitors, user group members, NFC cards, Touch Passes, system logs   |
| `biometric_or_access_identity` | users, visitors, user group members, NFC cards and enrollment, Touch Passes |
| `access_log`                   | system logs and log resources                                               |
| `recording`                    | log resources (paths of video recordings and thumbnails)                    |

Without a grant the read is refused (`sensitive_scope_missing`) and nothing is sent.

`access.logs.list` reads one topic in a window of **at most 31 days** (`body.since` and
`body.until`, both required) and **at most 100 entries** a page (`page_size`), as spec §6.4
requires for access histories.

## Writes

Access controls physical doors. No write can run until every gate allows it
([security.md](security.md#making-writes-possible)): the hard lock is off, the runtime mode
is `read_write`, the console's `access` module is `read_write`, the version is declared,
and the client has a write grant. Grants are per category:

| Grant                      | Covers                                                                         |
| -------------------------- | ------------------------------------------------------------------------------ |
| `access.doors.write`       | Remote unlock, temporary lock rules, lockdown and evacuation.                  |
| `access.spaces.write`      | Door groups only. **It does not open doors.**                                  |
| `access.users.write`       | Users, their credentials (NFC cards, PINs, plates, Touch Passes) and policies. |
| `access.user_groups.write` | User groups, their members and policies.                                       |
| `access.visitors.write`    | Visitors and their credentials.                                                |
| `access.policies.write`    | Access policies, schedules and holiday groups.                                 |
| `access.credentials.write` | NFC card enrollment, cards, Touch Passes.                                      |
| `access.identity.write`    | UniFi Identity invitations and Wi-Fi, VPN and EV-station assignments.          |
| `access.devices.write`     | Ringing a doorbell.                                                            |
| `access.webhooks.write`    | Webhook endpoints.                                                             |
| `access.api_server.write`  | Removing the API server's uploaded certificate.                                |

- **High risk (51 writes): human approval first.** Every write that can open, lock or ring a
  door, or change who may open which door, when, or with what credential, is high risk
  whatever its HTTP method (spec §6.3). So is every deletion, anything that sends data or
  invitations away from the console, buying Touch Passes, and the certificate removal. The
  call returns `approval_required`; nothing is sent until a human approves on the host or
  in the admin interface, and the same client then calls `unifi_resume_approved`
  ([approval-workflow.md](approval-workflow.md)). Approvers see the declared-version notice
  and, for many writes, a caution that names the consequence (for example "This unlocks a
  physical door or moves a gate").
- **Medium risk (7 writes)** run once the grants allow them. They change nobody's access by
  themselves: creating an access policy, schedule, holiday group, door group or empty user
  group (assigning or referencing them is high risk), renaming an NFC card, and ending a
  card enrollment session.
- **Off by default (7 writes)**: they must be listed in the global policy's
  `enabledOperations` ([administration.md](administration.md)) before any client can use
  them, and still need approval.

| Off by default                                                       | Why                                                                                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `access.users.assign_pin`, `access.visitors.assign_pin`              | The client chooses the PIN, so it knows it, and the approver cannot see it.                                             |
| `access.doors.set_emergency`                                         | Lockdown or evacuation acts on every door at once.                                                                      |
| `access.webhooks.create_endpoint`, `access.webhooks.update_endpoint` | The console then sends events, including who opened which door, to any address, outside this service's egress controls. |
| `access.credentials.purchase_touch_passes`                           | It charges the payment method configured in Access.                                                                     |
| `access.api_server.delete_certificate`                               | Access returns to a self-generated certificate, and the service cannot reach it until you pin that one.                 |

Other rules:

- The Access API token needs the matching `edit:` scope for each write (for example
  `edit:space` for the unlock, `edit:user` for users);
  [api-coverage.json](api-coverage/api-coverage.json) lists each operation's
  `vendorPermission`. The service's grants and approvals apply on top of the token's
  scopes.
- **The remote unlock names no actor.** `access.doors.unlock` takes the door `id`, and
  optionally `reader_id`, `entry_method` and `control_cmd` (gates, Access 4.2.16). It does
  not accept the PDF's `actor_id` and `actor_name`: the console records them as the person
  who unlocked the door, and a model must not choose that name. The request is sent
  without a body.
- **PINs** in requests are sent to the console, but never logged, audited, shown to
  approvers or returned. An approver sees `[REDACTED]` in their place, and also for NFC
  card tokens.
- Writes that take a body get it as one `body` argument, for example
  `{ "id": "…", "body": { "name": "Front door" } }`. `unifi_describe_operation` shows the
  schema.
- Pass an `idempotencyKey` to make a retry safe. A console refusal (any result code other
  than `SUCCESS`) is reported as failed and never retried. A broken connection, a success
  status without a result code, or `CODE_SYSTEM_ERROR` after sending returns
  `outcome_unknown` and is never retried automatically: check the console before trying
  again.
- None of these writes has a concurrency precondition in the contract. An approved write
  applies the approved arguments to whatever the console holds at that moment.

| Operations                                                                                                                             | Risk                     | What they do                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------- |
| `access.doors.unlock`                                                                                                                  | high                     | Unlock a door, or open, close or stop a gate.                                                 |
| `access.doors.set_lock_rule`                                                                                                           | high                     | Keep a door locked or unlocked, unlock it for a while, lock it early or now, or end the rule. |
| `access.doors.set_emergency`                                                                                                           | high, **off by default** | Lockdown (all doors locked) or evacuation (all doors unlocked), on or off.                    |
| `access.spaces.create_door_group`; `update_door_group`, `delete_door_group`                                                            | medium; high             | Door groups.                                                                                  |
| `access.devices.ring_doorbell`                                                                                                         | high                     | Ring a reader's doorbell, or cancel the ringing.                                              |
| `access.users.create`, `update`, `delete`                                                                                              | high                     | Users, including their status (active or deactivated). **Sensitive.**                         |
| `access.users.assign_access_policies`                                                                                                  | high                     | Which policies a user holds.                                                                  |
| `access.users.assign_nfc_card`, `unassign_nfc_card`, `unassign_pin`, `assign_license_plates`, `unassign_license_plate`                 | high                     | A user's credentials. **Sensitive.**                                                          |
| `access.users.assign_pin`                                                                                                              | high, **off by default** | Set a user's PIN.                                                                             |
| `access.users.assign_touch_pass`, `unassign_touch_pass`, `assign_touch_passes`                                                         | high                     | Touch Passes of one or several users. **Sensitive.**                                          |
| `access.user_groups.create`; `update`, `delete`, `add_users`, `remove_users`, `assign_access_policies`                                 | medium; high             | User groups, their members and policies.                                                      |
| `access.identity.send_invitations`, `assign_user_resources`, `assign_group_resources`                                                  | high                     | UniFi Identity invitations (by e-mail); Wi-Fi, VPN and EV-station assignments.                |
| `access.visitors.create`, `update`, `delete`                                                                                           | high                     | Visitors, their visit window, doors and weekly times. **Sensitive.**                          |
| `access.visitors.assign_nfc_card`, `unassign_nfc_card`, `unassign_pin`, `assign_qr_code`, `unassign_qr_code`, `unassign_license_plate` | high                     | A visitor's credentials. The QR code itself is not returned. **Sensitive.**                   |
| `access.visitors.assign_pin`                                                                                                           | high, **off by default** | Set a visitor's PIN.                                                                          |
| `access.policies.create`, `create_schedule`, `create_holiday_group`                                                                    | medium                   | New policies, schedules and holiday groups, used by nobody yet.                               |
| `access.policies.update`, `delete`, `update_schedule`, `delete_schedule`, `update_holiday_group`, `delete_holiday_group`               | high                     | Change or delete them, for everyone who holds or uses them.                                   |
| `access.credentials.start_nfc_enrollment`                                                                                              | high                     | Put a reader into card enrollment; returns the session to read the card from. **Sensitive.**  |
| `access.credentials.cancel_nfc_enrollment`, `update_nfc_card`                                                                          | medium                   | End an enrollment session; rename a card.                                                     |
| `access.credentials.delete_nfc_card`, `update_touch_pass`                                                                              | high                     | Delete a card; rename, suspend or reactivate a Touch Pass. **Sensitive.**                     |
| `access.credentials.purchase_touch_passes`                                                                                             | high, **off by default** | Buy Touch Passes.                                                                             |
| `access.webhooks.create_endpoint`, `update_endpoint`                                                                                   | high, **off by default** | Webhook endpoints. Their secret is never returned.                                            |
| `access.webhooks.delete_endpoint`                                                                                                      | high                     | Delete a webhook endpoint.                                                                    |
| `access.api_server.delete_certificate`                                                                                                 | high, **off by default** | Remove the API server's uploaded certificate.                                                 |

Writes marked **Sensitive** need the same grants as the matching reads
([Sensitive reads](#sensitive-reads)): `personal_identifier` for names and contact details,
`biometric_or_access_identity` for credentials.

## Notifications

Access documents one WebSocket (§11.1), offered as the event resource
`unifi://consoles/<consoleId>/access/notifications` ([events.md](events.md)). It needs
`access.notifications.read` (the API token needs `view:device`) and a declared version
from 1.20.11.

| Event (as Access names it)         | Shown as          | Needs, besides the stream's permission          | Contains                                                                                        |
| ---------------------------------- | ----------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `access.remote_view`               | `doorbell_ring`   | —                                               | A doorbell call: door, reader, floor, request ID, the IDs of the door guards.                   |
| `access.remote_view.change`        | `doorbell_status` | —                                               | How the call ended (reason code: timed out, declined, unlocked, cancelled, answered elsewhere). |
| `access.data.device.remote_unlock` | `remote_unlock`   | `access.spaces.read` and the `access_log` grant | A door unlocked remotely by an administrator: the door's location record.                       |

- A doorbell call's `token` is removed: next to the call's `channel` it reads as the
  credential for answering the call (the PDF does not say). Credential fields are removed
  as from reads.
- Events not in this table, from a newer Access, are never shown. Access's §11.2 webhook
  events (every door unlock, door position, emergency, schedules, visitors) go to webhook
  receivers only.

## Credentials are never returned

- A user's or visitor's `pin_code.token`, the hash of their PIN: removed. An empty
  `pin_code` still shows that a PIN is assigned.
- A webhook endpoint's `secret` and its forwarded `headers`: removed, also from the
  results of creating or changing an endpoint, so no MCP client learns a receiver's
  signing secret.
- Operations whose result is itself a credential are not offered: the PIN generator and
  the visitor QR code download ([Not offered](#not-offered)).

NFC card tokens are returned (they address cards in the API and are not the card's
secret); they need the `biometric_or_access_identity` grant.

## Testing against a real console

`npm run test:live` runs every Access read and the notification WebSocket against your
console from a source checkout. It is never part of `npm run check` or CI. Its report is
the live evidence that the Phase 4 gate asks for
([ADR 0021](adr/0021-access-contract-version-evidence.md), evidence C).

1. In UniFi Access, create a token for the test (Settings > General > Advanced > API
   Token) with only the `view:*` scopes: `view:user`, `view:visitor`, `view:policy`,
   `view:space`, `view:device`, `view:credential`, `view:system_log` and `view:webhook`.
   Save it in a file only you can read.
2. Get the pin of the certificate on the Access port, which is not the console's own
   certificate on 443: `unifi-mcp console check <alias> --module access` shows it, or

   ```sh
   openssl s_client -connect <console address>:12445 </dev/null 2>/dev/null \
     | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der \
     | openssl dgst -sha256 -binary | base64
   ```

   prints it; put `sha256/` in front. Run either from a machine you trust on the
   console's network.

3. Run the test with the version that UniFi Access shows:

   ```sh
   UNIFI_LIVE_HOST=<console address> \
   UNIFI_LIVE_ACCESS_TOKEN_FILE=<file with the token> \
   UNIFI_LIVE_ACCESS_TLS_PIN=sha256/… \
   UNIFI_LIVE_ACCESS_VERSION=<x.y.z> \
   UNIFI_LIVE_ACCESS_REPORT=docs/api-coverage/live/access-2026-03-23.json \
   npm run test:live -- tests/integration-live-readonly/access.test.ts
   ```

   Set `UNIFI_LIVE_ACCESS_PORT` if Access does not listen on 12445.

What the test does:

- Only the reads are registered, the hard lock is on and the client can only read. A guard
  refuses anything that is not a GET, except the system-log query, the one read the PDF
  documents as a POST (§9.2).
- Access reports no version, so the test declares the one you give. It runs each read from
  its stated minimum, **without the 4.2.16 upper bound**: the run is the evidence for a
  newer version, so it has to reach one. The report says whether your version is inside
  the bound. The service itself still refuses versions above 4.2.16.
- Each list is followed by a read of its first item. A list without items is reported as
  `ok (empty)` and its item read is skipped; the coverage matrix counts neither as
  validated. The NFC enrollment read is always skipped: only a write starts a session.
- System logs: one page of at most 10 entries of each of the six topics, from the last 30
  days, then one log resource if an entry names one.
- It listens to the notification WebSocket for 60 seconds
  (`UNIFI_LIVE_ACCESS_LISTEN_SECONDS` sets 0 to 600; 0 leaves it out). If you have a
  doorbell, ring it then, or unlock a door remotely. Each message is checked against its
  contract schema and classified as the service would, then dropped. A window without
  messages is reported as skipped.
- Last, it repeats one read with a random token as a control (one failed sign-in on
  Access). The test fails if Access accepts that token.
- A failure names its cause, for example `tls_pin_mismatch` or `upstream_unauthorized`,
  with the HTTP status and the Access result code in `detail`. For a response that does
  not match the contract, it names the fields and the kind of mismatch, never their values.

The report holds operation ids and outcomes, the version you declared and whether it is
inside the bound, the port (12445, 12455 or `custom`), the outcome of each log topic,
notification counts by documented event name, and the outcome of the random token. It
holds no names, ids, e-mail addresses or data. Read it before you commit it.

The test was dry-run against the synthetic Access API
(`tests/fixtures/serve-access-console.ts`), including broken answers, a wrong pin and a
wrong token.

## Limitations

- **Not tested on a real Access console yet.** The schemas follow this project's transcription
  of the PDF; where the PDF disagrees with itself, the transcription records the choice
  ([ADR 0022](adr/0022-access-contract-transcription.md), Evidence). A real console may
  answer differently: a response that does not match is refused as
  `upstream_contract_mismatch`.
- **Some fields are not returned:** a user's `touch_pass` (the PDF types it as a list but
  shows one object; read Touch Passes through `access.credentials.*`), Touch Pass
  `activated_at` and `expired_at`, and `bundles` where the PDF does not document their
  items.
- **Versions above 4.2.16 are refused** until a version-labelled contract or a live run
  covers them (ADR 0021).
- How a real console reports errors through HTTP statuses is not documented; the service
  relies on the documented result codes (ADR 0023 §1).
- **Writes not tested on a console**, like the reads. In particular, the PDF does not say
  whether a new user starts with any access, what a user group inherits from its parent,
  or what deleting a policy, schedule or group in use does; the risk review assumes the
  worst case (ADR 0023 §4).
- **Notifications are not tested on a console.** The three messages follow the PDF's
  samples; a console may send other fields, which are dropped, or other events, which are
  never shown.

## Not offered

Nine of the 107 documented operations are not offered. The coverage matrix
([api-coverage/access/2026-03-23.md](api-coverage/access/2026-03-23.md)) shows each with
its reason, and `unifi-mcp api coverage` counts the refused ones as "not offered".

| Operation                                  | Decision | Why                                                                                                      |
| ------------------------------------------ | -------- | -------------------------------------------------------------------------------------------------------- |
| Generate PIN code (§6.1)                   | refused  | Its result is a new PIN, a credential no client may receive.                                             |
| Download a visitor's QR code (§6.18)       | refused  | Its result is a credential that opens doors.                                                             |
| Upload an HTTPS certificate (§12.1)        | refused  | It sends a TLS private key, which would pass through an AI client. Install certificates in UniFi Access. |
| Export system logs as CSV (§9.3)           | refused  | A bulk dump; `access.logs.list` reads the same logs in bounded pages.                                    |
| Import third-party NFC cards (§6.19)       | refused  | Creates door credentials in bulk from a file. Import cards in UniFi Access.                              |
| Upload a profile picture (§3.30)           | refused  | A person's picture, which Access may use to recognise faces (not documented).                            |
| Fetch static files (§9.5)                  | deferred | Pictures of people and recording videos from a free-form path, with no documented type or size.          |
| Assign license plates to a visitor (§4.13) | deferred | The PDF prints no field table for the body. Plates can still be removed from visitors.                   |
| Change a reader's access methods (§8.3)    | deferred | The PDF's field table and samples disagree on the body.                                                  |

"Refused" needs a new security review to change. "Deferred" waits for the evidence named,
mostly a real Access console ([ADR 0023](adr/0023-access-adapter.md) §5).
