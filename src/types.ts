/**
 * Core types shared by the router, command table, and runtime context.
 * The command table (see commands/registry.ts) is the single source of truth
 * consumed by the router, `--help`, and `cs schema`.
 */
import type { CommissionSightClient } from '@commissionsight/sdk';
import type { IO } from './io.js';

/** One CLI flag specification. */
export interface OptSpec {
  type: 'string' | 'boolean';
  short?: string;
  desc: string;
  default?: string | boolean;
  choices?: readonly string[];
  /** Flag may be repeated (parseArgs `multiple`). Values collect into an array. */
  multiple?: boolean;
  /** Placeholder shown in help for value-taking flags (e.g. `<YYYY-MM>`). */
  placeholder?: string;
}

/** One positional argument specification. */
export interface ArgSpec {
  name: string;
  required?: boolean;
  variadic?: boolean;
  desc?: string;
}

/** The parsed inputs handed to a command's `run`. */
export interface Parsed {
  args: string[];
  options: Record<string, string | boolean | string[] | undefined>;
}

/** A single command (leaf) in the command tree. */
export interface Cmd {
  /** e.g. ["carrier","config","test"] */
  path: string[];
  summary: string;
  args?: ArgSpec[];
  options?: Record<string, OptSpec>;
  /** Returns plain data; the router owns the envelope + exit-code mapping. */
  run(ctx: RunCtx, parsed: Parsed): Promise<unknown>;
  /** Optional custom human renderer; defaults to the generic printer. */
  render?(data: unknown, ctx: RunCtx): void;
}

/** Resolved global flags + injected dependencies. */
export interface Globals {
  json: boolean;
  quiet: boolean;
  color: boolean;
  yes: boolean;
  token?: string;
  tokenFile?: string;
  tokenStdin?: boolean;
  baseUrl?: string;
  context?: string;
}

/** Runtime context threaded into every command. */
export interface RunCtx {
  globals: Globals;
  io: IO;
  /** Lazily-constructed SDK client (token/baseUrl resolved on first use). */
  client(): CommissionSightClient;
  /** Per-run cache (carrier list, workspace list) for batch reuse. */
  cache: Map<string, unknown>;
  /** Log a line to stderr (suppressed in --quiet / --json chrome rules). */
  log(msg: string): void;
}
