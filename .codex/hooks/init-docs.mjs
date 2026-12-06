import { readFileSync } from 'node:fs';

const initPromptStart = [
  'Generate a file named AGENTS.md that serves as a contributor guide for this repository.',
  'Before writing, check whether AGENTS.md already exists in the current working directory. If it does, do not overwrite or modify it.',
].join('\n');

const { prompt } = JSON.parse(readFileSync(0, 'utf8'));

// Codex submits the built-in /init template as user text.
if (typeof prompt === 'string' && prompt.replaceAll('\r\n', '\n').startsWith(initPromptStart)) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: 'For /init, read the repository documentation in full (docs/handoff.md, docs/usage.md, and docs/requirements.md) before checking whether AGENTS.md exists. Use those documents to ground any new contributor guide, and leave an existing AGENTS.md untouched.',
    },
  }));
}
