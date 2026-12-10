// renderer/worktrees.js nella pagina vera (docs/plans/107): il collegamento
// fra l'elenco dei worktree, le schede e gli eventi del main.
const vm = require('vm');
const assert = require('node:assert');
const { test: ok } = require('node:test');
const { loadPage, stub } = require('./renderer-page');

const WT = '/p.worktrees/feat-x';

function addTabs(ctx) {
  vm.runInContext(`
    tabs.set('dentro', { id: 'dentro', type: 'claude', cwd: '${WT}/src', projectRoot: '/p' });
    tabs.set('principale', { id: 'principale', type: 'claude', cwd: '/p', projectRoot: '/p' });
    tabs.set('simile', { id: 'simile', type: 'claude', cwd: '${WT}2', projectRoot: '/p' });
    tabs.set('remota', { id: 'remota', type: 'claude', cwd: '${WT}', projectRoot: '/p', env: 'ssh:host' });
  `, ctx);
}

ok('worktree: le sessioni di un worktree si trovano anche se l elenco non lo ha più', () => {
  const { ctx } = loadPage();
  addTabs(ctx);
  const ids = vm.runInContext(`sessionsInWorktree('${WT}').map((t) => t.id).join()`, ctx);
  assert.strictEqual(ids, 'dentro');
});

ok('worktree: un cambio segnalato dal main fa rileggere solo quel progetto', async () => {
  const asked = [];
  const watchedRoots = [];
  let changed = null;
  const aisess = new Proxy({
    worktreeList: async (root) => { asked.push(root); return { ok: true, worktrees: [] }; },
    worktreeWatch: async (roots) => { watchedRoots.push([...roots]); return { ok: true }; },
    onWorktreeChanged: (cb) => { changed = cb; },
  }, { get: (t, k) => (k in t ? t[k] : stub()) });
  const { ctx } = loadPage({ aisess });
  vm.runInContext('watchWorktrees()', ctx);
  await vm.runInContext("worktreeCache.sync(['/p', '/q'])", ctx);
  assert.deepStrictEqual(watchedRoots, [['/p', '/q']]);
  changed({ root: '/q' });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(asked, ['/p', '/q', '/q']);
});
