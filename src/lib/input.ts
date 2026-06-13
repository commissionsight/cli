/**
 * Read structured input from a file (`-f`) or stdin. Used by config create/test
 * which take a JSON config document.
 */
import { readFileSync } from 'node:fs';
import { CliError, UsageError, EXIT } from '../errors.js';

/** Read JSON from a path, or stdin (fd 0) when no path is given. */
export function readJsonInput(path: string | undefined): unknown {
  let text: string;
  if (path) {
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      throw new CliError(`could not read file: ${path}`, EXIT.NOTFOUND);
    }
  } else {
    try {
      text = readFileSync(0, 'utf8');
    } catch {
      throw new UsageError('provide a config via -f <file.json> or pipe JSON on stdin');
    }
  }
  if (!text.trim()) {
    throw new UsageError('empty config input (expected JSON)');
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new UsageError(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}
