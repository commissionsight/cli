/**
 * Shell completion (plan §6.13) generated from the command table. Nice-to-have:
 * completes top-level groups + subcommands.
 */
import type { Cmd } from '../types.js';
import { UsageError } from '../errors.js';

export function completionCommands(getTable: () => Cmd[]): Cmd[] {
  return [
    {
      path: ['completion'],
      summary: 'Print a shell completion script (bash|zsh|fish)',
      args: [{ name: 'shell', required: true }],
      async run(ctx, parsed) {
        const shell = parsed.args[0];
        const commands = [...new Set(getTable().map((c) => c.path.join(' ')))].sort();
        const words = [...new Set(getTable().flatMap((c) => c.path))].sort();
        let script: string;
        switch (shell) {
          case 'bash':
            script = bash(words);
            break;
          case 'zsh':
            script = zsh(commands);
            break;
          case 'fish':
            script = fish(commands);
            break;
          default:
            throw new UsageError(`unsupported shell: ${shell} (expected bash|zsh|fish)`);
        }
        ctx.io.stdout(script.endsWith('\n') ? script : script + '\n');
        return undefined;
      },
    },
  ];
}

function bash(words: string[]): string {
  return `# cs bash completion — source this file or add to ~/.bashrc
_cs_complete() {
  local cur="\${COMP_WORDS[COMP_CWORD]}"
  COMPREPLY=( $(compgen -W "${words.join(' ')} --help --json --version" -- "$cur") )
}
complete -F _cs_complete cs commissionsight`;
}

function zsh(commands: string[]): string {
  const lines = commands.map((c) => `    '${c.replace(/ /g, ':')}'`).join('\n');
  return `#compdef cs commissionsight
# cs zsh completion — add to a directory on your $fpath
_cs() {
  local -a cmds
  cmds=(
${lines}
  )
  _describe 'command' cmds
}
_cs "$@"`;
}

function fish(commands: string[]): string {
  return (
    '# cs fish completion — save to ~/.config/fish/completions/cs.fish\n' +
    commands.map((c) => `complete -c cs -a '${c}'`).join('\n')
  );
}
