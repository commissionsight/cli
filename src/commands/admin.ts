/**
 * Admin namespace (plan §6.12) — maps the entire `client.admin.*` surface 1:1.
 * Every call is wrapped by `adminGate`, which turns a 401/403 into exit 3 with
 * an "admin token required" message so non-admin tokens fail clearly.
 */
import type { Cmd, RunCtx } from '../types.js';
import { cover } from './registry.js';
import { loadFile } from '../lib/file.js';
import { readJsonInput } from '../lib/input.js';
import { confirmDestructive } from '../lib/confirm.js';
import { ApiError, CliError, UsageError, EXIT } from '../errors.js';
import { optStr, optBool, optNum } from '../util.js';

async function adminGate<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
      throw new CliError(
        'admin token required: this token is not authorized for admin endpoints',
        EXIT.AUTH,
      );
    }
    throw e;
  }
}

const a = (ctx: RunCtx) => ctx.client().admin;

export function adminCommands(): Cmd[] {
  registerCoverage();
  return [
    // ---- accounts -------------------------------------------------------
    {
      path: ['admin', 'account', 'list'],
      summary: 'List accounts',
      options: { status: { type: 'string', desc: 'Filter by status', choices: ['active', 'pending', 'suspended'], placeholder: '<s>' } },
      run: (ctx, p) =>
        adminGate(async () => (await a(ctx).listAccounts(optStr(p.options['status']) as 'active' | 'pending' | 'suspended' | undefined)).data),
    },
    {
      path: ['admin', 'account', 'create'],
      summary: 'Create an account',
      args: [{ name: 'name', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).createAccount(p.args[0]!)),
    },
    {
      path: ['admin', 'account', 'approve'],
      summary: 'Approve a pending account',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).approveAccount(p.args[0]!)),
    },
    {
      path: ['admin', 'account', 'provision'],
      summary: 'Provision (or re-provision) an account data store',
      args: [{ name: 'id', required: true }],
      options: { 'conn-string': { type: 'string', desc: 'Use an out-of-band DB connection string', placeholder: '<s>' } },
      run: (ctx, p) => adminGate(() => a(ctx).provisionAccount(p.args[0]!, optStr(p.options['conn-string']))),
    },
    {
      path: ['admin', 'account', 'overview'],
      summary: 'Per-account dashboard (counts + latest rollup)',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).accountOverview(p.args[0]!)),
    },
    {
      path: ['admin', 'account', 'files'],
      summary: 'List an account’s files',
      args: [{ name: 'id', required: true }],
      options: pageOpts(),
      run: (ctx, p) => adminGate(async () => (await a(ctx).accountFiles(p.args[0]!, pageParams(p.options))).data),
    },
    {
      path: ['admin', 'account', 'jobs'],
      summary: 'List an account’s jobs',
      args: [{ name: 'id', required: true }],
      options: pageOpts(),
      run: (ctx, p) => adminGate(async () => (await a(ctx).accountJobs(p.args[0]!, pageParams(p.options))).data),
    },
    {
      path: ['admin', 'account', 'users'],
      summary: 'List an account’s users',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(async () => (await a(ctx).accountUsers(p.args[0]!)).data),
    },
    {
      path: ['admin', 'account', 'purge-files'],
      summary: 'Purge ALL raw bytes for an account (destructive)',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) =>
        adminGate(async () => {
          await confirmDestructive(ctx, `purge ALL files for account ${p.args[0]}`);
          return a(ctx).purgeAccountFiles(p.args[0]!);
        }),
    },
    {
      path: ['admin', 'account', 'billing'],
      summary: 'Get an account’s billing record',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).getAccountBilling(p.args[0]!)),
    },
    {
      path: ['admin', 'account', 'billing-rate'],
      summary: 'Set/clear an account’s custom billing rate (cents)',
      args: [{ name: 'id', required: true }],
      options: {
        cents: { type: 'string', desc: 'Custom per-member rate in cents', placeholder: '<n>' },
        clear: { type: 'boolean', desc: 'Clear the custom rate' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          if (optBool(p.options['clear'])) return a(ctx).setBillingRate(p.args[0]!, null);
          const cents = optNum(p.options['cents']);
          if (cents === undefined) throw new UsageError('provide --cents <n> or --clear');
          return a(ctx).setBillingRate(p.args[0]!, cents);
        }),
    },
    {
      path: ['admin', 'account', 'ai-settings'],
      summary: 'Set an account’s AI cap + pass-through billing',
      args: [{ name: 'id', required: true }],
      options: {
        'cap-cents': { type: 'string', desc: 'Monthly AI cap in cents', placeholder: '<n>' },
        passthrough: { type: 'boolean', desc: 'Enable pass-through billing' },
      },
      run: (ctx, p) =>
        adminGate(() =>
          a(ctx).setAiSettings(p.args[0]!, {
            ...(optNum(p.options['cap-cents']) !== undefined ? { capCents: optNum(p.options['cap-cents']) } : {}),
            ...(optBool(p.options['passthrough']) ? { passthrough: true } : {}),
          }),
        ),
    },
    {
      path: ['admin', 'account', 'surcharge'],
      summary: 'Enable/disable an account surcharge',
      args: [{ name: 'id', required: true }],
      options: {
        enabled: { type: 'boolean', desc: 'Enable the surcharge' },
        disabled: { type: 'boolean', desc: 'Disable the surcharge' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const on = optBool(p.options['enabled']);
          const off = optBool(p.options['disabled']);
          if (on === off) throw new UsageError('pass exactly one of --enabled or --disabled');
          return a(ctx).setSurcharge(p.args[0]!, on);
        }),
    },
    {
      path: ['admin', 'account', 'credentials'],
      summary: 'Store DB credentials for an account',
      args: [{ name: 'accountId', required: true }],
      options: {
        'conn-string': { type: 'string', desc: 'Connection string (required)', placeholder: '<s>' },
        region: { type: 'string', desc: 'Region', placeholder: '<r>' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const connString = optStr(p.options['conn-string']);
          if (!connString) throw new UsageError('--conn-string is required');
          return a(ctx).storeCredentials(p.args[0]!, {
            connString,
            ...(optStr(p.options['region']) ? { region: optStr(p.options['region']) } : {}),
          });
        }),
    },

    // ---- tokens ---------------------------------------------------------
    {
      path: ['admin', 'token', 'issue'],
      summary: 'Issue an API token for an account (shown once)',
      args: [{ name: 'accountId', required: true }],
      options: { label: { type: 'string', desc: 'Token label', placeholder: '<l>' } },
      run: (ctx, p) =>
        adminGate(async () => {
          const res = await a(ctx).issueToken(p.args[0]!, optStr(p.options['label']));
          ctx.log('token shown once and not stored — copy it now');
          return res;
        }),
    },
    {
      path: ['admin', 'token', 'list'],
      summary: 'List an account’s API tokens (metadata only)',
      args: [{ name: 'accountId', required: true }],
      run: (ctx, p) => adminGate(async () => (await a(ctx).listTokens(p.args[0]!)).data),
    },
    {
      path: ['admin', 'token', 'revoke'],
      summary: 'Revoke an API token',
      args: [{ name: 'tokenId', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).revokeToken(p.args[0]!)),
    },

    // ---- carriers -------------------------------------------------------
    {
      path: ['admin', 'carrier', 'create'],
      summary: 'Create a carrier',
      options: {
        name: { type: 'string', desc: 'Carrier name (required)', placeholder: '<n>' },
        slug: { type: 'string', desc: 'Carrier slug (required)', placeholder: '<s>' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const name = optStr(p.options['name']);
          const slug = optStr(p.options['slug']);
          if (!name || !slug) throw new UsageError('--name and --slug are required');
          return a(ctx).createCarrier(name, slug);
        }),
    },
    {
      path: ['admin', 'carrier', 'rename'],
      summary: 'Rename a carrier',
      args: [{ name: 'id', required: true }],
      options: {
        name: { type: 'string', desc: 'New name (required)', placeholder: '<n>' },
        slug: { type: 'string', desc: 'New slug (optional)', placeholder: '<s>' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const name = optStr(p.options['name']);
          if (!name) throw new UsageError('--name is required');
          return a(ctx).renameCarrier(p.args[0]!, name, optStr(p.options['slug']));
        }),
    },
    {
      path: ['admin', 'carrier', 'config', 'create'],
      summary: 'Create a global carrier config (-f file.json or stdin)',
      args: [{ name: 'carrierId', required: true }],
      options: { file: { type: 'string', short: 'f', desc: 'Config JSON', placeholder: '<f.json>' } },
      run: (ctx, p) => adminGate(() => a(ctx).createGlobalConfig(p.args[0]!, readJsonInput(optStr(p.options['file'])))),
    },
    {
      path: ['admin', 'carrier', 'config', 'list'],
      summary: 'List a carrier’s global configs',
      args: [{ name: 'carrierId', required: true }],
      run: (ctx, p) => adminGate(async () => (await a(ctx).listCarrierConfigs(p.args[0]!)).data),
    },
    {
      path: ['admin', 'carrier', 'config', 'update'],
      summary: 'Update a carrier config (-f file.json or stdin)',
      args: [
        { name: 'carrierId', required: true },
        { name: 'configId', required: true },
      ],
      options: { file: { type: 'string', short: 'f', desc: 'Config JSON', placeholder: '<f.json>' } },
      run: (ctx, p) =>
        adminGate(() => a(ctx).updateCarrierConfig(p.args[0]!, p.args[1]!, readJsonInput(optStr(p.options['file'])))),
    },
    {
      path: ['admin', 'carrier', 'config', 'infer'],
      summary: 'Infer a draft config from a sample file',
      args: [{ name: 'carrierId', required: true }],
      options: {
        file: { type: 'string', desc: 'Sample file (required)', placeholder: '<sample>' },
        sheet: { type: 'string', desc: 'Sheet name (xlsx)', placeholder: '<name>' },
        type: { type: 'string', desc: 'File type', choices: ['csv', 'xlsx'], placeholder: '<t>' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const file = optStr(p.options['file']);
          if (!file) throw new UsageError('--file <sample> is required');
          const opts = {
            ...(optStr(p.options['sheet']) ? { sheetName: optStr(p.options['sheet']) } : {}),
            ...(optStr(p.options['type']) ? { fileType: optStr(p.options['type']) as 'csv' | 'xlsx' } : {}),
          };
          return a(ctx).inferConfig(p.args[0]!, loadFile(file), Object.keys(opts).length ? opts : undefined);
        }),
    },

    // ---- users ----------------------------------------------------------
    {
      path: ['admin', 'user', 'list'],
      summary: 'List all users',
      run: (ctx) => adminGate(async () => (await a(ctx).listUsers()).data),
    },
    {
      path: ['admin', 'user', 'create'],
      summary: 'Create a user',
      options: {
        email: { type: 'string', desc: 'Email (required)', placeholder: '<email>' },
        account: { type: 'string', desc: 'Account id', placeholder: '<id>' },
        role: { type: 'string', desc: 'Role', choices: ['member', 'admin'], placeholder: '<r>' },
      },
      run: (ctx, p) =>
        adminGate(() => {
          const email = optStr(p.options['email']);
          if (!email) throw new UsageError('--email is required');
          return a(ctx).createUser({
            email,
            ...(optStr(p.options['account']) ? { accountId: optStr(p.options['account']) } : {}),
            ...(optStr(p.options['role']) ? { role: optStr(p.options['role']) as 'member' | 'admin' } : {}),
          });
        }),
    },
    {
      path: ['admin', 'user', 'update'],
      summary: 'Update a user’s role',
      args: [{ name: 'id', required: true }],
      options: { role: { type: 'string', desc: 'Role (required)', choices: ['member', 'admin'], placeholder: '<r>' } },
      run: (ctx, p) =>
        adminGate(() => {
          const role = optStr(p.options['role']) as 'member' | 'admin' | undefined;
          if (!role) throw new UsageError('--role member|admin is required');
          return a(ctx).updateUser(p.args[0]!, { role });
        }),
    },
    {
      path: ['admin', 'user', 'delete'],
      summary: 'Delete a user (destructive)',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) =>
        adminGate(async () => {
          await confirmDestructive(ctx, `delete user ${p.args[0]}`);
          return a(ctx).deleteUser(p.args[0]!);
        }),
    },

    // ---- allowlist / jobs / system -------------------------------------
    {
      path: ['admin', 'allowlist', 'add'],
      summary: 'Add an email to the allowlist',
      args: [{ name: 'email', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).addAllowlist(p.args[0]!)),
    },
    {
      path: ['admin', 'job', 'list'],
      summary: 'List jobs across accounts',
      options: pageOpts({ status: { type: 'string', desc: 'Filter by status', placeholder: '<s>' } }),
      run: (ctx, p) =>
        adminGate(async () =>
          (
            await a(ctx).listJobs({
              ...(optStr(p.options['status']) ? { status: optStr(p.options['status']) } : {}),
              ...pageParams(p.options),
            })
          ).data,
        ),
    },
    {
      path: ['admin', 'job', 'get'],
      summary: 'Get full job detail',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).jobDetail(p.args[0]!)),
    },
    {
      path: ['admin', 'job', 'retry'],
      summary: 'Retry a job',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).retryJob(p.args[0]!)),
    },
    {
      path: ['admin', 'job', 'rescore'],
      summary: 'Rescore a job',
      args: [{ name: 'id', required: true }],
      run: (ctx, p) => adminGate(() => a(ctx).rescoreJob(p.args[0]!)),
    },
    {
      path: ['admin', 'metrics'],
      summary: 'Platform metrics',
      run: (ctx) => adminGate(() => a(ctx).metrics()),
    },
    {
      path: ['admin', 'logs'],
      summary: 'Recent platform log events',
      options: pageOpts(),
      run: (ctx, p) => adminGate(() => a(ctx).logs(pageParams(p.options))),
    },
    {
      path: ['admin', 'revenue'],
      summary: 'Platform billing/revenue summary',
      run: (ctx) => adminGate(() => a(ctx).revenue()),
    },
    {
      path: ['admin', 'cron-runs'],
      summary: 'Recent scheduled-maintenance runs',
      options: { limit: { type: 'string', desc: 'Max runs', placeholder: '<n>' } },
      run: (ctx, p) =>
        adminGate(() =>
          a(ctx).cronRuns(optNum(p.options['limit']) !== undefined ? { limit: optNum(p.options['limit']) } : undefined),
        ),
    },
  ];
}

function pageOpts(extra: Record<string, import('../types.js').OptSpec> = {}) {
  return {
    limit: { type: 'string', desc: 'Page size', placeholder: '<n>' },
    offset: { type: 'string', desc: 'Offset', placeholder: '<n>' },
    ...extra,
  } as Record<string, import('../types.js').OptSpec>;
}

function pageParams(options: import('../types.js').Parsed['options']): { limit?: number; offset?: number } {
  return {
    ...(optNum(options['limit']) !== undefined ? { limit: optNum(options['limit']) } : {}),
    ...(optNum(options['offset']) !== undefined ? { offset: optNum(options['offset']) } : {}),
  };
}

function registerCoverage(): void {
  const map: Record<string, string> = {
    'admin.listAccounts': 'cs admin account list',
    'admin.createAccount': 'cs admin account create',
    'admin.approveAccount': 'cs admin account approve',
    'admin.provisionAccount': 'cs admin account provision',
    'admin.accountOverview': 'cs admin account overview',
    'admin.accountFiles': 'cs admin account files',
    'admin.accountJobs': 'cs admin account jobs',
    'admin.accountUsers': 'cs admin account users',
    'admin.purgeAccountFiles': 'cs admin account purge-files',
    'admin.getAccountBilling': 'cs admin account billing',
    'admin.setBillingRate': 'cs admin account billing-rate',
    'admin.setAiSettings': 'cs admin account ai-settings',
    'admin.setSurcharge': 'cs admin account surcharge',
    'admin.storeCredentials': 'cs admin account credentials',
    'admin.issueToken': 'cs admin token issue',
    'admin.listTokens': 'cs admin token list',
    'admin.revokeToken': 'cs admin token revoke',
    'admin.createCarrier': 'cs admin carrier create',
    'admin.renameCarrier': 'cs admin carrier rename',
    'admin.createGlobalConfig': 'cs admin carrier config create',
    'admin.listCarrierConfigs': 'cs admin carrier config list',
    'admin.updateCarrierConfig': 'cs admin carrier config update',
    'admin.inferConfig': 'cs admin carrier config infer',
    'admin.listUsers': 'cs admin user list',
    'admin.createUser': 'cs admin user create',
    'admin.updateUser': 'cs admin user update',
    'admin.deleteUser': 'cs admin user delete',
    'admin.addAllowlist': 'cs admin allowlist add',
    'admin.listJobs': 'cs admin job list',
    'admin.jobDetail': 'cs admin job get',
    'admin.retryJob': 'cs admin job retry',
    'admin.rescoreJob': 'cs admin job rescore',
    'admin.metrics': 'cs admin metrics',
    'admin.logs': 'cs admin logs',
    'admin.revenue': 'cs admin revenue',
    'admin.cronRuns': 'cs admin cron-runs',
  };
  for (const [method, command] of Object.entries(map)) cover(method, command);
}
