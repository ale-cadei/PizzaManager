'use strict';
const { createWorktreeWatch } = require('../lib/worktree-watch');

/**
 * Un osservatore dei worktree per finestra (docs/plans/107): gli avvisi
 * tornano a chi li ha chiesti, come per i file dell'editor (app/editor.js).
 * Una ricarica o una finestra chiusa lo butta via.
 *
 * @param {{createWatch?: typeof createWorktreeWatch}} [o]
 * @returns {(sender: Electron.WebContents, roots: string[]) => {ok: true}}
 */
function createWindowWorktreeWatch({ createWatch = createWorktreeWatch } = {}) {
  const watches = new Map(); // webContents.id → osservatore

  function watchFor(sender) {
    const known = watches.get(sender.id);
    if (known) return known;
    const watch = createWatch({
      onChange: (root) => { if (!sender.isDestroyed()) sender.send('worktree-changed', { root }); },
    });
    watches.set(sender.id, watch);
    // Scatta una sola delle due: l'altra si toglie, o a ogni ricarica si
    // aggiungerebbe un listener 'destroyed' al webContents
    const forget = () => {
      sender.removeListener('destroyed', forget);
      sender.removeListener('did-start-loading', forget);
      watch.close();
      if (watches.get(sender.id) === watch) watches.delete(sender.id);
    };
    sender.once('destroyed', forget);
    sender.once('did-start-loading', forget);
    return watch;
  }

  return (sender, roots) => {
    watchFor(sender).set(roots);
    return { ok: true };
  };
}

module.exports = { createWindowWorktreeWatch };
