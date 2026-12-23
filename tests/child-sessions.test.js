// lib/child-sessions.js: le regole dei quattro strumenti, senza tmux né agenti (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const { createChildSessions, TOOLS, MAX_CHILDREN } = require('../lib/child-sessions');

const MOTHER = { id: 'm1', type: 'claude', cwd: '/p', label: 'Madre' };
const OTHER = { id: 'm2', type: 'codex', cwd: '/p', label: 'Altra' };

/** Un motore in memoria: stesso contratto di quello vero, stato deciso dal test. */
function fakeEngine() {
  const live = new Map();
  let n = 0;
  return {
    live, started: [],
    children: async (mother) => [...live.values()].filter((s) => s.parent === mother).map(({ id, type }) => ({ id, type })),
    async start(o) {
      this.started.push(o);
      if (this.failWith) return { ok: false, error: this.failWith };
      const id = `f${n += 1}`;
      live.set(id, { id, type: o.agent, parent: o.mother.id, state: 'running', messages: [] });
      return { ok: true, id, cwd: o.cwd };
    },
    state: async (id) => (live.has(id) ? live.get(id).state : 'gone'),
    messages: async (id) => ({ ok: true, messages: live.get(id).messages }),
    async stop(id) { return { ok: live.delete(id) }; },
  };
}

function setup(extra = {}) {
  const engine = fakeEngine();
  const log = [];
  const c = createChildSessions({
    engine, log: { append: (e) => log.push(e) }, pollMs: 5,
    prepareWorktree: async ({ branch }) => ({ ok: true, cwd: `/p.worktrees/${branch}`, notes: ['2 file modificati non ci sono'] }), ...extra,
  });
  const call = (name, args, caller = MOTHER, signal = new AbortController().signal) => c.call(name, args, { caller, signal });
  return { engine, log, c, call };
}
const text = (r) => r.content.map((x) => x.text).join('\n');

test('quattro strumenti, e nessuno accetta opzioni o permessi', () => {
  assert.deepEqual(TOOLS.map((t) => t.name), ['start_session', 'wait_session', 'read_session', 'stop_session']);
  assert.deepEqual(Object.keys(TOOLS[0].inputSchema.properties).sort(), ['agent', 'name', 'prompt', 'worktree']);
  assert.ok(TOOLS.every((t) => t.inputSchema.additionalProperties === false));
});

test('start: apre nella cartella della madre, dice id e cartella, e lascia traccia', async () => {
  const { engine, log, call } = setup();
  const r = await call('start_session', { agent: 'codex', prompt: 'scrivi i test', name: 'Test' });
  assert.ok(!r.isError, text(r));
  assert.match(text(r), /f1/); assert.match(text(r), /\/p/);
  assert.equal(engine.started[0].cwd, '/p');
  assert.equal(log.length, 1);
  assert.deepEqual({ ...log[0] }, { event: 'aperta', mother: 'm1', motherLabel: 'Madre', motherType: 'claude', child: 'f1', agent: 'codex', name: 'Test', task: 'scrivi i test', cwd: '/p', worktree: null, profile: null, error: null });
});

test('start con worktree: lavora lì e avvisa di cosa non c è', async () => {
  const { engine, log, call } = setup();
  const r = await call('start_session', { agent: 'claude', prompt: 'x', worktree: 'feat-a' });
  assert.equal(engine.started[0].cwd, '/p.worktrees/feat-a');
  assert.match(text(r), /2 file modificati/);
  assert.equal(log[0].worktree, 'feat-a');
});

test('start: se il worktree nasce ma la sessione no, lo dice e lo traccia', async () => {
  const { engine, log, call } = setup();
  engine.failWith = 'codex non trovato';
  const r = await call('start_session', { agent: 'codex', prompt: 'x', worktree: 'feat-a' });
  assert.equal(r.isError, true);
  assert.match(text(r), /codex non trovato/); assert.match(text(r), /\/p\.worktrees\/feat-a/);
  assert.equal(log[0].event, 'rifiutata'); assert.equal(log[0].error, 'codex non trovato');
});

test('start: argomenti sbagliati → errore leggibile, niente aperto, traccia del rifiuto', async () => {
  const { engine, log, call } = setup();
  for (const args of [{}, { agent: 'shell', prompt: 'x' }, { agent: 'claude', prompt: ' ' }, { agent: 'claude', prompt: 'x', worktree: 3 },
    { agent: 'claude', prompt: 'x', args: ['--dangerously-skip-permissions'] }, null]) {
    assert.equal((await call('start_session', args)).isError, true, JSON.stringify(args));
  }
  assert.equal(engine.started.length, 0);
  assert.equal(log.length, 6);
  assert.ok(log.every((e) => e.event === 'rifiutata' && e.error));
});

test('al massimo quattro figlie vive, anche chieste tutte insieme', async () => {
  const { engine, call } = setup();
  const rs = await Promise.all(Array.from({ length: MAX_CHILDREN + 2 }, () => call('start_session', { agent: 'claude', prompt: 'x' })));
  assert.equal(rs.filter((r) => !r.isError).length, 4);
  assert.match(text(rs.find((r) => r.isError)), /4/);
  assert.ok(!(await call('start_session', { agent: 'claude', prompt: 'x' }, OTHER)).isError, 'il limite è per madre');
  engine.live.delete('f1');
  assert.ok(!(await call('start_session', { agent: 'claude', prompt: 'x' })).isError, 'una chiusa libera il posto');
});

test('ognuno vede solo le sue figlie', async () => {
  const { engine, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  for (const t of ['wait_session', 'read_session', 'stop_session']) {
    assert.equal((await call(t, { id: 'f1' }, OTHER)).isError, true, t);
    assert.equal((await call(t, { id: 'm1' })).isError, true, `${t} su se stessa`);
  }
  assert.ok(engine.live.has('f1'));
});

test('wait: finito, chiede, chiusa', async () => {
  const { engine, c, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  engine.live.get('f1').state = 'waiting';
  assert.match(text(await call('wait_session', { id: 'f1' })), /^finito/);
  engine.live.get('f1').state = 'permission';
  assert.match(text(await call('wait_session', { id: 'f1' })), /^chiede/);
  engine.live.get('f1').state = 'running';
  const w = call('wait_session', { id: 'f1' });
  setTimeout(() => { engine.live.delete('f1'); c.noteState('f1', 'gone'); }, 10);
  assert.match(text(await w), /^chiusa/);
});

test('wait: chiusa anche se è sparita prima di chiedere', async () => {
  const { engine, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  engine.live.delete('f1');
  assert.match(text(await call('wait_session', { id: 'f1' })), /^chiusa/);
});

test('wait: il segnale sveglia subito, senza aspettare il controllo periodico', async () => {
  const { engine, c, call } = setup({ pollMs: 60000 });
  await call('start_session', { agent: 'claude', prompt: 'x' });
  const w = call('wait_session', { id: 'f1' });
  setTimeout(() => { engine.live.get('f1').state = 'waiting'; c.noteState('f1', 'waiting'); }, 10);
  assert.match(text(await w), /^finito/);
});

test('wait: il permesso di Codex lo sa solo il segnale, e si dice una volta', async () => {
  const { engine, c, call } = setup();
  await call('start_session', { agent: 'codex', prompt: 'x' });
  c.noteState('f1', 'permission');
  assert.match(text(await call('wait_session', { id: 'f1' })), /^chiede/);
  assert.match(text(await call('wait_session', { id: 'f1', timeout_s: 1 })), /^al lavoro/);
  engine.live.get('f1').state = 'waiting';
  assert.match(text(await call('wait_session', { id: 'f1' })), /^finito/);
});

test('wait: il tempo massimo è dieci minuti', async () => {
  const delays = [];
  const { call } = setup({ setTimer: (fn, ms) => { delays.push(ms); return setTimeout(fn, 1); } });
  await call('start_session', { agent: 'claude', prompt: 'x' });
  await call('wait_session', { id: 'f1', timeout_s: 99999 });
  await call('wait_session', { id: 'f1' });
  assert.equal(Math.max(...delays), 600000);
  assert.equal((await call('wait_session', { id: 'f1', timeout_s: 'molto' })).isError, true);
});

test('wait: se il client se ne va l attesa finisce', async () => {
  const { call } = setup({ pollMs: 60000 });
  await call('start_session', { agent: 'claude', prompt: 'x' });
  const ac = new AbortController();
  const w = call('wait_session', { id: 'f1' }, MOTHER, ac.signal);
  setTimeout(() => ac.abort(), 10);
  assert.match(text(await w), /^al lavoro/);
});

test('read: gli ultimi messaggi, con un tetto', async () => {
  const { engine, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  engine.live.get('f1').messages = [1, 2, 3, 4, 5].map((i) => ({ role: i % 2 ? 'user' : 'assistant', text: `msg${i}` }));
  const r = text(await call('read_session', { id: 'f1', last: 2 }));
  assert.ok(!r.includes('msg3') && r.includes('msg4') && r.includes('msg5'));
  engine.live.get('f1').messages = [{ role: 'assistant', text: 'inizio' + 'x'.repeat(100000) + 'fine' }];
  const long = text(await call('read_session', { id: 'f1' }));
  assert.ok(long.length < 45000 && long.includes('fine') && !long.includes('inizio') && /tagliat/.test(long));
  engine.live.get('f1').messages = [];
  assert.match(text(await call('read_session', { id: 'f1' })), /ancora/);
  assert.equal((await call('read_session', { id: 'f1', last: 0 })).isError, true);
});

test('stop: chiude e lascia traccia', async () => {
  const { engine, log, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  assert.ok(!(await call('stop_session', { id: 'f1' })).isError);
  assert.equal(engine.live.size, 0);
  assert.equal(log[1].event, 'chiusa'); assert.equal(log[1].child, 'f1'); assert.equal(log[1].mother, 'm1');
});

test('un registro che non si scrive non perde la sessione appena aperta', async () => {
  const oldError = console.error; let said = 0; console.error = () => { said += 1; };
  try {
    const { call } = setup({ log: { append() { throw new Error('disco pieno'); } } });
    assert.ok(!(await call('start_session', { agent: 'claude', prompt: 'x' })).isError);
    assert.equal(said, 1);
  } finally { console.error = oldError; }
});

test('worktree col separatore dei metadati: rifiutato, o la figlia perderebbe la parentela', async () => {
  const { engine, call } = setup();
  assert.equal((await call('start_session', { agent: 'claude', prompt: 'x', worktree: 'a<|>b' })).isError, true);
  assert.equal(engine.started.length, 0);
});

test('wait: un errore passeggero del motore non interrompe l attesa', async () => {
  const { engine, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x' });
  let n = 0;
  engine.state = async () => { n += 1; if (n < 3) throw new Error('tmux non risponde'); return 'waiting'; };
  assert.match(text(await call('wait_session', { id: 'f1' })), /^finito/);
});

test('un client che si stacca non fa dimenticare il permesso chiesto', async () => {
  const { c, call } = setup();
  await call('start_session', { agent: 'codex', prompt: 'x' });
  c.noteState('f1', 'permission');
  c.noteState('f1', 'gone');
  await new Promise((r) => setTimeout(r, 10));
  assert.match(text(await call('wait_session', { id: 'f1', timeout_s: 0.05 })), /^chiede/);
});

test('registro: una figlia chiusa dall utente lascia traccia, una volta; con stop resta solo «chiusa»', async () => {
  const { engine, log, c, call } = setup();
  await call('start_session', { agent: 'claude', prompt: 'x', name: 'Uno' });
  c.noteState('f1', 'gone'); // staccata: ancora viva
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(log.map((e) => e.event), ['aperta']);
  await engine.stop('f1');
  c.noteState('f1', 'gone'); c.noteState('f1', 'gone');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(log.map((e) => e.event), ['aperta', 'finita']);
  assert.equal(log[1].name, 'Uno'); assert.equal(log[1].child, 'f1');
  await call('start_session', { agent: 'claude', prompt: 'x' });
  await call('stop_session', { id: 'f2' });
  c.noteState('f2', 'gone');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(log.map((e) => e.event), ['aperta', 'finita', 'aperta', 'chiusa']);
});

test('registro: un compito rifiutato perché enorme non lo gonfia', async () => {
  const { log, call } = setup({ promptProblem: () => 'troppo lungo' });
  await call('start_session', { agent: 'claude', prompt: 'x'.repeat(200000), name: 'n'.repeat(5000) });
  assert.ok(JSON.stringify(log[0]).length < 10000);
});
