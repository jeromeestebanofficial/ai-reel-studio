import test from 'node:test';
import assert from 'node:assert/strict';
import { currentStep } from '../server/workers.mjs';

test('last switch wins even after subsequent tool events', () => {
  const log = [
    { type: 'activity', agent: 'editor', text: 'engine: Claude sonnet' },
    { type: 'activity', agent: 'editor', text: 'Claude unavailable or at limit, switching to Codex' },
    { type: 'activity', agent: 'editor', text: 'Codex: command_execution' },
  ].map(e => JSON.stringify(e)).join('\n');
  assert.deepEqual(currentStep(log), { agent: 'editor', engine: 'Codex' });
  assert.equal(currentStep(log + '\n{"type":"agent","agent":"editor","state":"idle"}').engine, null);
  assert.equal(currentStep(log + '\n{"type":"activity","agent":"qa","engine":"Claude haiku"}').engine, 'Claude haiku');
});
