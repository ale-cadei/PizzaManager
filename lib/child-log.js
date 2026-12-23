'use strict';
/* Il registro delle sessioni aperte dagli agenti (docs/plans/110): chi ha
 * aperto cosa, quando, con quale compito, dove e com'è andata. Una riga JSON
 * per evento. Contiene i compiti per intero, quindi lo legge solo l'utente. */
const fs = require('fs');
const path = require('path');

const LOG_FILE = 'agent-sessions.jsonl';
const FILE_MODE = 0o600;
const MAX_ENTRIES = 500;

function parseLine(line) {
  try { return JSON.parse(line); } catch { return null; }
}

function createChildLog({ dir, max = MAX_ENTRIES, now = Date.now }) {
  const file = path.join(dir, LOG_FILE);

  function lines() {
    try {
      return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l && parseLine(l));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  return {
    file,
    append(entry) {
      const kept = [...lines(), JSON.stringify({ at: now(), ...entry })].slice(-max);
      fs.writeFileSync(file, kept.join('\n') + '\n', { mode: FILE_MODE });
      fs.chmodSync(file, FILE_MODE); // il mode di writeFileSync vale solo alla creazione
    },
    /** Dal più recente. */
    list: () => lines().map(parseLine).reverse(),
  };
}

module.exports = { createChildLog, LOG_FILE };
