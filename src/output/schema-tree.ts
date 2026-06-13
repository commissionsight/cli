/**
 * Build the machine-readable command/flag tree for `cs schema` and drive
 * `--help` text — all from the same command table the router dispatches on.
 */
import type { Cmd, OptSpec } from '../types.js';
import { GLOBAL_OPTIONS } from '../globals.js';

export interface SchemaOption {
  flag: string;
  type: 'string' | 'boolean';
  short?: string;
  desc: string;
  default?: string | boolean;
  choices?: readonly string[];
  multiple?: boolean;
}

export interface SchemaCommand {
  command: string;
  path: string[];
  summary: string;
  args: { name: string; required: boolean; variadic: boolean }[];
  options: SchemaOption[];
}

export interface SchemaDoc {
  name: string;
  version: string;
  globalOptions: SchemaOption[];
  commands: SchemaCommand[];
}

function optionToSchema(flag: string, spec: OptSpec): SchemaOption {
  return {
    flag,
    type: spec.type,
    ...(spec.short ? { short: spec.short } : {}),
    desc: spec.desc,
    ...(spec.default !== undefined ? { default: spec.default } : {}),
    ...(spec.choices ? { choices: spec.choices } : {}),
    ...(spec.multiple ? { multiple: true } : {}),
  };
}

export function buildSchema(table: Cmd[], version: string): SchemaDoc {
  return {
    name: 'cs',
    version,
    globalOptions: Object.entries(GLOBAL_OPTIONS).map(([f, s]) => optionToSchema(f, s)),
    commands: table
      .slice()
      .sort((a, b) => a.path.join(' ').localeCompare(b.path.join(' ')))
      .map((c) => ({
        command: c.path.join(' '),
        path: c.path,
        summary: c.summary,
        args: (c.args ?? []).map((a) => ({
          name: a.name,
          required: Boolean(a.required),
          variadic: Boolean(a.variadic),
        })),
        options: Object.entries(c.options ?? {}).map(([f, s]) => optionToSchema(f, s)),
      })),
  };
}
