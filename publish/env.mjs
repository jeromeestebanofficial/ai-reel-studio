// Tiny KEY=VALUE reader/writer for secrets/publish.env. Values are never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CFG, ROOT } from '../orchestrator/config.mjs';
export { CFG, ROOT };
export const ENV_FILE = CFG.publish.secretsFile;

export function readEnv() {
  const out = {};
  if (!fs.existsSync(ENV_FILE)) return out;
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}
export function writeEnv(updates) {
  const env = { ...readEnv(), ...updates };
  for (const [k, v] of Object.entries(env)) if (v === null || v === undefined) delete env[k];
  fs.mkdirSync(path.dirname(ENV_FILE), { recursive: true });
  fs.writeFileSync(ENV_FILE, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
}
export function need(env, keys) {
  const miss = keys.filter(k => !env[k]);
  if (miss.length) throw new Error(`Missing in ${CFG.publish.secretsFile}: ${miss.join(', ')}`);
}
