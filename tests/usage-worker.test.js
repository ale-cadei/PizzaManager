'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test: ok } = require('node:test');

const { createUsageWorker, applyLoginPath, threadEnv } = require('../lib/usage/usage-worker');

/* ---------- Il thread dei consumi (lib/usage/usage-worker.js) ----------
   Senza `dir` non c'è quota dal server: nessun test tocca la rete. Con `home`
   le conversazioni sono quelle finte e opencode non si lancia. */

const answer = (id, tokens) => JSON.stringify({
  type: 'assistant', timestamp: new Date().toISOString(), sessionId: 's1', cwd: '/x', requestId: 'r' + id,
  message: { id: 'm' + id, model: 'claude-opus-5', usage: { input_tokens: tokens, output_tokens: 1 } },
}) + '\n';

async function withWorker(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ais-usage-worker-'));
  const project = path.join(home, '.claude', 'projects', '-x');
  fs.mkdirSync(project, { recursive: true });
  const w = createUsageWorker({ home });
  try {
    await fn(w, path.join(project, 's1.jsonl'));
  } finally {
    await w.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
}

ok('consumi: il conto vero torna attraverso il thread', () => withWorker(async (w, file) => {
  fs.writeFileSync(file, answer(1, 100));
  const r = await w.collect({ active: { source: 'claude', sessionId: 's1' } });
  assert.strictEqual(r.ok, true, r.error || '');
  assert.strictEqual(r.usage.week.totals.count, 1);
  assert.strictEqual(r.usage.sources.claude.events, 1);
}));

ok('consumi: il thread resta vivo e al giro dopo vede le righe nuove', () => withWorker(async (w, file) => {
  fs.writeFileSync(file, answer(1, 100));
  await w.collect();
  fs.appendFileSync(file, answer(2, 50));
  const r = await w.collect();
  assert.strictEqual(r.usage.week.totals.count, 2);
}));

ok('consumi: richieste sovrapposte, a ognuna la sua risposta', () => withWorker(async (w, file) => {
  fs.writeFileSync(file, answer(1, 100));
  const [mine, none] = await Promise.all([
    w.collect({ active: { source: 'claude', sessionId: 's1' } }),
    w.collect({ active: { source: 'claude', sessionId: 'altra' } }),
  ]);
  assert.strictEqual(mine.usage.session.count, 1);
  assert.strictEqual(none.usage.session.count, 0);
}));

ok('consumi: una richiesta non inviabile torna come errore, non come eccezione', () => withWorker(async (w) => {
  const r = await w.collect({ active: () => {} });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.usage, null);
  assert.ok(r.error);
}));

ok('consumi: chiudere il thread risponde a chi aspetta, e dopo si riparte', () => withWorker(async (w, file) => {
  fs.writeFileSync(file, answer(1, 100));
  const waiting = w.collect();
  await w.close();
  assert.strictEqual((await waiting).ok, false);
  assert.strictEqual((await w.collect()).ok, true);
}));

ok('consumi: il PATH della shell di login sostituisce quello del thread, comunque si chiami', () => {
  assert.deepStrictEqual(applyLoginPath({ Path: 'C:\\vecchio', HOME: '/h' }, 'C:\\nuovo'), { HOME: '/h', PATH: 'C:\\nuovo' });
  assert.deepStrictEqual(applyLoginPath({ PATH: '/bin' }, ''), { PATH: '/bin' }, 'senza PATH noto resta quello che c è');
});

ok('consumi: il PATH mandato dal main è quello con cui il thread cerca opencode', () => withWorker(async (w) => {
  const r = await w.collect({ loginPath: '/finta/di/nvm/bin' });
  assert.ok(r.usage.sources.opencode.error.includes('/finta/di/nvm/bin'), r.usage.sources.opencode.error);
}));

ok('consumi: su Windows le variabili si trovano comunque siano scritte, come nel main', () => {
  const win = threadEnv({ UserProfile: 'C:\\u', Path: 'C:\\v' }, 'C:\\n', { platform: 'win32' });
  assert.strictEqual(win.userprofile, 'C:\\u');
  assert.strictEqual(win.Path, 'C:\\n');
  assert.strictEqual(win.MANCA, undefined);
  assert.deepStrictEqual({ ...win }, { UserProfile: 'C:\\u', PATH: 'C:\\n' });
  assert.strictEqual(threadEnv({ Home: '/h' }, '', { platform: 'linux' }).HOME, undefined, 'su Unix le maiuscole contano');
});
