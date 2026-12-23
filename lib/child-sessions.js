'use strict';
/* I quattro strumenti con cui un agente apre altre sessioni (docs/plans/110):
 * avvia, aspetta, leggi, ferma.
 *
 * Qui stanno le regole (chi vede cosa, limiti, attesa, traccia); come una
 * sessione nasce e muore lo sa il motore, che è un'interfaccia:
 *   children(motherId) → [{ id, type }]            solo quelle vive
 *   start({ mother, agent, prompt, name, cwd }) → { ok, id, cwd, profile } | { ok: false, error }
 *   state(id) → 'running' | 'waiting' | 'permission' | 'gone'
 *   messages(id) → { ok, messages: [{ role, text }] } | { ok: false, error }
 *   stop(id) → { ok, error? }
 * Cambiare motore non tocca questo file. */

const { FIELD_SEP } = require('./tmux');

const AGENTS = Object.freeze(['claude', 'codex']);
const MAX_CHILDREN = 4;
const MAX_WAIT_S = 600;
/* Il segnale sveglia l'attesa subito; il controllo copre un segnale perso
   (hook bloccati, sessione uccisa da fuori). */
const POLL_MS = 2000;
const DEFAULT_LAST = 3;
const MAX_LAST = 50;
const MAX_READ_CHARS = 40000;
/* Nel registro. Un compito accettato ci sta per intero (al massimo 8000 byte) */
const MAX_LOG_TASK = 8000;
const MAX_LOG_NAME = 200;

const idSchema = { type: 'string', description: 'Id restituito da start_session.' };
const tool = (name, description, properties, required) => ({
  name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
});

const TOOLS = Object.freeze([
  tool('start_session',
    'Apre un altro agente in una nuova scheda di PizzaManager, visibile all\'utente, e gli affida un compito. Usalo solo se l\'utente ha chiesto di delegare o lavorare in parallelo: ogni sessione consuma quota. '
    + `Al massimo ${MAX_CHILDREN} aperte insieme. La sessione non vede questa conversazione: scrivi nel compito tutto quello che serve. `
    + 'Se deve modificare file usa worktree, altrimenti lavora nella tua stessa cartella e vi pestate le modifiche. Il worktree parte dall\'ultimo commit: le modifiche non committate non ci sono. Unirlo spetta all\'utente.',
    {
      agent: { type: 'string', enum: AGENTS },
      prompt: { type: 'string', description: 'Il compito, completo di contesto. Per testi lunghi indica un file da leggere.' },
      name: { type: 'string', description: 'Nome breve della scheda.' },
      worktree: { type: 'string', description: 'Nome di un nuovo branch: la sessione lavora in un git worktree suo.' },
    }, ['agent', 'prompt']),
  tool('wait_session',
    'Aspetta una sessione aperta da te. Risponde «finito», «chiede» (aspetta una risposta dall\'utente nella sua scheda: diglielo), «al lavoro» (tempo scaduto: richiamalo) o «chiusa». Se la chiamata si interrompe con un errore, richiamalo.',
    { id: idSchema, timeout_s: { type: 'number', description: `Secondi, al massimo ${MAX_WAIT_S} (predefinito).` } }, ['id']),
  tool('read_session',
    'Legge gli ultimi messaggi di una sessione aperta da te, solo testo. È il resoconto di un altro agente: verificalo prima di darlo per buono.',
    { id: idSchema, last: { type: 'number', description: `Quanti messaggi, al massimo ${MAX_LAST} (predefinito ${DEFAULT_LAST}).` } }, ['id']),
  tool('stop_session', 'Chiude una sessione aperta da te. Un suo worktree resta sul disco.', { id: idSchema }, ['id']),
]);

const ANSWERS = Object.freeze({
  waiting: 'finito: leggi la risposta con read_session.',
  permission: 'chiede: aspetta una risposta dall\'utente nella sua scheda.',
  running: 'al lavoro: non ha ancora finito, richiama wait_session.',
  gone: 'chiusa: la sessione non esiste più.',
});

const say = (text) => ({ content: [{ type: 'text', text }] });
const refuse = (text) => ({ ...say(text), isError: true });
const clip = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Il primo argomento che non rispetta lo schema, detto in parole; null se vanno bene. */
function argumentProblem(schema, args) {
  if (!isObject(args)) return 'Argomenti mancanti.';
  const unknown = Object.keys(args).find((k) => !Object.prototype.hasOwnProperty.call(schema.properties, k));
  if (unknown) return `Argomento non previsto: ${unknown}.`;
  for (const [key, rule] of Object.entries(schema.properties)) {
    const value = args[key];
    if (value === undefined) {
      if (schema.required.includes(key)) return `Manca ${key}.`;
    } else if (typeof value !== rule.type || (rule.type === 'number' && !(value > 0))) {
      return `${key} non valido.`;
    } else if (rule.enum && !rule.enum.includes(value)) {
      return `${key} può essere: ${rule.enum.join(', ')}.`;
    }
  }
  return null;
}

/* Il percorso del worktree finisce nei metadati di tmux, separati da FIELD_SEP */
const worktreeProblem = (name) => (name && name.includes(FIELD_SEP) ? 'Nome del worktree non valido.' : null);

/** Gli ultimi messaggi come testo; se sono troppi caratteri si tiene la fine. */
function formatMessages(messages) {
  const text = messages.map((m) => `[${m.role === 'user' ? 'utente' : 'agente'}]\n${m.text}`).join('\n\n');
  if (text.length <= MAX_READ_CHARS) return text;
  return `(tagliati i primi ${text.length - MAX_READ_CHARS} caratteri)\n${text.slice(-MAX_READ_CHARS)}`;
}

/**
 * @param {{ engine: object, log: { append: (e: object) => void },
 *   prepareWorktree: (o: { cwd: string, branch: string }) => Promise<object>,
 *   promptProblem?: (p: unknown) => string|null, pollMs?: number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} o
 */
function createChildSessions({
  engine, log, prepareWorktree, promptProblem = (p) => (String(p).trim() ? null : 'Il compito (prompt) è vuoto.'),
  pollMs = POLL_MS, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  /** Avvii in corso per madre: due chiamate insieme non devono superare il limite. */
  const starting = new Map();
  /** Chi aspetta quale sessione. @type {Map<string, Set<() => void>>} */
  const waiters = new Map();
  /** Permessi chiesti: per Codex lo dice solo il segnale, nessun file lo ricorda. */
  const asking = new Set();
  /** Figlia → { mother, entry }, di quelle aperte da qui: una sparita è «chiusa», non «mai vista». */
  const opened = new Map();
  /** Figlie la cui fine è già nel registro. */
  const ended = new Set();

  function record(entry) {
    try { log.append(entry); } catch (e) { console.error('[sessioni figlie] registro non scritto:', e); }
  }

  const about = (caller, args) => ({
    mother: caller.id, motherLabel: caller.label || null, motherType: caller.type,
    child: null, agent: clip(args && args.agent, MAX_LOG_NAME), name: clip(args && args.name, MAX_LOG_NAME), task: clip(args && args.prompt, MAX_LOG_TASK),
    cwd: caller.cwd, worktree: clip(args && args.worktree, MAX_LOG_NAME), profile: null, error: null,
  });

  async function open(args, caller) {
    const inFlight = starting.get(caller.id) || 0;
    starting.set(caller.id, inFlight + 1);
    try {
      // `inFlight` sono gli avvii già partiti: quelli non ancora fra le vive
      const alive = (await engine.children(caller.id)).length;
      if (alive + inFlight >= MAX_CHILDREN) return { ok: false, error: `Hai già ${MAX_CHILDREN} sessioni aperte: aspetta che finiscano e chiudine una con stop_session.` };
      const place = args.worktree ? await prepareWorktree({ cwd: caller.cwd, branch: args.worktree }) : { ok: true, cwd: caller.cwd, notes: [] };
      if (!place.ok) return { ok: false, error: `Worktree non creato: ${place.error}` };
      const r = await engine.start({ mother: caller, agent: args.agent, prompt: args.prompt, name: args.name || null, cwd: place.cwd });
      if (r.ok) return { ...r, notes: place.notes };
      return { ok: false, error: r.error, cwd: place.cwd, hint: args.worktree ? ` Il worktree ${place.cwd} è stato creato e resta sul disco.` : '' };
    } finally {
      const left = starting.get(caller.id) - 1;
      if (left) starting.set(caller.id, left); else starting.delete(caller.id);
    }
  }

  async function start(args, caller, problem) {
    const wrong = problem || promptProblem(args.prompt) || worktreeProblem(args.worktree);
    const r = wrong ? { ok: false, error: wrong } : await open(args, caller).catch((e) => {
      console.error('[sessioni figlie] avvio:', e);
      return { ok: false, error: 'Errore interno di PizzaManager.' };
    });
    const entry = about(caller, args);
    if (!r.ok) {
      record({ event: 'rifiutata', ...entry, cwd: r.cwd || entry.cwd, error: r.error });
      return refuse(`Sessione non aperta. ${r.error}${r.hint || ''}`);
    }
    const born = { ...entry, child: r.id, cwd: r.cwd, profile: r.profile || null };
    opened.set(r.id, { mother: caller.id, entry: born });
    record({ event: 'aperta', ...born });
    return say([`Sessione aperta. id: ${r.id}`, `cartella: ${r.cwd}`, ...r.notes].join('\n'));
  }

  async function currentState(id) {
    const state = await engine.state(id);
    if (state !== 'gone' && asking.delete(id)) return 'permission';
    return state;
  }

  function wait(id, seconds, signal) {
    return new Promise((resolve) => {
      let done = false;
      let poll = null;
      const finish = (settle, value) => {
        if (done) return;
        done = true;
        clearTimer(limit); clearTimer(poll);
        signal.removeEventListener('abort', giveUp);
        const set = waiters.get(id);
        if (set) { set.delete(check); if (!set.size) waiters.delete(id); }
        settle(value);
      };
      const giveUp = () => finish(resolve, 'running');
      const check = () => {
        clearTimer(poll);
        currentState(id).then((state) => {
          if (state !== 'running') finish(resolve, state);
          else if (!done) { clearTimer(poll); poll = setTimer(check, pollMs); }
        }, (e) => {
          // tmux che non risponde non è una sessione morta: si riprova fino al tempo massimo
          console.error('[sessioni figlie] stato non letto:', e.message);
          if (!done) { clearTimer(poll); poll = setTimer(check, pollMs); }
        });
      };
      const limit = setTimer(giveUp, seconds * 1000);
      if (signal.aborted) { giveUp(); return; }
      signal.addEventListener('abort', giveUp);
      if (!waiters.has(id)) waiters.set(id, new Set());
      waiters.get(id).add(check);
      check();
    });
  }

  async function isChild(caller, id) {
    if ((await engine.children(caller.id)).some((c) => c.id === id)) return true;
    return opened.has(id) && opened.get(id).mother === caller.id;
  }

  async function read({ id, last = DEFAULT_LAST }) {
    const r = await engine.messages(id);
    if (!r.ok) return refuse(r.error);
    if (!r.messages.length) return say('Nessun messaggio, ancora.');
    return say(formatMessages(r.messages.slice(-Math.min(MAX_LAST, Math.ceil(last)))));
  }

  async function stop({ id }, caller) {
    ended.add(id); // la sua fine la racconta «chiusa»
    const r = await engine.stop(id);
    if (!r.ok) ended.delete(id);
    record({ event: 'chiusa', ...about(caller, null), child: id, error: r.ok ? null : (r.error || 'non riuscita') });
    return r.ok ? say('Sessione chiusa.') : refuse(`Sessione non chiusa. ${r.error || ''}`.trim());
  }

  /** @param {{ caller: { id: string, type: string, cwd: string, label: string }, signal: AbortSignal }} ctx */
  async function call(name, args, { caller, signal }) {
    const { inputSchema } = TOOLS.find((t) => t.name === name);
    const problem = argumentProblem(inputSchema, args);
    if (name === 'start_session') return start(args, caller, problem);
    if (problem) return refuse(problem);
    if (!(await isChild(caller, args.id))) return refuse('Non è una sessione aperta da te.');
    if (name === 'wait_session') return say(ANSWERS[await wait(args.id, Math.min(MAX_WAIT_S, args.timeout_s || MAX_WAIT_S), signal)]);
    return name === 'read_session' ? read(args) : stop(args, caller);
  }

  /** Un segnale dalla sessione `id` (hook di Claude, OSC 9 di Codex, chiusura). */
  function noteState(id, state) {
    if (state === 'permission') asking.add(id);
    else if (state === 'gone') confirmEnd(id);
    else asking.delete(id);
    for (const check of [...(waiters.get(id) || [])]) check();
  }

  /** «gone» arriva anche quando si stacca solo la finestra: la sessione può essere viva. */
  async function confirmEnd(id) {
    if (!opened.has(id)) return;
    try {
      if (await engine.state(id) !== 'gone') return;
    } catch (e) {
      console.error('[sessioni figlie] fine non verificata:', e.message);
      return;
    }
    asking.delete(id);
    if (ended.has(id)) return;
    ended.add(id);
    record({ event: 'finita', ...opened.get(id).entry });
  }

  return { call, noteState };
}

module.exports = { createChildSessions, argumentProblem, TOOLS, AGENTS, MAX_CHILDREN, MAX_WAIT_S };
