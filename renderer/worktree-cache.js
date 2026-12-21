/* L'elenco dei worktree dei progetti mostrati in sidebar
 * (docs/plans/36-sessione-worktree.md).
 *
 * L'elenco lo dà git (lib/worktree.js, canale `worktree-list`): qui si tiene
 * l'ultima risposta per radice, così la sidebar non chiede al main a ogni
 * render. Si chiede una radice la prima volta che compare, e di nuovo dopo
 * un'azione su un suo worktree, quando il main segnala che un worktree è nato
 * o sparito (docs/plans/107: `watch` gli dice quali progetti osservare) o
 * quando la finestra torna in primo piano. `onChange`
 * scatta solo se l'elenco è davvero cambiato: è un ridisegno della sidebar.
 *
 * Wrapper UMD come session-groups.js: globale nella pagina e module.exports
 * sotto Node, per i test. */
(function (root, factory) {
  const api = factory();
  if (root) root.AisessWorktreeCache = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null, function () {
  /** Solo quello che serve alla sidebar: il resto cambierebbe a ogni commit (head) */
  const slim = (w) => ({ path: w.path, branch: w.branch || null, base: w.base || null });

  /**
   * @param {{list: (root: string) => Promise<{ok: boolean, worktrees?: object[], error?: string}>,
   *   onChange: () => void, watch?: (roots: string[]) => Promise<{ok: boolean, error?: string}>, warn?: (...args: any[]) => void}} deps
   */
  function createWorktreeCache({ list, onChange, watch = null, warn = (...args) => console.warn(...args) }) {
    /** radice → worktree; un oggetto nuovo a ogni cambio, mai mutato */
    let byRoot = {};
    /* L'ultima richiesta per radice: una risposta più vecchia che arriva dopo
       non deve sovrascrivere quella nuova */
    const latest = new Map();
    /* Unico per tutte: una radice dimenticata e tornata non deve accettare la
       risposta di prima */
    let requests = 0;
    /** I progetti in sidebar adesso, quelli che il main osserva */
    let watchedRoots = [];

    const sameRoots = (a, b) => a.length === b.length && a.every((r) => b.includes(r));

    /* Senza osservatore l'elenco si rilegge al ritorno in primo piano: un
       errore si annota e basta */
    async function sendWatch() {
      if (!watch) return;
      try {
        const r = await watch(watchedRoots);
        if (!r || !r.ok) warn('[worktree] progetti non osservati', (r && r.error) || 'risposta vuota');
      } catch (e) {
        warn('[worktree] progetti non osservati', String((e && e.message) || e));
      }
    }

    async function fetchRoot(root) {
      requests += 1;
      const token = requests;
      latest.set(root, token);
      let next = [];
      try {
        const r = await list(root);
        if (r && r.ok && Array.isArray(r.worktrees)) next = r.worktrees.filter((w) => w && w.path).map(slim);
        else warn('[worktree] elenco non letto per', root, (r && r.error) || 'risposta vuota');
      } catch (e) {
        warn('[worktree] elenco non letto per', root, String((e && e.message) || e));
      }
      if (latest.get(root) !== token) return;
      const known = Object.prototype.hasOwnProperty.call(byRoot, root);
      if (known && JSON.stringify(byRoot[root]) === JSON.stringify(next)) return;
      byRoot = { ...byRoot, [root]: next };
      // La prima risposta senza worktree non cambia niente di visibile
      if (known || next.length) onChange();
    }

    /* Una scheda appena nata ha come progetto la sua cartella, finché non si sa
       quello vero (tabs.js): se quelle radici restassero, ogni worktree aperto
       riporterebbe l'elenco di tutti gli altri (docs/plans/109). */
    function forgetGone(current) {
      for (const root of [...latest.keys()]) if (!current.includes(root)) latest.delete(root);
      const kept = Object.entries(byRoot).filter(([root]) => current.includes(root));
      if (kept.length !== Object.keys(byRoot).length) byRoot = Object.fromEntries(kept);
    }

    /** Osserva le radici date, dimentica le altre e chiede quelle mai chieste (non le già note o in corso). */
    function sync(roots) {
      const current = [...new Set((Array.isArray(roots) ? roots : []).filter((r) => typeof r === 'string' && r))];
      const moved = !sameRoots(current, watchedRoots);
      watchedRoots = current;
      forgetGone(current);
      const fresh = current.filter((r) => !latest.has(r));
      return Promise.all([...(moved ? [sendWatch()] : []), ...fresh.map(fetchRoot)]);
    }

    return {
      snapshot: () => byRoot,
      sync,
      refresh: (root) => fetchRoot(root),
      // Rimandare i progetti riarma gli osservatori caduti
      refreshAll: () => Promise.all([...(watchedRoots.length ? [sendWatch()] : []), ...[...latest.keys()].map(fetchRoot)]),
    };
  }

  return { createWorktreeCache };
});
