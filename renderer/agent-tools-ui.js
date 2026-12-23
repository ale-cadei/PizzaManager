/* Dialogo «Sessioni aperte dagli agenti» (menu View, docs/plans/110):
 * l'interruttore, che vale subito, e il registro di chi ha aperto cosa.
 *
 * Nomi e compiti li scrivono gli agenti: sempre textContent, mai HTML.
 * Wrapper UMD come gli altri moduli del renderer. */
(function (root, factory) {
  const api = factory(root ? root.AisessGroups : require('./session-groups'));
  if (root) root.AisessAgentToolsUI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null, function (Groups) {
  const VERBS = { aperta: 'ha aperto', rifiutata: 'non ha potuto aprire', chiusa: 'ha chiuso', finita: 'aveva aperto' };
  const NO_TMUX = 'Non disponibile: serve tmux, che tiene vive le sessioni e ne ricorda la parentela.';

  const typeLabel = (type) => Groups.TYPE_LABELS[type] || type || '';

  /** Una voce del registro in parole. */
  function describeEntry(e) {
    const what = [typeLabel(e.agent) || 'una sessione', e.name].filter(Boolean).join(' · ');
    return {
      title: `«${e.motherLabel || e.mother || '?'}» (${typeLabel(e.motherType)}) ${VERBS[e.event] || e.event} ${what}${e.event === 'finita' ? ', ora terminata' : ''}`,
      task: e.task || '',
      where: [e.profile ? `profilo ${e.profile}` : null, e.cwd, e.worktree ? `worktree ${e.worktree}` : null].filter(Boolean).join(' · '),
      error: e.error || '',
      when: new Date(e.at).toLocaleString(),
    };
  }

  /**
   * @param {{ doc: Document, backdrop: HTMLElement, body: HTMLElement, closeBtn: HTMLElement,
   *   api: { get: () => Promise<object>, set: (change: { enabled?: boolean, claudeProfileId?: string }) => Promise<object>, log: () => Promise<object> } }} o
   */
  function createAgentToolsDialog({ doc, backdrop, body, closeBtn, api }) {
    function el(tag, props = {}, children = []) {
      const node = doc.createElement(tag);
      Object.entries(props).forEach(([k, v]) => {
        if (k === 'dataset') Object.assign(node.dataset, v);
        else node[k] = v;
      });
      children.forEach((c) => node.appendChild(c));
      return node;
    }

    function entryRow(entry) {
      const d = describeEntry(entry);
      const lines = [
        el('div', { className: 'agent-log-title', textContent: d.title }),
        d.task ? el('div', { className: 'agent-log-task', textContent: d.task, title: d.task }) : null,
        el('div', { className: 'muted small', textContent: [d.when, d.where].filter(Boolean).join(' · ') }),
        d.error ? el('div', { className: 'agent-log-error small', textContent: d.error }) : null,
      ];
      return el('div', { className: 'agent-log-row' }, lines.filter(Boolean));
    }

    function logRows(log) {
      if (!log.ok) return [el('p', { className: 'agent-log-error', textContent: log.error })];
      if (!log.entries.length) return [el('p', { className: 'muted small', textContent: 'Nessuna, finora.' })];
      return log.entries.map(entryRow);
    }

    /* Con un profilo Claude solo non c'è niente da scegliere */
    function profileChoice({ available, claudeProfiles = [], claudeProfileId = null }) {
      if (!available || claudeProfiles.length < 2) return null;
      const buttons = claudeProfiles.map(({ id, label }) => {
        const b = el('button', { type: 'button', className: 'seg-btn', textContent: label, dataset: { field: 'claude-profile' } });
        b.setAttribute('aria-pressed', String(id === claudeProfileId));
        b.addEventListener('click', async () => { paint(await api.set({ claudeProfileId: id }), await api.log()); });
        return b;
      });
      return el('div', { className: 'agent-profile' }, [
        el('span', { textContent: 'Quando Codex apre Claude, usa:' }),
        ...buttons,
        ...(claudeProfileId ? [] : [el('p', { className: 'muted small', textContent: 'Finché non scegli, Codex non può aprire Claude.' })]),
      ]);
    }

    function paint(state, log) {
      const toggle = el('input', { type: 'checkbox', dataset: { field: 'enabled' } });
      toggle.checked = state.enabled && state.available;
      toggle.disabled = !state.available;
      toggle.addEventListener('change', async () => {
        toggle.disabled = true;
        paint(await api.set({ enabled: toggle.checked }), await api.log());
      });
      const problem = state.available ? state.error : NO_TMUX;
      body.replaceChildren(...[
        el('label', { className: 'pets-toggle' }, [toggle, el('span', { textContent: 'Claude e Codex possono aprire altre sessioni' })]),
        profileChoice(state),
        problem ? el('p', { className: 'agent-log-error small', textContent: problem }) : null,
        el('h3', { textContent: 'Registro' }),
        el('div', { className: 'agent-log' }, logRows(log)),
      ].filter(Boolean));
    }

    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() {
      backdrop.hidden = true;
      doc.removeEventListener('keydown', onKey);
    }
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    async function open() {
      const [state, log] = await Promise.all([api.get(), api.log()]);
      paint(state, log);
      backdrop.hidden = false;
      doc.addEventListener('keydown', onKey);
    }

    return { open, close };
  }

  return { createAgentToolsDialog, describeEntry };
});
