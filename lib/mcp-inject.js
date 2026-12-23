'use strict';
/* Cosa si aggiunge al comando di una sessione per gli strumenti MCP
 * (docs/plans/110): alla madre l'indirizzo e il token, alla figlia il compito.
 * Come gli hook del piano 46, vale solo per quel processo: la configurazione
 * dell'utente non si tocca. */
const { SERVER_NAME } = require('./mcp-protocol');
const { PATH } = require('./mcp-http');
const { TOOLS, MAX_WAIT_S } = require('./child-sessions');
const commandProfiles = require('./command-profiles');
const { FIELD_SEP } = require('./tmux');
const { TOKEN_ENV } = require('./session-tokens');

/* La CLI deve aspettare più di wait_session: senza, Claude taglia a 60 s e
   Codex a 300 (spike, piano 110). */
const CALL_TIMEOUT_S = MAX_WAIT_S + 60;
/* tmux rifiuta comandi oltre ~16 KB («command too long»), e nella riga ci sono
   anche gli hook e l'ambiente. */
const MAX_PROMPT_BYTES = 8000;
const TASK_PREFIX = 'Compito: ';
const TASK_MAX = 300;
const NOTHING = () => ({ args: [], env: {} });

/** Argomenti e variabili per una sessione che può aprirne altre. */
function toolsInjection(type, { port, token }) {
  const url = `http://127.0.0.1:${port}${PATH}`;
  const env = { [TOKEN_ENV]: token };
  if (type === 'claude') {
    const server = { type: 'http', url, timeout: CALL_TIMEOUT_S * 1000, headers: { Authorization: `Bearer \${${TOKEN_ENV}}` } };
    return {
      // Con `=`: i due flag accettano più valori e mangerebbero gli argomenti dopo
      args: [
        `--mcp-config=${JSON.stringify({ mcpServers: { [SERVER_NAME]: server } })}`,
        `--allowedTools=${TOOLS.map((t) => `mcp__${SERVER_NAME}__${t.name}`).join(',')}`,
      ],
      env,
    };
  }
  if (type === 'codex') {
    const set = (key, value) => ['-c', `mcp_servers.${SERVER_NAME}.${key}=${JSON.stringify(value)}`];
    return {
      args: [
        ...set('url', url),
        ...set('bearer_token_env_var', TOKEN_ENV),
        ...set('tool_timeout_sec', CALL_TIMEOUT_S),
        ...set('default_tools_approval_mode', 'approve'),
      ],
      env,
    };
  }
  return NOTHING();
}

/**
 * Argomenti e variabili per una figlia. Il prefisso evita che un compito che
 * comincia con `-` o `/` diventi un'opzione o un comando. Il token si azzera:
 * se l'app è nata dentro una sessione, quello della madre sarebbe ereditato.
 */
function childInjection(type, { prompt, conversationId = null, platform = process.platform }) {
  // cmd.exe taglia la riga al primo a capo
  const text = platform === 'win32' ? prompt.replace(/\s*[\r\n]+\s*/g, ' ') : prompt;
  const session = type === 'claude' && conversationId ? [`--session-id=${conversationId}`] : [];
  return { args: [...session, TASK_PREFIX + text], env: { [TOKEN_ENV]: '' } };
}

/**
 * Un .cmd (npm su Windows) passa da cmd.exe, e dentro psmux la riga non è
 * protetta: un `&` nel compito, che scrive un agente, diventerebbe un comando.
 * @param {{ wrapped?: string }} command quello che dà buildCommand
 * @returns {string|null}
 */
function childCommandProblem({ wrapped }) {
  return wrapped ? `Su Windows un agente può aprire solo CLI .exe: ${wrapped} passa da cmd.exe.` : null;
}

/** @returns {string|null} perché il compito non va bene */
function promptProblem(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim()) return 'Il compito (prompt) è vuoto.';
  if (prompt.includes('\0')) return 'Il compito contiene un carattere non ammesso.';
  if (Buffer.byteLength(prompt) > MAX_PROMPT_BYTES) {
    return `Il compito supera ${MAX_PROMPT_BYTES} byte: scrivi i dettagli in un file e indica il percorso nel prompt.`;
  }
  return null;
}

/**
 * Il profilo della figlia, che decide account e permessi. Stesso agente: quello
 * della madre, e se non c'è più non si ripiega su un altro. Claude aperto da
 * Codex: quello scelto dall'utente nel dialogo, perché con due profili (lavoro
 * e personale) il primo della lista potrebbe essere l'account sbagliato.
 * @param {string|null} claudeProfileId la scelta dell'utente
 * @returns {{ profile: object } | { error: string }}
 */
function childProfile(config, mother, agent, claudeProfileId = null) {
  if (mother.type === agent && mother.profileId) {
    const same = commandProfiles.findProfile(config, agent, mother.profileId);
    return same ? { profile: same } : { error: `Il profilo di ${agent} con cui è nata questa sessione non c'è più.` };
  }
  const list = commandProfiles.listProfiles(config, agent);
  if (!list.length) return { error: `Nessun comando utilizzabile per ${agent}: controlla File → Configurazione comandi.` };
  if (agent !== 'claude' || list.length === 1) return { profile: list[0] };
  const chosen = mother.type === agent ? null : list.find((p) => p.id === claudeProfileId);
  return chosen ? { profile: chosen } : { error: "Ci sono più profili Claude: l'utente deve scegliere quale usare in View → «Sessioni aperte dagli agenti…». Diglielo." };
}

/** Il compito in una riga, per i metadati di tmux e la scheda. */
function taskSummary(prompt) {
  return String(prompt || '').split(FIELD_SEP).join(' ').replace(/\s+/g, ' ').trim().slice(0, TASK_MAX);
}

module.exports = { toolsInjection, childInjection, childCommandProblem, promptProblem, childProfile, taskSummary, TOKEN_ENV, TASK_PREFIX, MAX_PROMPT_BYTES };
