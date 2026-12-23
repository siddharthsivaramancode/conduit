// Gives the landing page the app's own map: node scripts/site.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { projectMap } from '../src/search.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.copyFileSync(path.join(root, 'ui/graph.js'), path.join(root, 'site/graph.js'));
const listed = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').concat(['src/health.js', 'ui/graph.js', 'test/health.test.js']);
const { files, links } = projectMap(root, [...new Set(listed)].filter((f) => /\.(js|mjs|css|html|md|json)$/.test(f) && !/^site\/|package-lock/.test(f)));
fs.writeFileSync(path.join(root, 'site/map.js'), `// Written by scripts/site.mjs from Conduit's own source.\nwindow.CONDUIT_MAP = ${JSON.stringify({ files, links: links.filter((l) => l.every((f) => files.includes(f))) })};\n`);
