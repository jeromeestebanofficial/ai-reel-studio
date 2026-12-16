import { cooldownUntil, rememberLimit } from './cooldown.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const localCli = fileURLToPath(new URL('../node_modules/studio-cli/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe', import.meta.url));
export const codexBin = process.env.CODEX_BIN || (process.platform === 'win32' && fs.existsSync(localCli) ? localCli : 'codex');

// Studio workers have their own CLI session. Desktop runtime handles belong to the parent chat.
function workerEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^CODEX_(APP_|INTERNAL_ORIGINATOR|WINDOWS_REGISTERED_CORE|WINDOWS_SANDBOX_PACKAGE_FAMILY|THREAD_ID|SESSION_ID|TOOL_CALL_ID|TASK_WORKSPACE|POWERSHELL_PATH|MCP_NODE_PATH|SHELL|VERSION|CI|SAGE_|TECTONIC_PATH|APPLY_PATCH_)/.test(key)) delete env[key];
  }
  // Resolve the current local ChatGPT session on each invocation.
  delete env.CODEX_API_KEY;
  delete env.OPENAI_API_KEY;
  return env;
}

// Ask the CLI for the active account and its recommended model. No tokens are read or stored.
export function readCodexAccount() {
  return new Promise(resolve => {
    const child = spawn(codexBin, ['app-server'], { env: workerEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let done = false, account;
    const stop = (result = { reason: 'Could not read Codex account' }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      resolve(result);
    };
    const timer = setTimeout(() => stop(), 15000);
    child.on('error', () => stop());
    child.on('close', () => stop());
    child.stdin.on('error', () => stop());
    const send = (id, method, params = {}) => child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    createInterface({ input: child.stdout }).on('line', line => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (done || !msg.id) return;
      if (msg.error) return stop();
      if (msg.id === 1) {
        send(undefined, 'initialized');
        send(2, 'account/read', { refreshToken: false });
      } else if (msg.id === 2) {
        account = msg.result?.account;
        if (account?.type !== 'chatgpt') return stop({ reason: 'Sign in to Codex with ChatGPT' });
        send(3, 'model/list');
      } else if (msg.id === 3) {
        const model = msg.result?.data?.find(m => m.isDefault)?.model;
        if (!model) return stop({ reason: 'Codex default model unavailable' });
        stop({ email: account.email, workspace: account.workspaceName, model });
      }
    });
    send(1, 'initialize', { clientInfo: { name: 'ai_reel_studio', version: '1' } });
  });
}

const unavailable = /(?:hit|reached|exceeded) (?:your |the )?.{0,35}limit|usage limit|session limit|weekly limit|limit reached|out of usage|rate[ _-]?limit|quota|too many requests|out of credits|credit balance is too low|out of extra usage|not logged in|please run \/login|invalid api key|invalid bearer token|oauth token.*expired|could not resolve|fetch failed|model.*unavailable|authentication[_ ]error|unauthorized|overloaded|service unavailable|ENOTFOUND|ECONN|ETIMEDOUT|can't reach|unable to connect|connection error|api error|(?:^|\s)(429|50[0234]|529)\b/i;
const brief = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 180);

// Both CLIs stream JSON lines. Only final messages become replies, never tool output.
function execute(bin, args, { cwd, timeoutMs, idleMs, activity }, input) {
  return new Promise(resolve => {
    const child = spawn(bin, args, { cwd, windowsHide: true, env: args[0] === 'exec' ? workerEnv() : process.env });
    let result = '', cost = 0, stderr = '', error = '', timedOut = false, launchError = false;
    let idle, completed = false;
    const stop = () => { timedOut = true; child.kill(); };
    const timer = setTimeout(stop, timeoutMs);
    function bump() {
      clearTimeout(idle);
      if (idleMs) idle = setTimeout(stop, idleMs);
    }
    bump();
    child.on('error', e => { launchError = true; error = e.message; });
    child.stdin.on('error', () => {}); // CLI can exit before reading the prompt
    child.stdin.end(input);
    child.stderr.setEncoding('utf8').on('data', d => { stderr = (stderr + d).slice(-4000); });
    createInterface({ input: child.stdout }).on('line', line => {
      bump();
      let m;
      try { m = JSON.parse(line); } catch { stderr += line.slice(-500); return; }
      if (m.type === 'assistant') {
        for (const c of m.message?.content || []) {
          if (c.type === 'tool_use') {
            const i = c.input || {};
            activity(c.name + ': ' + brief(i.command || i.file_path || i.query || i.url || i.skill || i.pattern));
          }
          if (c.type === 'text') {
            activity(brief(c.text));
            if (m.error || (c.text.length < 300 && unavailable.test(c.text))) error = c.text;
          }
        }
      }
      if (m.type === 'result') {
        result = m.result || '';
        cost = m.total_cost_usd || 0;
        error = m.is_error ? (result || m.errors?.join?.(' ') || error || m.subtype || 'Claude error') : '';
      }
      if (m.type === 'item.started') activity('Codex: ' + m.item.type);
      if (m.type === 'item.completed' && m.item.type === 'agent_message') {
        result = m.item.text;
        activity(brief(result));
      }
      if (m.type === 'turn.failed') error = m.error?.message || 'Codex turn failed';
      if (m.type === 'error') error = m.message || m.error?.message || 'CLI error';
      if (m.type === 'turn.completed') { completed = true; error = ''; }
    });
    child.on('close', code => {
      clearTimeout(timer);
      clearTimeout(idle);
      const failed = /^STATUS:\s*FAILED(.*)$/m.exec(result);
      const notice = result.length < 500 && !/^\s*[\[{]|^STATUS:/m.test(result) && unavailable.test(result);
      const ok = (args[0] !== 'exec' || completed) && code === 0 && !timedOut && !error && !notice && !failed && !!result.trim();
      const reason = timedOut ? 'timed out' : failed ? failed[1].trim() : brief(error || result || stderr) || 'no reply (exit ' + code + ')';
      const limited = !ok && !failed && (launchError || timedOut || notice || unavailable.test(error + ' ' + stderr + ' ' + (code ? result : '')) || (!result && !error));
      resolve({ ok, result, cost, limited, reason: ok ? '' : reason });
    });
  });
}

export async function withFallback({ model, prompt, cwd, jobDir, system, claudeArgs = [], timeoutMs = 120000, idleMs, cooldownPath, activity = () => {} }) {
  const opts = { cwd, timeoutMs, idleMs, activity };
  const args = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', ...claudeArgs];
  if (system) args.push('--append-system-prompt', system);
  const until = cooldownUntil(cooldownPath);
  let first = { cost: 0, reason: 'cooldown' };
  if (!until) {
    activity('engine: Claude ' + model, 'Claude ' + model);
    first = await execute(process.env.CLAUDE_BIN || 'claude', args, opts, prompt);
    if (!first.limited) return { ...first, engine: 'claude:' + model };
    rememberLimit(first.result + ' ' + first.reason, cooldownPath);
  }
  const account = await readCodexAccount();
  if (!account.model) {
    const reason = account.reason || 'Sign in to Codex with ChatGPT';
    activity(reason, 'Waiting');
    return { ok: false, engine: 'codex', cost: first.cost, limited: true, result: '', reason };
  }
  activity('engine: Codex ' + account.model + (until ? ' (Claude on cooldown)' : ''), 'Codex ' + account.model);
  const fallback = ['exec', '-m', account.model, '-c', 'service_tier=default', '-c', 'forced_login_method=chatgpt', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', jobDir ? 'workspace-write' : 'read-only'];
  if (jobDir && path.resolve(jobDir) !== path.resolve(cwd)) fallback.push('--add-dir', jobDir);
  const instructions = jobDir
    ? system + '\n\nCheck existing work first. Reuse completed steps and avoid duplicate actions.\n\n'
    : 'Answer using only the supplied text. Do not use tools.\n\n';
  const second = await execute(codexBin, [...fallback, '-'], opts, instructions + prompt);
  if (!second.ok && /out of credits/i.test(second.reason)) activity('Codex declined this request for credits. Other jobs can still try.', 'Waiting');
  return { ...second, engine: 'codex', cost: first.cost,
    reason: second.ok ? '' : 'Claude: ' + first.reason + ' / Codex: ' + second.reason };
}

export async function generateText(model, prompt, cwd) {
  const reply = await withFallback({ model, prompt, cwd });
  if (!reply.ok) throw new Error(reply.reason);
  return { text: reply.result, engine: reply.engine };
}
