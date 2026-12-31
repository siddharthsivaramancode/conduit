// One task, no conversation: for scripts and CI. Text goes to stdout, progress to stderr.
import { Agent, defaultRoute } from './agent.js';
import { loadConfig } from './config.js';
import { useCustom } from './providers.js';

export async function printMode({ cwd, mode, model, task }) {
  const cfg = loadConfig();
  useCustom(cfg);
  let route = await defaultRoute(cfg);
  if (model) route = [model, ...route];
  const agent = new Agent({ cwd, cfg, route, mode: mode || 'plan' });
  agent.on('text', (d) => process.stdout.write(d));
  agent.on('tool', (t) => process.stderr.write(`[${t.name}] ${t.target}\n`));
  agent.on('switch', (s) => process.stderr.write(`[switch] ${s.from.provider} -> ${s.to.provider} (${s.reason})\n`));
  agent.on('wait', (w) => process.stderr.write(`[wait] every model is at its limit, trying ${w.via.model} again in ${w.seconds}s\n`));
  agent.on('permission', (p) => { process.stderr.write(`[denied] ${p.tool} ${p.target} (use --auto to allow)\n`); agent.answer(p.id, 'no'); });
  let failed = false;
  agent.on('error', (e) => { failed = true; process.stderr.write(`error: ${e.message}\n`); });
  await agent.send(task);
  process.stdout.write('\n');
  process.exit(failed ? 1 : 0);
}
