# @commissionsight/cli

Command-line interface for the [CommissionSight](https://commissionsight.com) API
— authentication, workspace selection, and statement uploads for **any carrier,
any period, in any workspace**. A thin, faithful wrapper over
[`@commissionsight/sdk`](https://www.npmjs.com/package/@commissionsight/sdk).

Built for humans **and** for AI CLI harnesses: every command is fully
non-interactive, supports machine-readable `--json` output, and returns
deterministic exit codes.

```bash
npm install -g @commissionsight/cli
cs --version
```

Binaries: `cs` (and the alias `commissionsight`). Requires **Node ≥ 20**.

---

## Authentication

Auth is a per-account **API bearer token** issued by CommissionSight (there is no
email/password login in the API). The CLI stores it securely and verifies it.

```bash
# Token resolution precedence (highest first):
#   1. --token <t>            (discouraged — visible in shell history)
#   2. --token-file <path> / --token-stdin   (preferred for scripts)
#   3. COMMISSIONSIGHT_TOKEN env var
#   4. active context in the config file

printf '%s' "$COMMISSIONSIGHT_TOKEN" | cs auth login --token-stdin
cs auth status            # verifies via me(); exit 3 if invalid
```

Config lives at `${XDG_CONFIG_HOME:-~/.config}/commissionsight/config.json`
(dir `0700`, file `0600`). The token is never printed — `auth status` shows a
masked suffix (`…a1b2`). Manage multiple environments with `cs context *`.

---

## The three headline flows

```bash
# 1. Authenticate
printf '%s' "$COMMISSIONSIGHT_TOKEN" | cs auth login --token-stdin
cs auth status

# 2. Pick a workspace (only needed on multi-workspace accounts)
cs workspace list
cs workspace use "Main Book"

# 3. Upload a statement — any carrier, any period, any workspace
cs upload ./aetna-2026-05.xlsx --carrier aetna --period 2026-05 --wait --results --json

# 4. Bulk upload a folder (idempotent, resumable, mixed carriers/periods)
cs upload batch ./statements --workspace "Main Book" --wait --report ./ingest.json

# 5. Agent discovery — the full command/flag tree
cs schema --json
```

`cs upload batch` accepts a **directory**, a **glob**, or a **manifest**
(JSON/CSV). Filenames are matched by a default discovery pattern
(`<carrier>_<YYYY-MM>` / `<carrier>-<YYYY-MM>`); override with `--pattern`, or use
a manifest for explicit control:

```json
[{ "file": "./aetna-2026-05.xlsx", "carrier": "aetna", "period": "2026-05", "workspace": "Main", "replace": false }]
```

Each upload gets a derived idempotency key, so **re-running the same batch is
safe and resumable** — already-ingested periods are skipped.

---

## Agent / JSON output contract

- `--json` (or `CS_OUTPUT=json`) emits **only** the envelope on stdout. All logs,
  spinners, and warnings go to stderr.
- Success → exit 0, stdout:
  ```json
  { "ok": true, "data": <command result> }
  ```
- Failure → nonzero exit, stderr:
  ```json
  { "ok": false, "error": { "status": 409, "code": "period_exists", "message": "…", "body": {…} } }
  ```
- `cs schema --json` returns the entire command/flag tree so a harness can
  discover capabilities programmatically.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Unexpected/internal error (incl. failed job) |
| 2 | Usage error (bad flags/args) |
| 3 | Auth error (401/403) |
| 4 | Not found (404) |
| 5 | Conflict (409) — e.g. `period_exists` (retry with `--replace`) |
| 6 | Validation/unprocessable (400/422) |
| 7 | Rate limited (429) |
| 124 | Timeout (`--wait` exceeded `--timeout`) |

---

## Command groups

`auth` · `context` · `whoami` · `health` · `workspace` · `carrier` (+ `config`)
· `upload` (+ `batch`) · `file` · `job` · `member` · `policy` · `team` · `audit`
· `report` · `rate` · `webhook` · `billing` · `admin` · `schema` · `completion`
· `version`.

Run `cs <command> --help` for flags, or `cs schema --json` for everything.

### Notes & limitations

- **Workspace creation** requires an SDK method (`createWorkspace`) backed by a
  `POST /workspaces` endpoint. `cs workspace create` is capability-gated: it
  works as soon as a supporting SDK version is installed, and otherwise fails
  with a clear, actionable message — it never silently no-ops.
- **Report workspace scoping**: the API documents an optional `?workspaceId` on
  reports, but the installed SDK's report methods do not yet accept it, so
  `cs report *` commands omit `--workspace`. As a thin wrapper the CLI never
  bypasses the SDK; this lands when the SDK exposes the parameter.
- **Stripe payment-method / setup-intent** flows are web-app only and out of
  scope; use `cs billing get/preview/update` for billing details.

---

## License

MIT © CommissionSight
