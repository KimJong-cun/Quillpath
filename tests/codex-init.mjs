import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(readFileSync(new URL('../.codex/hooks.json', import.meta.url), 'utf8'));
const [{ hooks: [{ command }] }] = config.hooks.UserPromptSubmit;
const initPrompt = [
  'Generate a file named AGENTS.md that serves as a contributor guide for this repository.',
  'Before writing, check whether AGENTS.md already exists in the current working directory. If it does, do not overwrite or modify it.',
].join('\n');

function submit(prompt) {
  const result = spawnSync(command, {
    cwd: root,
    shell: true,
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }),
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout.trim();
}

test('Codex /init adds a full project-documentation read before the existing file check', () => {
  const output = JSON.parse(submit(initPrompt + '\n\nDocument Requirements\n'));
  assert.equal(output.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  const { additionalContext } = output.hookSpecificOutput;
  assert.match(additionalContext, /read .*in full.*before checking/i);
  for (const path of ['docs/handoff.md', 'docs/usage.md', 'docs/requirements.md']) {
    assert.ok(additionalContext.includes(path));
  }
  assert.match(additionalContext, /leave an existing AGENTS\.md untouched/);
});

test('ordinary prompts do not receive /init context', () => {
  assert.equal(submit('Read AGENTS.md and describe this repository.'), '');
  assert.equal(submit(initPrompt.split('\n')[0]), '');
});
