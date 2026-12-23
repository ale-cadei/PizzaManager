// app/agent-tools.js + app/pty.js: dagli strumenti MCP alla scheda figlia (piano 110).
// Server HTTP vero, renderer finto; nell'ultimo test anche tmux e pty veri, con un finto agente.
const assert = require('node:assert');
const { test } = require('node:test');
const http = require('node:http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAgentTools } = require('../app/agent-tools');
const { createPtyManager, isPtyAvailable } = require('../app/pty');
const { createProfileStore } = require('../lib/profiles');
const { createHistoryStore } = require('../lib/history');
const { createAccountStore } = require('../lib/accounts');
const { createAgentSignalStore } = require('../lib/agent-signals');
const { detectTmux } = require('../lib/tmux');
const { TOKEN_ENV } = require('../lib/mcp-inject');
const { hashToken } = require('../lib/session-tokens');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ais-tools-'));

function fakeIpc() {
  const handlers = {};
  return { handlers, handle: (ch, fn) => { handlers[ch] = fn; }, on: (ch, fn) => { handlers[ch] = fn; }, call: (ch, v) => handlers[ch]({}, v) };
}

function rpc(port, token, name, args) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { authorization: `Bearer ${token}` } }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null }));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }));
  });
}
const said = (r) => r.body.result.content[0].text;

/** Sessioni finte: quello che app/pty.js offre agli strumenti, senza processi. */
function fakePtys({ viaTmux = true } = {}) {
  const live = [];
  return { live, viaTmux, listLive: async () => live, terminateSession: async (name) => { const i = live.findIndex((s) => s.name === name); if (i >= 0) live.splice(i, 1); return { ok: i >= 0 }; }, sessionOf: (id) => id.replace('tab-', '') };
}

function setup(o = {}) {
  const dir = tmp();
  const ptys = fakePtys(o);
  const ipc = fakeIpc();
  const sent = [];
  const signals = new Map();
  const tools = createAgentTools({
    ipcMain: ipc, ptys: () => ptys, profiles: () => createProfileStore({ dir }), signalStore: () => ({ read: (k) => signals.get(k) || null }),
    sendToRenderer: (ch, v) => { sent.push([ch, v]); if (o.onOpen && ch === 'child-session-open') o.onOpen(v, { ptys, tools }); }, dir, openTimeoutMs: 200,
  });
  return { dir, ptys, ipc, sent, signals, tools };
}

test('spento all inizio: nessun server, nessuno strumento alle sessioni', async () => {
  const s = setup();
  await s.tools.start();
  assert.deepEqual(await s.ipc.call('agent-tools-get'), { available: true, enabled: false, running: false, error: null, claudeProfiles: [{ id: 'claude:default', label: 'Claude Code' }], claudeProfileId: null });
  assert.equal(s.tools.extrasFor({ type: 'claude' }), null);
  await s.tools.stop();
});

test('acceso: la madre riceve indirizzo e token, in tmux va solo l hash; la porta resta', async () => {
  const s = setup();
  try {
    assert.equal((await s.ipc.call('agent-tools-set', { enabled: true })).running, true);
    const x = s.tools.extrasFor({ type: 'claude' });
    assert.equal(x.meta.mcp_hash, hashToken(x.env[TOKEN_ENV]));
    assert.equal(s.tools.extrasFor({ type: 'shell' }), null);
    const { port } = JSON.parse(fs.readFileSync(path.join(s.dir, 'agent-tools.json'), 'utf8'));
    assert.ok(x.args.join(' ').includes(`127.0.0.1:${port}/mcp`));
    await s.ipc.call('agent-tools-set', { enabled: false });
    assert.equal(s.tools.extrasFor({ type: 'claude' }), null);
    await assert.rejects(rpc(port, 'x', 'wait_session', {}), 'spento: nessuno risponde');
    await s.ipc.call('agent-tools-set', { enabled: true });
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'agent-tools.json'), 'utf8')).port, port);
  } finally { await s.tools.stop(); }
});

test('senza tmux non si accende e lo dice', async () => {
  const s = setup({ viaTmux: false });
  const r = await s.ipc.call('agent-tools-set', { enabled: true });
  assert.equal(r.available, false); assert.equal(r.running, false);
  await s.tools.stop();
});

/** Una madre viva col suo token, e un renderer che apre la scheda chiedendo gli extra al main. */
async function withMother(o, fn) {
  const opened = [];
  const s = setup({
    onOpen: (req, { ptys, tools }) => {
      opened.push(req);
      if (o.deaf) return;
      const x = tools.extrasFor({ type: req.type, childRequest: req.childRequest });
      if (o.fail) { tools.childStarted(req.childRequest, { ok: false, error: o.fail }); return; }
      ptys.live.push({ name: 'ais-figlia', type: req.type, cwd: req.cwd, parent: x.meta.parent, task: x.meta.task, resumeId: x.meta.resume_id || null, createdAt: Date.now(), args: x.args });
      tools.childStarted(req.childRequest, { ok: true, session: 'ais-figlia', cwd: req.cwd });
    },
  });
  try {
    await s.ipc.call('agent-tools-set', { enabled: true });
    const x = s.tools.extrasFor({ type: 'claude' });
    s.ptys.live.push({ name: 'ais-madre', type: 'claude', cwd: s.dir, label: 'Madre', profileId: null, accountId: 'acc', mcpHash: x.meta.mcp_hash });
    const port = JSON.parse(fs.readFileSync(path.join(s.dir, 'agent-tools.json'), 'utf8')).port;
    await fn({ ...s, opened, call: (name, args) => rpc(port, x.env[TOKEN_ENV], name, args), port });
  } finally { await s.tools.stop(); }
}

test('dalla chiamata alla scheda: il compito non passa dal renderer se non in breve, e resta nel registro', async () => {
  await withMother({}, async ({ call, opened, ptys, signals, ipc, tools }) => {
    const r = await call('start_session', { agent: 'claude', prompt: 'riga uno\nriga due', name: 'Test' });
    assert.match(said(r), /ais-figlia/);
    const req = opened[0];
    assert.equal(req.type, 'claude'); assert.equal(req.name, 'Test'); assert.equal(req.parent, 'ais-madre'); assert.equal(req.parentLabel, 'Madre');
    assert.equal(req.claudeAccountId, 'acc', 'stesso agente: stesso account della madre');
    assert.ok(req.commandProfileId);
    assert.equal(req.task, 'riga uno riga due');
    const child = ptys.live.find((x) => x.name === 'ais-figlia');
    assert.equal(child.args.at(-1), 'Compito: riga uno\nriga due');
    assert.ok(!child.args.some((a) => a.includes('mcp-config')), 'una figlia non riceve gli strumenti');
    assert.match(child.resumeId, /^[0-9a-f-]{36}$/);
    assert.ok(child.args.includes(`--session-id=${child.resumeId}`));
    assert.equal(req.conversationId, child.resumeId, 'la scheda deve saperlo, o il titolo automatico le dà quello della madre');
    signals.set('ais-figlia', 'running');
    const w = call('wait_session', { id: 'ais-figlia' });
    setTimeout(() => { signals.set('ais-figlia', 'waiting'); tools.noteState('ais-figlia', 'waiting'); }, 30);
    assert.match(said(await w), /^finito/);
    assert.match(said(await call('stop_session', { id: 'ais-figlia' })), /chiusa/i);
    const log = await ipc.call('agent-tools-log');
    assert.deepEqual(log.entries.map((e) => e.event), ['chiusa', 'aperta']);
    assert.equal(log.entries[1].task, 'riga uno\nriga due');
  });
});

test('altro agente: non eredita l account della madre', async () => {
  await withMother({}, async ({ call, opened }) => {
    await call('start_session', { agent: 'codex', prompt: 'x' });
    assert.equal(opened[0].claudeAccountId, null);
    assert.match(opened[0].commandProfileId, /codex/);
  });
});

test('il permesso di Codex arriva dal renderer', async () => {
  await withMother({}, async ({ call, ipc }) => {
    await call('start_session', { agent: 'codex', prompt: 'x' });
    ipc.call('agent-osc-signal', { id: 'tab-ais-figlia', state: 'permission' });
    assert.match(said(await call('wait_session', { id: 'ais-figlia', timeout_s: 2 })), /^chiede/);
    ipc.call('agent-osc-signal', { id: 'tab-ais-figlia', state: 'inventato' });
  });
});

test('la scheda non si apre: errore all agente e nel registro', async () => {
  await withMother({ fail: 'claude non trovato' }, async ({ call, ipc }) => {
    const r = await call('start_session', { agent: 'claude', prompt: 'x' });
    assert.equal(r.body.result.isError, true);
    assert.equal((await ipc.call('agent-tools-log')).entries[0].error, 'claude non trovato');
  });
  await withMother({ deaf: true }, async ({ call }) => {
    assert.match(said(await call('start_session', { agent: 'claude', prompt: 'x' })), /finestra/, 'nessuna finestra risponde');
  });
});

test('madre Codex con due profili Claude: senza scelta si rifiuta, poi vale quella, e il registro la dice', async () => {
  await withMother({}, async ({ dir, ipc, tools, ptys, opened, port }) => {
    const store = createProfileStore({ dir });
    const cfg = store.load();
    cfg.profiles.claude = [{ id: 'claude:p', label: 'Personale', command: 'claude', resumeArgs: '' }, { id: 'claude:l', label: 'Lavoro', command: 'claude', resumeArgs: '' }];
    store.save(cfg);
    const x = tools.extrasFor({ type: 'codex' });
    ptys.live.push({ name: 'ais-codex', type: 'codex', cwd: dir, label: 'C', profileId: 'codex:default', mcpHash: x.meta.mcp_hash });
    const open = () => rpc(port, x.env[TOKEN_ENV], 'start_session', { agent: 'claude', prompt: 'x' });
    assert.equal((await open()).body.result.isError, true);
    assert.equal(opened.length, 0);
    const st = await ipc.call('agent-tools-set', { claudeProfileId: 'claude:l' });
    assert.equal(st.enabled, true, 'la scelta non spegne l interruttore');
    assert.equal(st.claudeProfileId, 'claude:l');
    assert.equal((await ipc.call('agent-tools-set', { enabled: true })).claudeProfileId, 'claude:l', 'e l interruttore non cancella la scelta');
    assert.ok(!(await open()).body.result.isError);
    assert.equal(opened[0].commandProfileId, 'claude:l');
    const [ok, no] = (await ipc.call('agent-tools-log')).entries;
    assert.equal(ok.profile, 'Lavoro'); assert.equal(no.event, 'rifiutata'); assert.match(no.error, /profil/i);
    assert.equal((await ipc.call('agent-tools-set', { claudeProfileId: 'inventato' })).claudeProfileId, null);
  });
});

test('una richiesta di figlia inventata o già usata non apre niente', async () => {
  await withMother({}, async ({ tools, call, opened }) => {
    assert.ok(tools.extrasFor({ type: 'claude', childRequest: 'inventata' }).error);
    await call('start_session', { agent: 'claude', prompt: 'x' });
    assert.ok(tools.extrasFor({ type: 'claude', childRequest: opened[0].childRequest }).error);
  });
});

test('una figlia ripristinata dopo un riavvio non riceve gli strumenti', async () => {
  await withMother({}, async ({ tools }) => {
    const x = tools.extrasFor({ type: 'claude', restored: { parent: 'ais-madre', parentLabel: 'Madre', task: 'x' } });
    assert.deepEqual(x.args, []); assert.equal(x.env[TOKEN_ENV], '');
    assert.deepEqual(x.meta, { parent: 'ais-madre', parent_label: 'Madre', task: 'x' });
  });
});

test('la madre chiama prima che i suoi metadati siano scritti: si aspetta, non si rifiuta', async () => {
  await withMother({}, async ({ tools, ptys, port }) => {
    const x = tools.extrasFor({ type: 'codex' });
    const r = rpc(port, x.env[TOKEN_ENV], 'read_session', { id: 'boh' });
    setTimeout(() => ptys.live.push({ name: 'ais-m2', type: 'codex', cwd: '/', mcpHash: x.meta.mcp_hash }), 150);
    assert.equal((await r).status, 200);
  });
});

test('porta occupata: se ne usa un altra per questa volta, quella delle sessioni vive resta salvata', async () => {
  const s = setup();
  const busy = http.createServer(); await new Promise((r) => busy.listen(0, '127.0.0.1', r));
  const { port } = busy.address();
  fs.writeFileSync(path.join(s.dir, 'agent-tools.json'), JSON.stringify({ enabled: true, port }));
  try {
    const st = await s.tools.start();
    assert.equal(st.running, true); assert.match(st.error, /porta/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'agent-tools.json'), 'utf8')).port, port);
  } finally { await s.tools.stop(); busy.close(); }
});

test('tmux vero: argomenti, ambiente e parentela arrivano alla sessione', async (t) => {
  const socket = `aistest-tools-${process.pid}`;
  const tmux = detectTmux({ socket, confPath: path.join(__dirname, '..', 'app', 'tmux.conf') });
  if (process.platform === 'win32' || !tmux || !isPtyAvailable()) { t.skip('serve tmux e node-pty'); return; }
  const dir = tmp();
  const script = path.join(dir, 'agente.js');
  // Un file per sessione: madre e figlia sono lo stesso finto agente
  fs.writeFileSync(script, `const fs=require('fs');const f=${JSON.stringify(dir)}+'/argv-'+(process.argv.some((a)=>a.startsWith('Compito: '))?'figlia':'madre')+'.json';
    fs.writeFileSync(f+'.tmp',JSON.stringify({argv:process.argv.slice(2),token:process.env.${TOKEN_ENV}}));fs.renameSync(f+'.tmp',f);setTimeout(()=>{},20000);`);
  const profiles = createProfileStore({ dir });
  const cfg = profiles.load();
  cfg.profiles.claude = [{ id: 'claude:t', label: 'Finto', command: `"${process.execPath}" "${script}"`, resumeArgs: '' }];
  profiles.save(cfg);
  const ipc = fakeIpc();
  const signals = createAgentSignalStore({ dir });
  let mgr = null;
  const tools = createAgentTools({
    ipcMain: ipc, ptys: () => mgr, profiles: () => profiles, signalStore: () => signals, dir,
    sendToRenderer: (ch, v) => { if (ch === 'child-session-open') mgr.spawn({ id: 'tab-f', ...v, label: v.name, cols: 80, rows: 24 }); },
  });
  mgr = createPtyManager({ accounts: () => createAccountStore({ dir }), history: () => createHistoryStore({ dir }), profiles, sendToRenderer: () => {}, tmux, signalStore: () => signals, agentTools: tools });
  const read = async (who) => {
    const f = path.join(dir, `argv-${who}.json`);
    for (let i = 0; i < 200 && !fs.existsSync(f); i += 1) await new Promise((r) => setTimeout(r, 25));
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  };
  try {
    await ipc.call('agent-tools-set', { enabled: true });
    const m = await mgr.spawn({ id: 'tab-m', type: 'claude', cwd: dir, commandProfileId: 'claude:t', label: 'Madre', cols: 80, rows: 24 });
    assert.equal(m.ok, true, m.error);
    const mother = await read('madre');
    assert.ok(mother.token, 'la madre ha il suo token');
    if (process.platform === 'linux') {
      const pid = require('child_process').execFileSync(tmux.bin, ['-L', socket, 'display-message', '-p', '#{pid}'], { encoding: 'utf8' }).trim();
      assert.ok(!fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(mother.token), 'il token non si legge fra i processi');
    }
    const { port } = JSON.parse(fs.readFileSync(path.join(dir, 'agent-tools.json'), 'utf8'));
    const r = await rpc(port, mother.token, 'start_session', { agent: 'claude', prompt: 'conta\nfino a tre' });
    assert.ok(!r.body.result.isError, said(r));
    const child = await read('figlia');
    assert.equal(child.argv.at(-1), 'Compito: conta\nfino a tre');
    assert.equal(child.token, '', 'il token della madre non passa');
    assert.ok(!child.argv.some((a) => a.includes('mcp-config')));
    const live = await mgr.listLive();
    const f = live.find((s) => s.parent === m.session);
    assert.equal(f.task, 'conta fino a tre'); assert.equal(f.parentLabel, 'Madre');
    signals.ensureDir(); fs.writeFileSync(signals.pathFor(f.name), 'waiting');
    assert.match(said(await rpc(port, mother.token, 'wait_session', { id: f.name })), /^finito/);
    assert.ok(!(await rpc(port, mother.token, 'stop_session', { id: f.name })).body.result.isError);
    assert.equal((await mgr.listLive()).length, 1);
    assert.match(said(await rpc(port, mother.token, 'wait_session', { id: f.name })), /^chiusa/);
  } finally {
    await tools.stop();
    mgr.closeAll();
    require('child_process').spawnSync(tmux.bin, ['-L', socket, 'kill-server']);
  }
});
