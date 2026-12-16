import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetAt } from '../orchestrator/cooldown.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { withFallback } from '../orchestrator/fallback.mjs';


function simulate(t, responses) {
  const calls = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  request.cooldownPath = path.join(dir, 'reset');
  t.after(() => { fs.rmSync(request.cooldownPath, { force: true }); fs.rmdirSync(dir); });
  t.mock.method(childProcess, 'spawn', (bin, args, opts) => {

    const call = { bin, args, opts, input: '' };

    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    });
    child.stdin.on('data', data => call.input += data);
    if (args[0] === 'app-server') {
      child.kill = () => child.stdout.end();
      setImmediate(() => {
        const results = [{}, { account: { type: 'chatgpt' } }, { data: [{ model: 'standard', isDefault: true }] }];
        results.forEach((result, i) => child.stdout.write(JSON.stringify({ id: i + 1, result }) + '\n'));
      });
      return child;
    }
    const reply = responses[calls.length];
    calls.push(call);
    setImmediate(() => {
      if (reply.error) child.emit('error', new Error(reply.error));
      child.stderr.end(reply.stderr);
      child.stdout.end((reply.events || []).map(e => JSON.stringify(e)).join('\n'));
      setImmediate(() => child.emit('close', reply.code ?? 0));
    });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return calls;
}

const request = { model: 'sonnet', cwd: 'project', jobDir: 'job', prompt: 'task', system: 'rules' };
const success = { events: [
  { type: 'item.completed', item: { type: 'agent_message', text: 'STATUS: DONE' } },
  { type: 'turn.completed' },
] };

for (const result of ['STATUS: DONE', 'STATUS: FAILED missing files']) {
  test('Claude retains ' + result, async t => {
    const calls = simulate(t, [{ events: [{ type: 'result', result }] }]);
    const r = await withFallback(request);
    assert.equal(calls.length, 1);
    assert.equal(r.ok, result === 'STATUS: DONE');
    assert.equal(r.engine, 'claude:sonnet');
  });
}

test('limit hands off job, rules and cost', async t => {
  const calls = simulate(t, [{ events: [{ type: 'result', result: "You've hit your limit", total_cost_usd: 0.2 }] }, success]);
  const r = await withFallback(request);
  assert.equal(r.engine, 'codex');
  assert.equal(r.cost, 0.2);
  assert.ok(r.ok && !r.limited);
  assert.match(calls[1].input, /rules.*task/s);
  assert.equal(calls[1].opts.cwd, 'project');
  assert.deepEqual(calls[1].args.slice(-4), ['workspace-write', '--add-dir', 'job', '-']);
});

test('missing Claude falls back to read-only chat', async t => {
  const calls = simulate(t, [{ error: 'ENOENT', code: -1 }, success]);
  const r = await withFallback({ prompt: 'hello', model: 'haiku', cooldownPath: request.cooldownPath });
  assert.equal(r.engine, 'codex');
  assert.ok(calls[1].args.includes('read-only'));
});

test('Claude authentication error switches to Codex', async t => {
  simulate(t, [{ code: 1, events: [{ type: 'result', is_error: true, result: 'Not logged in' }] }, success]);
  assert.equal((await withFallback(request)).engine, 'codex');
});

test('both providers down retain wait behavior', async t => {
  simulate(t, [{ stderr: '429 Too Many Requests', code: 1 }, { error: 'ENOENT', code: -1 }]);
  const r = await withFallback(request);
  assert.ok(!r.ok && r.limited);
  assert.match(r.reason, /429.*ENOENT/);
});

test('shared reset skips Claude until expiry', async t => {
  const notice = "You've hit your 5-hour limit · resets 11:20pm (Asia/Singapore)";
  assert.equal(resetAt(notice, Date.parse('2026-12-16T13:00Z')), Date.parse('2026-12-16T15:20Z'));
  const calls = simulate(t, [{ events: [{ type: 'result', result: notice }] }, success, success, { events: [{ type: 'result', result: 'STATUS: DONE' }] }]);
  await withFallback(request);
  assert.equal((await withFallback(request)).engine, 'codex');
  assert.equal(calls[2].args[0], 'exec');
  fs.writeFileSync(request.cooldownPath, '1');
  assert.equal((await withFallback(request)).engine, 'claude:sonnet');
});

test('one credit rejection does not block other Codex requests', async t => {
  const calls = simulate(t, [{ stderr: '429', code: 1 }, { code: 1, events: [{ type: 'turn.failed', error: { message: 'Your workspace is out of credits.' } }] }, success]);
  assert.ok((await withFallback(request)).limited);
  assert.ok((await withFallback(request)).ok);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].args.includes('standard'));
  assert.ok(calls[2].args.includes('service_tier=default'));
});
