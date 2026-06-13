/**
 * Carrier + carrier-config commands (plan §6.2). Carrier refs accept
 * id|slug|name via the resolver.
 */
import type { Cmd } from '../types.js';
import { cover } from './registry.js';
import { resolveCarrier } from '../lib/resolve.js';
import { loadFile } from '../lib/file.js';
import { readJsonInput } from '../lib/input.js';
import { UsageError } from '../errors.js';
import { optStr, optBool } from '../util.js';

export function carrierCommands(): Cmd[] {
  cover('listCarriers', 'cs carrier list');
  cover('getCarrier', 'cs carrier get');
  cover('listConfigs', 'cs carrier config list');
  cover('getConfigVersion', 'cs carrier config get');
  cover('createConfig', 'cs carrier config create');
  cover('testConfig', 'cs carrier config test');
  cover('inferConfig', 'cs carrier config infer');

  return [
    {
      path: ['carrier', 'list'],
      summary: 'List carriers',
      options: {
        'with-config': { type: 'boolean', desc: 'Include each carrier’s active config' },
      },
      async run(ctx, parsed) {
        const page = await ctx.client().listCarriers({ withConfig: optBool(parsed.options['with-config']) });
        return page.data;
      },
    },
    {
      path: ['carrier', 'get'],
      summary: 'Get a carrier by id, slug, or name',
      args: [{ name: 'carrier', required: true }],
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        return ctx.client().getCarrier(id);
      },
    },
    {
      path: ['carrier', 'config', 'list'],
      summary: 'List a carrier’s config versions',
      args: [{ name: 'carrier', required: true }],
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        const page = await ctx.client().listConfigs(id);
        return page.data;
      },
    },
    {
      path: ['carrier', 'config', 'get'],
      summary: 'Get a specific carrier config version',
      args: [
        { name: 'carrier', required: true },
        { name: 'version', required: true },
      ],
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        const version = Number(parsed.args[1]);
        if (!Number.isInteger(version)) throw new UsageError(`invalid version: ${parsed.args[1]}`);
        return ctx.client().getConfigVersion(id, version);
      },
    },
    {
      path: ['carrier', 'config', 'create'],
      summary: 'Create an account-scoped carrier config (-f file.json or stdin)',
      args: [{ name: 'carrier', required: true }],
      options: {
        file: { type: 'string', short: 'f', desc: 'Config JSON file (else stdin)', placeholder: '<config.json>' },
      },
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        const config = readJsonInput(optStr(parsed.options['file']));
        return ctx.client().createConfig(id, config);
      },
    },
    {
      path: ['carrier', 'config', 'test'],
      summary: 'Dry-run a config against a sample file (maps + previews)',
      args: [{ name: 'carrier', required: true }],
      options: {
        config: { type: 'string', short: 'f', desc: 'Config JSON file (else stdin)', placeholder: '<config.json>' },
        file: { type: 'string', desc: 'Sample statement file', placeholder: '<sample>' },
      },
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        const samplePath = optStr(parsed.options['file']);
        if (!samplePath) throw new UsageError('--file <sample> is required');
        const config = readJsonInput(optStr(parsed.options['config']));
        const file = loadFile(samplePath);
        return ctx.client().testConfig(id, config, file);
      },
    },
    {
      path: ['carrier', 'config', 'infer'],
      summary: 'Infer a draft config from a sample file',
      args: [{ name: 'carrier', required: true }],
      options: {
        file: { type: 'string', desc: 'Sample statement file', placeholder: '<sample>' },
        sheet: { type: 'string', desc: 'Sheet name (xlsx)', placeholder: '<name>' },
      },
      async run(ctx, parsed) {
        const id = await resolveCarrier(ctx, parsed.args[0]!);
        const samplePath = optStr(parsed.options['file']);
        if (!samplePath) throw new UsageError('--file <sample> is required');
        const file = loadFile(samplePath);
        const sheetName = optStr(parsed.options['sheet']);
        return ctx.client().inferConfig(id, file, sheetName ? { sheetName } : undefined);
      },
    },
  ];
}
