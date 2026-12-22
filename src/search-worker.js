// Runs glob and grep in a separate thread, so a slow pattern can be stopped instead of freezing the app.
import { workerData, parentPort } from 'node:worker_threads';
import { searchFiles } from './search.js';

try { parentPort.postMessage({ ok: searchFiles(workerData) }); } catch (e) { parentPort.postMessage({ error: e.message }); }
