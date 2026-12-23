'use strict';
/* Il worktree di una sessione figlia (docs/plans/110), con le funzioni del
 * piano 36: nuovo branch dal punto in cui si trova la madre, che può stare a
 * sua volta in un worktree. */
const { findProjectRoot } = require('./project-root');
const { worktreeStart, createWorktree } = require('./worktree');

/**
 * @param {{ cwd: string, branch: string }} o `cwd` la cartella della madre
 * @returns {Promise<{ ok: true, cwd: string, notes: string[] } | { ok: false, error: string }>}
 */
async function prepareWorktree({ cwd, branch }) {
  const start = await worktreeStart({ root: cwd });
  if (!start.ok) return start;
  const made = await createWorktree({ root: findProjectRoot(cwd), branch, base: start.current.branch || start.current.commit });
  if (!made.ok) return made;
  const missing = start.dirty
    ? [`Attenzione: ${start.dirty} file modificati e non committati nella tua cartella non ci sono nel worktree.`]
    : [];
  return { ok: true, cwd: made.path, notes: [`branch: ${made.branch}`, ...missing, ...made.warnings] };
}

module.exports = { prepareWorktree };
