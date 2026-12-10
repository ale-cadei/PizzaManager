'use strict';
/* I worktree creati o tolti fuori dall'app — da un agente, da un terminale —
 * si notano subito (docs/plans/107-worktree-subito.md).
 *
 * Git tiene una voce per worktree in `<progetto>/.git/worktrees/`, chiunque
 * lo crei. Per ogni progetto due fs.watch, non ricorsivi:
 * - `.git`, di cui interessa solo la voce `worktrees`: la cartella nasce col
 *   primo worktree e sparisce con l'ultimo;
 * - `.git/worktrees`, quando c'è.
 * Qui si dice solo quale progetto è cambiato: l'elenco lo dà git
 * (lib/worktree.js).
 *
 * Un osservatore che fallisce non si riarma da solo (con EMFILE girerebbe a
 * vuoto): lo fa il `set` successivo, al ritorno della finestra in primo piano. */
const fs = require('fs');
const path = require('path');

const WORKTREES = 'worktrees';
/* Git scrive più file per worktree: si aspetta che abbia finito */
const DEBOUNCE_MS = 300;
/* La cartella è sparita: su Windows è così che lo dice un osservatore aperto */
const GONE_CODES = ['ENOENT', 'ENOTDIR', 'EPERM'];

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function validRoots(roots) {
  return new Set((Array.isArray(roots) ? roots : []).filter((r) => typeof r === 'string' && path.isAbsolute(r)));
}

/**
 * @param {{onChange: (root: string) => void, debounceMs?: number, watchFn?: typeof fs.watch}} o
 * @returns {{set: (roots: string[]) => void, close: () => void}}
 *   `set` riceve tutti i progetti da osservare: chiude gli altri e riarma
 *   quelli rimasti senza osservatore
 */
function createWorktreeWatch({ onChange, debounceMs = DEBOUNCE_MS, watchFn = fs.watch }) {
  const entries = new Map(); // radice → { git, list, timer }: i due osservatori e l'attesa

  function disarm(entry, key) {
    if (!entry[key]) return;
    try { entry[key].close(); } catch (e) { console.warn('[worktree-watch] chiusura fallita:', e.message); }
    entry[key] = null;
  }

  function arm(entry, key, dir, listener) {
    // Anche un `.git` file (submodule) si potrebbe osservare, ma non direbbe niente
    if (entry[key] || !isDirectory(dir)) return;
    const failed = (e) => { if (!GONE_CODES.includes(e.code)) console.warn('[worktree-watch]', dir, e.message); };
    try {
      const watcher = watchFn(dir, listener);
      watcher.on('error', (e) => {
        failed(e);
        if (entry[key] === watcher) disarm(entry, key);
      });
      entry[key] = watcher;
    } catch (e) {
      failed(e);
    }
  }

  function armAll(root, entry) {
    const gitDir = path.join(root, '.git');
    arm(entry, 'git', gitDir, (_event, name) => {
      // Senza nome (alcuni filesystem non lo danno) può essere qualsiasi cosa
      if (name && String(name) !== WORKTREES) return;
      // Creata, o tolta e ricreata: l'osservatore vecchio guarderebbe quella sparita
      disarm(entry, 'list');
      schedule(root, entry);
    });
    arm(entry, 'list', path.join(gitDir, WORKTREES), () => schedule(root, entry));
  }

  function schedule(root, entry) {
    if (entries.get(root) !== entry) return; // tolto nel frattempo
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      // Prima si osserva, poi si avvisa: quello che arriva in mezzo non si perde
      armAll(root, entry);
      onChange(root);
    }, debounceMs);
  }

  function drop(root, entry) {
    clearTimeout(entry.timer);
    disarm(entry, 'git');
    disarm(entry, 'list');
    entries.delete(root);
  }

  function set(roots) {
    const wanted = validRoots(roots);
    for (const [root, entry] of [...entries]) if (!wanted.has(root)) drop(root, entry);
    for (const root of wanted) {
      if (!entries.has(root)) entries.set(root, { git: null, list: null, timer: null });
      armAll(root, entries.get(root));
    }
  }

  return { set, close: () => set([]) };
}

module.exports = { createWorktreeWatch };
