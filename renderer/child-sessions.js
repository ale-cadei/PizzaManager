/* Schede aperte da un agente (docs/plans/110): il main chiede, qui nasce la
   scheda, senza toglierti da quella in cui stai lavorando. */

const CHILD_NAME_MAX = 40;

async function openChildSession({ childRequest, conversationId, type, name, cwd, commandProfileId, claudeAccountId, parent, parentLabel, task }) {
  try {
    await createTab(type, {
      name: (name || task || '').slice(0, CHILD_NAME_MAX) || null,
      cwd, commandProfileId, claudeAccountId, parent, parentLabel, task, childRequest, conversationId,
      activate: Boolean(!activeId), // nessuna scheda davanti: tanto vale mostrarla
    });
    // Un gruppo chiuso la nasconderebbe, e nessuno saprebbe che è nata
    const tab = [...tabs.values()].find((t) => t.childRequest === childRequest);
    if (tab) { sidebar.expandGroupOf(tab); renderSidebar(); }
  } catch (e) {
    console.error('sessione figlia non aperta', e);
  }
}

let agentToolsDialog = null;
function openAgentTools() {
  if (!agentToolsDialog) {
    agentToolsDialog = window.AisessAgentToolsUI.createAgentToolsDialog({
      doc: document,
      backdrop: $('#modal-agent-tools'),
      body: $('#agent-tools-body'),
      closeBtn: $('#agent-tools-close'),
      api: { get: window.aisess.agentToolsGet, set: window.aisess.agentToolsSet, log: window.aisess.agentToolsLog },
    });
  }
  agentToolsDialog.open().catch((e) => console.error('registro delle sessioni non aperto', e));
}
