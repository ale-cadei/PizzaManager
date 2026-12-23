// Token, iniezione, registro, impostazioni, worktree e conversazioni delle sessioni figlie (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const { execFileSync } = require('node:child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createToken, hashToken, findByToken } = require('../lib/session-tokens');
const { toolsInjection, childInjection, childProfile, taskSummary, TOKEN_ENV, MAX_PROMPT_BYTES, promptProblem } = require('../lib/mcp-inject');
const { createChildLog } = require('../lib/child-log');
const { createAgentToolsStore } = require('../lib/agent-tools-store');
const { prepareWorktree } = require('../lib/child-worktree');
const { readChildMessages, codexTurnState, findCodexConversation } = require('../lib/child-transcript');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ais-child-'));

test('token: casuale, e in tmux va solo il suo hash', () => {
  const a = createToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, createToken());
  assert.match(hashToken(a), /^[0-9a-f]{64}$/);
  const sessions = [{ name: 's1', mcpHash: hashToken(createToken()) }, { name: 's2', mcpHash: hashToken(a) }, { name: 's3', mcpHash: null }];
  assert.equal(findByToken(sessions, a).name, 's2');
  assert.equal(findByToken(sessions, 'altro'), null);
  assert.equal(findByToken(sessions, ''), null);
  assert.equal(findByToken(sessions, undefined), null);
});

test('una figlia non viene mai riconosciuta: un solo livello', () => {
  const t = createToken();
  assert.equal(findByToken([{ name: 'f', parent: 'madre', mcpHash: hashToken(t) }], t), null);
});

test('iniezione Claude: token solo nell ambiente, strumenti autorizzati, attesa oltre i 10 minuti', () => {
  const r = toolsInjection('claude', { port: 4321, token: 'SEGRETO' });
  assert.equal(r.env[TOKEN_ENV], 'SEGRETO');
  assert.ok(!r.args.join(' ').includes('SEGRETO'), 'gli argomenti si leggono con ps');
  const cfg = JSON.parse(r.args.find((a) => a.startsWith('--mcp-config=')).slice('--mcp-config='.length)).mcpServers.pizzamanager;
  assert.equal(cfg.url, 'http://127.0.0.1:4321/mcp');
  assert.equal(cfg.headers.Authorization, `Bearer \${${TOKEN_ENV}}`);
  assert.ok(cfg.timeout > 600000);
  assert.ok(r.args.includes('--allowedTools=mcp__pizzamanager__start_session,mcp__pizzamanager__wait_session,mcp__pizzamanager__read_session,mcp__pizzamanager__stop_session'));
});

test('iniezione Codex: solo il nostro server è autorizzato', () => {
  const r = toolsInjection('codex', { port: 4321, token: 'SEGRETO' });
  assert.equal(r.env[TOKEN_ENV], 'SEGRETO');
  const values = r.args.filter((a) => a !== '-c');
  assert.ok(values.every((v) => v.startsWith('mcp_servers.pizzamanager.')));
  assert.ok(values.includes(`mcp_servers.pizzamanager.bearer_token_env_var="${TOKEN_ENV}"`));
  assert.ok(values.includes('mcp_servers.pizzamanager.default_tools_approval_mode="approve"'));
  assert.ok(Number(values.find((v) => v.includes('tool_timeout_sec')).split('=')[1]) > 600);
});

test('gli altri tipi non ricevono gli strumenti', () => {
  for (const type of ['shell', 'opencode', 'antigravity', 'copilot']) {
    assert.deepEqual(toolsInjection(type, { port: 1, token: 't' }), { args: [], env: {} });
  }
});

test('figlia: il compito è l ultimo argomento, non un opzione né un comando, e il token della madre non passa', () => {
  const claude = childInjection('claude', { prompt: '--help', conversationId: 'u-1' });
  assert.deepEqual(claude.args, ['--session-id=u-1', 'Compito: --help']);
  assert.equal(claude.env[TOKEN_ENV], '');
  assert.deepEqual(childInjection('codex', { prompt: '/quit' }).args, ['Compito: /quit']);
});

test('figlia su Windows: gli a capo diventano spazi, cmd.exe taglierebbe lì', () => {
  assert.deepEqual(childInjection('codex', { prompt: 'uno\r\ndue\ntre', platform: 'win32' }).args, ['Compito: uno due tre']);
  assert.deepEqual(childInjection('codex', { prompt: 'uno\ndue', platform: 'linux' }).args, ['Compito: uno\ndue']);
});

test('promptProblem: vuoto, NUL, troppo lungo (in byte)', () => {
  assert.equal(promptProblem('fai i test'), null);
  assert.match(promptProblem('  '), /vuoto/);
  assert.match(promptProblem(3), /vuoto/);
  assert.match(promptProblem('a\0b'), /caratter/);
  assert.equal(promptProblem('a'.repeat(MAX_PROMPT_BYTES)), null);
  assert.match(promptProblem('è'.repeat(MAX_PROMPT_BYTES / 2 + 1)), /file/);
});

test('profilo: stesso agente → quello della madre, mai un altro', () => {
  const cfg = { version: 1, profiles: { claude: [{ id: 'c1' }, { id: 'c2' }], codex: [{ id: 'x1' }, { id: 'x2' }] } };
  const pick = (mother, agent, chosen) => childProfile(cfg, mother, agent, chosen);
  assert.equal(pick({ type: 'claude', profileId: 'c2' }, 'claude', 'c1').profile.id, 'c2', 'la scelta per Codex non tocca una madre Claude');
  assert.equal(pick({ type: 'claude', profileId: 'c2' }, 'codex').profile.id, 'x1');
  assert.ok(pick({ type: 'claude', profileId: 'tolto' }, 'claude', 'c1').error, 'mai ripiegare su permessi diversi');
});

test('profilo: Codex apre Claude solo con quello scelto; con più profili e nessuna scelta si rifiuta', () => {
  const two = { profiles: { claude: [{ id: 'personale' }, { id: 'lavoro' }] } };
  const codex = { type: 'codex', profileId: 'x1' };
  assert.equal(childProfile(two, codex, 'claude', 'lavoro').profile.id, 'lavoro');
  assert.match(childProfile(two, codex, 'claude', null).error, /Sessioni aperte dagli agenti/);
  assert.ok(childProfile(two, codex, 'claude', 'tolto').error, 'il profilo scelto non c è più');
  const one = { profiles: { claude: [{ id: 'solo' }] } };
  assert.equal(childProfile(one, codex, 'claude', null).profile.id, 'solo', 'con uno solo non c è niente da scegliere');
  assert.equal(childProfile(one, codex, 'claude', 'tolto').profile.id, 'solo');
  assert.ok(childProfile({ profiles: {} }, codex, 'claude', null).error);
});

test('taskSummary: una riga sola, senza il separatore di tmux', () => {
  assert.equal(taskSummary(' uno\n due <|> tre '), 'uno due tre');
  assert.ok(taskSummary('x'.repeat(5000)).length <= 300);
});

test('registro: privato, dal più recente, con un tetto', () => {
  const dir = tmp();
  const log = createChildLog({ dir, max: 3, now: () => 1000 });
  for (let i = 1; i <= 5; i += 1) log.append({ event: 'aperta', child: `s${i}`, task: 'riga\ncon a capo' });
  const list = log.list();
  assert.deepEqual(list.map((e) => e.child), ['s5', 's4', 's3']);
  assert.equal(list[0].at, 1000);
  assert.equal(list[0].task, 'riga\ncon a capo');
  if (process.platform !== 'win32') assert.equal(fs.statSync(log.file).mode & 0o777, 0o600);
});

test('registro: una riga rovinata non nasconde le altre', () => {
  const log = createChildLog({ dir: tmp() });
  log.append({ event: 'aperta', child: 'a' });
  fs.appendFileSync(log.file, '{rotta\n');
  log.append({ event: 'chiusa', child: 'a' });
  assert.deepEqual(log.list().map((e) => e.event), ['chiusa', 'aperta']);
});

test('impostazioni: spento finché non lo si accende, la porta si ricorda', () => {
  const dir = tmp();
  const store = createAgentToolsStore({ dir });
  assert.deepEqual(store.load(), { enabled: false, port: 0, claudeProfileId: null });
  store.save({ enabled: true });
  store.save({ port: 4321 });
  assert.deepEqual(createAgentToolsStore({ dir }).load(), { enabled: true, port: 4321, claudeProfileId: null });
  fs.writeFileSync(store.file, '{"enabled":"si","port":99999999}');
  assert.deepEqual(store.load(), { enabled: false, port: 0, claudeProfileId: null }, 'valori strani: spento');
});

test('worktree: parte dal commit della madre e dice cosa manca', async () => {
  const root = path.join(tmp(), 'prog');
  fs.mkdirSync(root);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: root, stdio: 'pipe' }).toString();
  git('init', '-b', 'main'); fs.writeFileSync(path.join(root, 'a.txt'), 'a'); git('add', '.'); git('commit', '-m', 'uno');
  fs.writeFileSync(path.join(root, 'a.txt'), 'b');
  const r = await prepareWorktree({ cwd: root, branch: 'feat/test' });
  assert.equal(r.ok, true, r.error);
  assert.ok(fs.existsSync(path.join(r.cwd, 'a.txt')));
  assert.equal(fs.readFileSync(path.join(r.cwd, 'a.txt'), 'utf8'), 'a');
  assert.ok(r.notes.some((n) => /1 file/.test(n)), JSON.stringify(r.notes));
  // da dentro un worktree: stesso progetto, base = il branch della madre
  const nested = await prepareWorktree({ cwd: r.cwd, branch: 'feat/altro' });
  assert.equal(nested.ok, true, nested.error);
  assert.equal(path.dirname(nested.cwd), path.dirname(r.cwd), 'accanto agli altri, non annidato');
  assert.equal((await prepareWorktree({ cwd: root, branch: '--force' })).ok, false);
});

test('worktree fuori da un repository: errore, non una cartella qualsiasi', async () => {
  assert.equal((await prepareWorktree({ cwd: tmp(), branch: 'x' })).ok, false);
});

const line = (o) => JSON.stringify(o);
const ev = (payload) => line({ timestamp: '2026-12-23T09:00:00Z', type: 'event_msg', payload });
const said = (type, text) => ev({ type: 'item_completed', item: { type, content: [{ type: 'text', text }] } });

test('codexTurnState: finito dopo task_complete, al lavoro se ne è partito un altro', () => {
  assert.equal(codexTurnState([]), 'running');
  assert.equal(codexTurnState([ev({ type: 'task_started' })]), 'running');
  assert.equal(codexTurnState([ev({ type: 'task_started' }), ev({ type: 'task_complete' }), ev({ type: 'token_count' })]), 'waiting');
  assert.equal(codexTurnState([ev({ type: 'task_complete' }), ev({ type: 'task_started' })]), 'running');
  assert.equal(codexTurnState([ev({ type: 'task_started' }), ev({ type: 'turn_aborted' })]), 'waiting');
});

function codexRollout(home, id, { cwd, at, prompt, answer = 'fatto' }) {
  const dir = path.join(home, '.codex', 'sessions', '2026', '12', '23');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rollout-x-${id}.jsonl`);
  fs.writeFileSync(file, [line({ type: 'session_meta', payload: { id, cwd, timestamp: new Date(at).toISOString() } }), said('UserMessage', prompt), said('AgentMessage', answer), ev({ type: 'task_complete' })].join('\n') + '\n');
  return file;
}
const ID = (n) => `00000000-0000-4000-8000-00000000000${n}`;

test('conversazione Codex: cartella, compito e ora di nascita; mai quella di un altra figlia', () => {
  const home = tmp();
  const now = Date.now();
  codexRollout(home, ID(1), { cwd: '/p', at: now - 3600e3, prompt: 'Compito: conta' });
  codexRollout(home, ID(2), { cwd: '/altro', at: now, prompt: 'Compito: conta' });
  codexRollout(home, ID(3), { cwd: '/p', at: now, prompt: 'Compito: altro' });
  const mine = codexRollout(home, ID(4), { cwd: '/p', at: now, prompt: 'Compito: conta' });
  const q = { cwd: '/p', task: 'conta', startedAt: now - 1000, home };
  assert.deepEqual(findCodexConversation(q), { id: ID(4), file: mine });
  assert.equal(findCodexConversation({ ...q, exclude: [ID(4)] }), null);
  assert.equal(findCodexConversation({ ...q, home: tmp() }), null, 'nessuna cartella di Codex');
});

test('readChildMessages: Claude nella sua cartella di configurazione, Codex dal rollout', async () => {
  const configDir = tmp();
  const proj = path.join(configDir, 'projects', '-p');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, `${ID(5)}.jsonl`), [
    line({ type: 'user', message: { role: 'user', content: 'Compito: ciao' } }),
    line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'eccomi' }] } }),
  ].join('\n'));
  const c = await readChildMessages({ type: 'claude', conversationId: ID(5), configDir });
  assert.deepEqual(c.messages.map((m) => m.text), ['Compito: ciao', 'eccomi']);
  assert.equal((await readChildMessages({ type: 'claude', conversationId: ID(6), configDir })).ok, false);
  assert.equal((await readChildMessages({ type: 'claude', conversationId: '../../x', configDir })).ok, false);

  const home = tmp();
  codexRollout(home, ID(7), { cwd: '/p', at: Date.now(), prompt: 'Compito: conta', answer: 'tre' });
  const x = await readChildMessages({ type: 'codex', conversationId: ID(7), home });
  assert.deepEqual(x.messages.map((m) => m.text), ['Compito: conta', 'tre']);
});
