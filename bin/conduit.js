#!/usr/bin/env node
import path from 'node:path';

const argv = process.argv.slice(2);
const flags = { mode: null, model: null, print: null, cwd: process.cwd(), resume: null, fullscreen: null, rest: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '-p' || a === '--print') flags.print = argv[++i] ?? '';
  else if (a === '-m' || a === '--model') flags.model = argv[++i];
  else if (a === '--auto') flags.mode = 'auto';
  else if (a === '--plan') flags.mode = 'plan';
  else if (a === '--mode') flags.mode = argv[++i];
  else if (a === '-c' || a === '--continue') flags.resume = true;
  else if (a === '--resume') flags.resume = argv[++i];
  else if (a === '-C' || a === '--cwd') flags.cwd = path.resolve(argv[++i]);
  else if (a === '--fullscreen' || a === '--tui') flags.fullscreen = true;
  else if (a === '--inline') flags.fullscreen = false;
  else if (a === '-v' || a === '--version') { const { VERSION } = await import('../src/meta.js'); console.log(VERSION); process.exit(0); }
  else if (a === '-h' || a === '--help') flags.help = true;
  else flags.rest.push(a);
}

if (flags.mode !== null && !['ask', 'auto', 'plan'].includes(flags.mode)) { console.error('The mode must be ask, auto or plan.'); process.exit(1); }
const model = flags.model ? { provider: flags.model.split('/')[0], model: flags.model.split('/').slice(1).join('/') } : null;
const sub = flags.rest[0];

if (flags.help) {
  console.log(`conduit — an open-source coding agent that routes between free model APIs

  conduit                 open the terminal app in this folder (full screen, like OpenCode)
  conduit "task"          start with a first message
  conduit inline          scrollback chat in the normal terminal (no alternate screen)
  conduit app             open the desktop app
  conduit -p "task"       run one task and print the answer (read-only unless --auto)
  conduit mcp             let Claude Code hand small read-only jobs to free models
  conduit providers       list free providers and key status

  -m, --model provider/model   model to try first, e.g. groq/openai/gpt-oss-120b
  --auto | --plan | --mode m   ask (default), auto, or plan
  -c, --continue               continue the last conversation in this folder
  -C, --cwd <folder>           work in another folder
  --inline                     use the scrollback layout (or: conduit inline)
  --fullscreen                 force the full-screen layout (default)`);
  process.exit(0);
}

if (sub === 'app') {
  const forceBrowser = flags.rest.includes('--browser');
  let launched = false;
  if (!forceBrowser) {
    try {
      const { createRequire } = await import('node:module');
      const { spawn } = await import('node:child_process');
      const { fileURLToPath } = await import('node:url');
      const require = createRequire(import.meta.url);
      const electron = require('electron');
      const main = fileURLToPath(new URL('../desktop/main.js', import.meta.url));
      if (typeof electron === 'string' && electron && (await import('node:fs')).existsSync(electron)) {
        const child = spawn(electron, [main, '--cwd', flags.cwd], {
          detached: !process.env.CONDUIT_DESKTOP_ATTACH,
          stdio: process.env.CONDUIT_DESKTOP_ATTACH ? 'inherit' : 'ignore',
          env: { ...process.env, CONDUIT_CWD: flags.cwd },
        });
        if (process.env.CONDUIT_DESKTOP_ATTACH) await new Promise((resolve) => child.on('exit', resolve));
        else { child.unref(); console.log('  Conduit desktop is opening in its own window.'); }
        launched = true;
        if (!process.env.CONDUIT_DESKTOP_ATTACH) process.exit(0);
      }
    } catch { /* Electron is optional; fall back to the browser app window. */ }
  }
  if (!launched) {
    const { startApp } = await import('../src/server.js');
    await startApp({ cwd: flags.cwd, open: !flags.rest.includes('--no-open'), port: Number(process.env.CONDUIT_PORT) || 0 });
  }
} else if (sub === 'providers') {
  const { PROVIDERS, ready, localUp } = await import('../src/providers.js');
  const { loadConfig } = await import('../src/config.js');
  const cfg = loadConfig();
  for (const p of PROVIDERS) {
    const st = p.local || p.engine ? ((await localUp(p)) ? 'running' : 'not running') : ready(p, cfg) ? 'key saved' : 'no key';
    console.log(`${p.id.padEnd(12)} ${st.padEnd(12)} ${p.free.padEnd(52)} ${p.signup}`);
  }
} else if (sub === 'mcp') {
  const { serveMcp } = await import('../src/mcp.js');
  await serveMcp();
  process.exit(0);
} else if (flags.print !== null) {
  const { printMode } = await import('../src/print.js');
  await printMode({ cwd: flags.cwd, mode: flags.mode, model, task: flags.print || flags.rest.join(' ') });
} else {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('The chat needs a terminal window. For scripts use: conduit -p "task"');
    process.exit(1);
  }
  const modeCmd = ['tui', 'fullscreen', 'inline'].includes(sub) ? sub : null;
  const restArgs = modeCmd ? flags.rest.slice(1) : flags.rest;
  const initial = restArgs.join(' ') || null;
  const fullscreen = flags.fullscreen ?? modeCmd !== 'inline';
  if (fullscreen) {
    const { tui } = await import('../src/tui/app.js');
    await tui({ cwd: flags.cwd, mode: flags.mode, model, initial, resume: flags.resume });
  } else {
    const { inline } = await import('../src/tui/inline.js');
    await inline({ cwd: flags.cwd, mode: flags.mode, model, initial, resume: flags.resume });
  }
  process.exit(0);
}
