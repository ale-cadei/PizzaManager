const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { execFileSync } = require('child_process');
const assert = require('node:assert');
const { test: ok } = require('node:test');

/* I worktree creati o tolti fuori dall'app (docs/plans/107): si osserva
   `.git/worktrees`, che git tocca chiunque sia a chiederglielo. */
const { createWorktreeWatch } = require('../lib/worktree-watch');

const DEBOUNCE = 20;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => sleep(DEBOUNCE * 4);

/* fs.watch finto: gli eventi li decide il test. Come quello vero lancia se la
   cartella non c'è. */
function fakeWatch() {
  const watchers = [];
  const watchFn = (p, listener) => {
    if (!fs.existsSync(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    const w = new EventEmitter();
    w.path = p;
    w.closed = false;
    w.close = () => { w.closed = true; };
    w.on('change', listener);
    watchers.push(w);
    return w;
  };
  const live = (p) => watchers.filter((w) => !w.closed && (!p || w.path === p));
  const fire = (p, name, event = 'rename') => live(p).forEach((w) => w.emit('change', event, name));
  return { watchers, watchFn, live, fire };
}

function project(t, { worktrees = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aisess-wtwatch-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = path.join(root, '.git');
  const wt = path.join(git, 'worktrees');
  fs.mkdirSync(git);
  if (worktrees) fs.mkdirSync(wt);
  return { root, git, wt };
}

function setup(t) {
  const fake = fakeWatch();
  const seen = [];
  const watch = createWorktreeWatch({ onChange: (root) => seen.push(root), debounceMs: DEBOUNCE, watchFn: fake.watchFn });
  t.after(() => watch.close());
  return { fake, seen, watch };
}

ok('worktree-watch: il primo worktree si vede, e da lì si osserva la cartella', async (t) => {
  const p = project(t);
  const { fake, seen, watch } = setup(t);
  watch.set([p.root]);
  assert.strictEqual(fake.live(p.wt).length, 0);
  fs.mkdirSync(p.wt);
  fake.fire(p.git, 'worktrees');
  await settle();
  assert.deepStrictEqual(seen, [p.root]);
  assert.strictEqual(fake.live(p.wt).length, 1, 'i worktree successivi non si vedrebbero');
});

ok('worktree-watch: più eventi ravvicinati diventano una notifica sola', async (t) => {
  const p = project(t, { worktrees: true });
  const { fake, seen, watch } = setup(t);
  watch.set([p.root]);
  fake.fire(p.wt, 'a'); fake.fire(p.wt, 'b'); fake.fire(p.wt, 'b', 'change');
  await settle();
  assert.deepStrictEqual(seen, [p.root]);
});

ok('worktree-watch: commit, stage e git status non fanno partire niente', async (t) => {
  const p = project(t, { worktrees: true });
  const { fake, seen, watch } = setup(t);
  watch.set([p.root]);
  for (const name of ['index.lock', 'index', 'HEAD', 'packed-refs.lock', 'COMMIT_EDITMSG']) fake.fire(p.git, name);
  await settle();
  assert.deepStrictEqual(seen, []);
});

ok('worktree-watch: tolto l ultimo e ricreato, la cartella nuova si osserva di nuovo', async (t) => {
  const p = project(t, { worktrees: true });
  const { fake, seen, watch } = setup(t);
  watch.set([p.root]);
  fs.rmdirSync(p.wt);
  fake.fire(p.git, 'worktrees');
  await settle();
  assert.strictEqual(fake.live(p.wt).length, 0, 'resta un osservatore su una cartella sparita');
  fs.mkdirSync(p.wt);
  fake.fire(p.git, 'worktrees');
  await settle();
  assert.strictEqual(fake.live(p.wt).length, 1);
  assert.deepStrictEqual(seen, [p.root, p.root]);
});

ok('worktree-watch: set chiude i progetti spariti e non riapre quelli già osservati', async (t) => {
  const a = project(t, { worktrees: true });
  const b = project(t, { worktrees: true });
  const { fake, seen, watch } = setup(t);
  watch.set([a.root, b.root, a.root]);
  assert.strictEqual(fake.live().length, 4);
  fake.fire(a.wt, 'x'); // la notifica in attesa di un progetto tolto non deve partire
  watch.set([b.root]);
  await settle();
  assert.strictEqual(fake.live(a.git).length + fake.live(a.wt).length, 0);
  assert.strictEqual(fake.watchers.length, 4, 'b riaperto senza motivo');
  assert.deepStrictEqual(seen, []);
});

ok('worktree-watch: un errore non lancia e non riparte da solo; il set successivo riarma', async (t) => {
  const p = project(t, { worktrees: true });
  const { fake, watch } = setup(t);
  t.mock.method(console, 'warn', () => {});
  watch.set([p.root]);
  fake.live(p.git)[0].emit('error', new Error('EMFILE'));
  fake.live(p.wt)[0].emit('error', new Error('EPERM'));
  await settle();
  assert.strictEqual(fake.live().length, 0);
  watch.set([p.root]);
  assert.strictEqual(fake.live().length, 2);
});

ok('worktree-watch: senza repository non osserva; dopo git init basta un altro set', (t) => {
  const p = project(t);
  fs.rmdirSync(p.git);
  const { fake, watch } = setup(t);
  watch.set([p.root]);
  assert.strictEqual(fake.live().length, 0);
  fs.writeFileSync(p.git, 'gitdir: altrove\n'); // submodule: .git è un file
  watch.set([p.root]);
  assert.strictEqual(fake.live().length, 0);
  fs.rmSync(p.git);
  fs.mkdirSync(p.git);
  watch.set([p.root]);
  assert.strictEqual(fake.live(p.git).length, 1);
});

ok('worktree-watch: ignora radici che non sono percorsi assoluti', (t) => {
  const { fake, watch } = setup(t);
  for (const roots of [undefined, null, 'x', [null, 3, '', 'relativo', {}]]) watch.set(roots);
  assert.strictEqual(fake.watchers.length, 0);
});

ok('worktree-watch: con git e fs.watch veri, aggiungere e togliere si notano', async (t) => {
  try { execFileSync('git', ['--version']); } catch { return t.skip('git non installato'); }
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aisess-wtwatch-git-')));
  const root = path.join(base, 'progetto');
  fs.mkdirSync(root);
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'primo');

  let count = 0;
  const watch = createWorktreeWatch({ onChange: () => { count += 1; }, debounceMs: 50 });
  t.after(() => { watch.close(); fs.rmSync(base, { recursive: true, force: true }); });
  const noticed = async (what, act) => {
    const before = count;
    act();
    for (let i = 0; i < 60 && count === before; i += 1) await sleep(50);
    assert.ok(count > before, `${what}: non notato`);
    await sleep(200);
  };
  watch.set([root]);
  await sleep(200);
  await noticed('primo worktree', () => git('worktree', 'add', '-q', '-b', 'a', '../a'));
  await noticed('secondo worktree', () => git('worktree', 'add', '-q', '-b', 'b', '../b'));
  await noticed('rimozione', () => git('worktree', 'remove', '../b'));
  await noticed('ultima rimozione', () => git('worktree', 'remove', '../a'));
  await noticed('di nuovo il primo', () => git('worktree', 'add', '-q', '../c', 'a'));
});
