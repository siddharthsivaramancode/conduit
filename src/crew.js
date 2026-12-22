// Other coding agents already on this computer. Conduit can hand a task to them.
import { spawn } from 'node:child_process';
import { which, direct, childEnv, system32 } from './safe.js';
import { keyNames } from './providers.js';
import { killTree } from './tools.js';

export const CREW = [
  { id: 'opencode', name: 'OpenCode', bin: 'opencode', site: 'https://opencode.ai', headless: (task) => ['run', task] },
  { id: 'freebuff', name: 'Freebuff', bin: 'freebuff', site: 'https://freebuff.com' },
  { id: 'gemini', name: 'Gemini CLI', bin: 'gemini', site: 'https://github.com/google-gemini/gemini-cli', headless: (task) => ['-p', task] },
  { id: 'qwen', name: 'Qwen Code', bin: 'qwen', site: 'https://github.com/QwenLM/qwen-code', headless: (task) => ['-p', task] },
  { id: 'codex', name: 'Codex CLI', bin: 'codex', site: 'https://github.com/openai/codex', headless: (task) => ['exec', task] },
  { id: 'aider', name: 'Aider', bin: 'aider', site: 'https://aider.chat' },
  { id: 'crush', name: 'Crush', bin: 'crush', site: 'https://github.com/charmbracelet/crush', headless: (task) => ['run', task] },
  { id: 'goose', name: 'Goose', bin: 'goose', site: 'https://block.github.io/goose', headless: (task) => ['run', '-t', task] },
];

let found = null, foundAt = 0;
/** Which agents are installed. Looking through every folder in PATH is slow, so the answer is kept for a minute. */
export function detect() {
  if (found && Date.now() - foundAt < 60_000) return found;
  foundAt = Date.now(); return (found = look());
}
function look() {
  return CREW.map((a) => ({ ...a, path: which(a.bin), headless: a.headless || null })).map((a) => ({ ...a, installed: !!a.path }));
}

/** Run an agent without its own screen and stream what it prints. Resolves to the exit code. */
export function runHeadless(agent, task, { cwd, onData, signal }) {
  const a = detect().find((x) => x.id === agent);
  if (!a?.installed) return Promise.reject(new Error(`${agent} is not installed.`));
  if (!a.headless) return Promise.reject(new Error(`${a.name} only runs in its own window. Use open instead.`));
  const prog = direct(a.path);
  if (!prog) return Promise.reject(new Error(`${a.name} cannot be started safely from here. Use open instead.`));
  // A task that starts with a dash would be read as an option.
  const text = String(task).replace(/^(?=-)/, ' ');
  return new Promise((resolve, reject) => {
    const child = spawn(prog.cmd, [...prog.args, ...a.headless(text)], { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv(keyNames()) });
    child.stdout.on('data', (d) => onData(d.toString()));
    child.stderr.on('data', (d) => onData(d.toString()));
    signal?.addEventListener('abort', () => killTree(child), { once: true });
    child.on('error', reject);
    child.on('close', resolve);
  });
}

/** Open an agent in its own terminal window, in the project folder. */
export function openWindow(agent, cwd) {
  const a = detect().find((x) => x.id === agent);
  if (!a?.installed) throw new Error(`${agent} is not installed.`);
  const env = childEnv(keyNames());
  if (process.platform === 'win32') {
    // The folder is passed as the working directory, never as text, so its name cannot turn into a command.
    const wt = which('wt'), cmd = system32('cmd.exe');
    const child = wt && !a.path.includes(';')
      ? spawn(wt, ['-d', '.', cmd, '/k', a.path], { cwd, detached: true, stdio: 'ignore', env })
      : spawn(cmd, ['/k', a.path], { cwd, detached: true, stdio: 'ignore', env });
    child.on('error', () => {});
    child.unref();
  } else if (process.platform === 'darwin') {
    spawn('open', ['-a', 'Terminal', cwd], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('x-terminal-emulator', ['-e', a.path], { cwd, detached: true, stdio: 'ignore', env }).unref();
  }
}
