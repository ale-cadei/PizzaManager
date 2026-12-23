'use strict';
/* L'interruttore «gli agenti possono aprire sessioni» e la porta del server
 * (docs/plans/110). Spento finché l'utente non lo accende. La porta si ricorda
 * perché le sessioni tmux sopravvivono all'app con l'indirizzo vecchio. */
const fs = require('fs');
const path = require('path');

const FILE = 'agent-tools.json';
const MAX_PORT = 65535;

function normalize(raw) {
  const { enabled, port, claudeProfileId } = raw || {};
  return {
    enabled: enabled === true,
    port: Number.isInteger(port) && port > 0 && port <= MAX_PORT ? port : 0,
    // Quale profilo Claude usare quando lo apre Codex: vale per tutti i progetti
    claudeProfileId: typeof claudeProfileId === 'string' && claudeProfileId ? claudeProfileId : null,
  };
}

function createAgentToolsStore({ dir }) {
  const file = path.join(dir, FILE);

  function load() {
    try {
      return normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('agent-tools: lettura fallita, resta spento:', e.message);
      return normalize(null);
    }
  }

  function save(change) {
    const next = normalize({ ...load(), ...change });
    fs.writeFileSync(file, JSON.stringify(next, null, 2));
    return next;
  }

  return { file, load, save };
}

module.exports = { createAgentToolsStore };
