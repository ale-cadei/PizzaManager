/* Worktree nella sidebar (docs/plans/36-sessione-worktree.md): l'elenco per
   progetto e il menu ⋯. La logica sta in worktree-cache.js e
   worktree-actions.js; qui il collegamento con le schede (`tabs`), il main
   (`window.aisess`) e il fumetto della sidebar (`closeConfirm`). */

const worktreeCache = window.AisessWorktreeCache.createWorktreeCache({
  list: (root) => window.aisess.worktreeList(root),
  watch: (roots) => window.aisess.worktreeWatch(roots),
  onChange: () => renderSidebar(),
});

/* Le schede aperte dentro il worktree `path`. Si guarda solo il percorso, non
   l'elenco in cache: dopo «Unisci» o «Butta» l'elenco può essersi già
   aggiornato, e le sessioni da chiudere non si troverebbero più (docs/plans/107). */
function sessionsInWorktree(path) {
  return [...tabs.values()].filter((t) => Boolean(Groups.worktreeOf(t, { [t.projectRoot]: [{ path }] })));
}

const worktreeActions = window.AisessWorktreeActions.createWorktreeActions({
  api: {
    merge: (root, path) => window.aisess.worktreeMerge(root, path),
    remove: (root, path, branch, force) => window.aisess.worktreeRemove(root, path, branch, force),
    abortMerge: (root) => window.aisess.gitOpAbort(root, 'merge'),
  },
  bubble: closeConfirm,
  sessionsIn: sessionsInWorktree,
  // Una alla volta: terminateTab ridisegna la sidebar a ogni chiusura
  closeSessions: async (list) => { for (const t of list) await terminateTab(t.id); },
  refresh: (root) => worktreeCache.refresh(root),
  // Unisci si conferma guardando il diff nel pannello delle modifiche (changes-panel.js)
  review: (w, conf) => reviewMerge(w, conf),
  // «Risolvi» dopo un Unisci fermo sui conflitti (docs/plans/69)
  resolve: (root) => openConflictsFor(root),
  // terminateTab non chiede: i file non salvati delle schede editor si
  // salvano o si scartano prima, mostrando la scheda (come all'uscita)
  confirmClose: async (t) => {
    if (t.type !== 'editor') return true;
    setActive(t.id);
    return confirmEditorClose(t);
  },
});

/**
 * Un worktree creato o tolto fuori dall'app (un terminale, un agente) si vede
 * subito: lo segnala il main (docs/plans/107). Il ritorno in primo piano resta
 * per quello che all'osservatore sfugge.
 */
function watchWorktrees() {
  window.aisess.onWorktreeChanged(({ root }) => { worktreeCache.refresh(root).catch(() => {}); });
  window.addEventListener('focus', () => { worktreeCache.refreshAll().catch(() => {}); });
}
