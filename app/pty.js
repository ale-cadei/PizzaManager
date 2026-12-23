'use strict';
const os = require('os');
const { buildCommand, composeCommand, installHint } = require('../lib/commands');
const { parseEnvKey, isRemote, envKey, validateRemoteDir, remoteSecretProblem, wrapRemote } = require('../lib/remote-env');
const { augmentedEnv, pathOf, resolveBinary } = require('../lib/binaries');
const { describeWorkdir } = require('../lib/workdir');
const tmuxLib = require('../lib/tmux');
const { shouldCapture } = require('../lib/scrollback');
const { replayCommand } = require('../lib/scrollback-command');
const { isTreeId } = require('../lib/git-snapshot');
const { injectFor, opencodePluginSource, withoutSignal, SIGNAL_ENV } = require('../lib/agent-hooks');
const { childCommandProblem } = require('../lib/mcp-inject');

let pty = null;
try {
  pty = require('node-pty');
} catch (e) {
  console.error('node-pty non disponibile:', e.message);
}

const TERM_NAME = 'xterm-256color';
const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;
/* Ogni mezzo minuto, e solo sulle sessioni che hanno scritto qualcosa: dieci
   shell ferme non fanno nulla. Al massimo si perde mezzo minuto di output in
   uno spegnimento brusco (docs/plans/26-scrollback-shell.md). */
const CAPTURE_EVERY_MS = 30000;
/* Su un server si aprono solo terminali: Git ed Editor leggono i file con
   `fs` locale (docs/plans/93-sessioni-remote.md). */
const REMOTE_TYPES = new Set(['shell', 'claude', 'codex', 'opencode', 'antigravity', 'copilot']);
const REMOTE_CLIENT_HINT = {
  ssh: 'Installa il client OpenSSH (ssh) e verifica che sia nel PATH.',
  wsl: 'WSL non è installato: da PowerShell come amministratore, wsl --install.',
};

/**
 * Ciclo di vita dei processi in pty.
 *
 * Con `tmux` disponibile ogni sessione vive dentro il server tmux dell'app
 * (socket dedicato) e il pty che l'app apre e' solo un *client* attaccato:
 * chiudere la scheda o la finestra stacca il client, il processo continua.
 * All'avvio successivo `listLive()` ritrova le sessioni e `attach()` le
 * riaggancia. Senza tmux si ricade sul comportamento classico: il processo
 * e' figlio dell'app e muore con lei.
 *
 * Sta in app/ perche' dipende da node-pty e dal canale verso il renderer.
 */
/* `systemLocale` (es. `it-IT`, da app.getLocale(), anche come funzione) serve
   a scegliere LANG per i processi quando l'app, avviata dal Finder, non ce
   l'ha (lib/locale.js). `signalStore` (lib/agent-signals.js) accende il
   segnale esatto degli agenti (docs/plans/46); senza, resta l'euristica.
   `agentTools` (app/agent-tools.js) da' agli agenti gli strumenti per aprire
   altre sessioni, e alle sessioni aperte cosi' il loro compito (docs/plans/110). */
function createPtyManager({ accounts, history, profiles, sendToRenderer, tmux = null, liveStore = null, systemLocale = null, scrollbackStore = null, signalStore = null, agentTools = null, resolveClient = resolveBinary }) {
  const localeOpts = () => {
    const v = typeof systemLocale === 'function' ? systemLocale() : systemLocale;
    return v ? { systemLocale: v } : {};
  };
  /** id scheda -> { p: pty, session: nome tmux | null } */
  const clients = new Map();
  const viaTmux = Boolean(tmux && tmux.bin && tmux.control && pty);
  // Le copie di psmux che nessuna sessione viva usa piu', dopo un aggiornamento
  // (docs/plans/52): fire-and-forget, una cartella bloccata si riprova al prossimo avvio.
  if (viaTmux && tmux.pruneUnused) tmux.pruneUnused().catch(() => {});

  /**
   * Variabili d'ambiente e nome dell'account per una sessione Claude.
   * Il profilo di comando puo' spostare la config dir (CLAUDE_CONFIG_DIR): e'
   * li' che sta il login di quel profilo, non per forza in ~/.claude.
   */
  function claudeIdentity(type, claudeAccountId, profile, profileEnv) {
    const profileConfigDir = (profileEnv && profileEnv.CLAUDE_CONFIG_DIR) || null;
    if (type !== 'claude') return { vars: {}, name: null };
    if (claudeAccountId && claudeAccountId !== 'oauth') {
      const ae = accounts().envFor(claudeAccountId);
      if (ae.error) return ae;
      // ANTHROPIC_API_KEY scavalca il login OAuth: con una config dir dedicata
      // l'isolamento fra profili sarebbe solo apparente, e si pagherebbe a consumo.
      if (profileConfigDir) {
        return {
          error: `Il comando "${profile.label}" usa già un profilo Claude separato (CLAUDE_CONFIG_DIR=${profileConfigDir}), `
            + `ma hai scelto l'account a chiave API "${ae.name}".\nANTHROPIC_API_KEY ha la precedenza sul login del profilo: `
            + "l'isolamento non varrebbe e il consumo verrebbe addebitato sulla chiave.\n"
            + "Scegli l'account \"OAuth (login corrente)\" per usare il login del profilo, oppure un comando senza CLAUDE_CONFIG_DIR.",
        };
      }
      // Stesso conflitto, con la chiave scritta direttamente nel profilo: l'env del
      // profilo viene applicato per ultimo e scavalcherebbe l'account scelto in silenzio.
      if (profileEnv && profileEnv.ANTHROPIC_API_KEY) {
        return {
          error: `Il comando "${profile.label}" imposta già ANTHROPIC_API_KEY, ma hai scelto anche l'account a chiave API "${ae.name}".\n`
            + "Vincerebbe la chiave del comando e il consumo verrebbe addebitato lì, non sull'account scelto.\n"
            + "Scegli \"OAuth (login corrente)\" oppure togli ANTHROPIC_API_KEY dal comando.",
        };
      }
      return ae;
    }
    const o = accounts().detectOauth(profileConfigDir);
    return { vars: {}, name: o.available ? (profileConfigDir ? `OAuth (${profileConfigDir})` : 'OAuth') : null };
  }

  /**
   * Riscrive il registro su disco con le sessioni vive di tmux. Fire-and-forget:
   * un riavvio non avvisa, quindi il file deve essere sempre aggiornato.
   */
  function syncSnapshot() {
    if (!viaTmux || !liveStore) return Promise.resolve();
    return tmux.control.list().then((live) => { liveStore().write(live); }).catch(() => {});
  }

  let pluginPath = null;
  /** Il plugin opencode si riscrive al primo uso di ogni avvio: segue la versione dell'app. */
  function ensurePlugin() {
    if (pluginPath) return pluginPath;
    try {
      pluginPath = signalStore().writePlugin(opencodePluginSource());
    } catch (e) {
      console.error('[agent-signals] plugin opencode non scritto:', e.message);
    }
    return pluginPath;
  }

  /** Chiave del file di stato: il nome tmux (stabile ai riavvii), o la scheda. */
  const signalKey = (id, session) => session || `tab-${String(id).replace(/[^A-Za-z0-9_-]/g, '')}`;

  /**
   * Args ed env in più per il segnale esatto (docs/plans/46). Lo stato vecchio
   * si cancella: non deve accendere la sessione nuova. Un errore qui non
   * blocca la sessione, la lascia sull'euristica.
   */
  function signalInjection({ id, session, type, args, profileEnv }) {
    if (!signalStore) return { args: [], env: {} };
    try {
      const inj = injectFor(type, { pluginPath: type === 'opencode' ? ensurePlugin() : null, args, env: profileEnv });
      if (!inj.exact) return { args: [], env: {} };
      // Codex parla con OSC 9 nel terminale: un file non lo scriverebbe nessuno
      if (type === 'codex') return { args: inj.args, env: inj.env };
      const store = signalStore();
      const key = signalKey(id, session);
      store.ensureDir();
      store.remove(key);
      return { args: inj.args, env: { ...inj.env, [SIGNAL_ENV]: store.pathFor(key) } };
    } catch (e) {
      console.error('[agent-signals] iniezione non riuscita:', e.message);
      return { args: [], env: {} };
    }
  }

  /** Lo stato scritto da un hook arriva alla scheda che mostra quella sessione. */
  function onSignal(key, state) {
    for (const [id, c] of clients) if (c.signalKey === key) sendToRenderer('agent-signal', { id, state });
    if (agentTools) agentTools.noteState(key, state);
  }

  function dropSignal(key) {
    if (!signalStore || !key) return;
    try { signalStore().remove(key); } catch (e) { console.error('[agent-signals] file non rimosso:', e.message); }
  }

  /** Le variabili di locale presenti nell'env, da passare a tmux con `-e`. */
  function localeVars(env) {
    const out = {};
    for (const k of ['LANG', 'LC_ALL', 'LC_CTYPE']) if (env[k]) out[k] = env[k];
    return out;
  }

  function track(id, p, session, type) {
    const c = { p, session, type, dirty: false, signalKey: signalKey(id, session) };
    clients.set(id, c);
    // Uno stato scritto mentre l'app era chiusa (un permesso chiesto nel frattempo)
    const pending = signalStore ? signalStore().read(c.signalKey) : null;
    if (pending) sendToRenderer('agent-signal', { id, state: pending });
    p.onData((data) => {
      // Il segnale per la cattura periodica: senza output non c'e' niente di
      // nuovo da salvare.
      c.dirty = true;
      sendToRenderer('pty-data', { id, data });
    });
    p.onExit(({ exitCode, signal }) => {
      clients.delete(id);
      sendToRenderer('pty-exit', { id, exitCode, signal, session });
      if (agentTools && session) agentTools.noteState(session, 'gone');
    });
  }

  /* `name` diventa il TERM del processo (node-pty lo sovrascrive anche se
     env.TERM e' impostato). Deve essere un terminfo con 256 colori e `dim`:
     tmux traduce gli attributi secondo il terminfo del client, e con
     `xterm-color` (senza `dim`) i suggerimenti grigi di Claude Code
     arrivavano a xterm.js come testo normale. Stesso valore di
     TERMINAL_ENV in lib/binaries.js.

     `passthrough` (client psmux): la ConPTY che node-pty porta con se'
     (conpty.dll + OpenConsole.exe) passa l'output del client a xterm cosi'
     com'e'. Quella di Windows lo ridisegna dal suo buffer, e gli errori del
     client psmux ci restano dentro, dove nessun filtro li raggiunge
     (createOutputFilter in renderer/term-unicode.js, docs/plans/52). */
  function openPty(cmd, args, { cols, rows, cwd, env, passthrough = false }) {
    return pty.spawn(cmd, args, {
      name: TERM_NAME,
      cols: cols || DEFAULT_COLS,
      rows: rows || DEFAULT_ROWS,
      cwd,
      env,
      useConptyDll: passthrough,
    });
  }

  async function spawn({ id, type, cwd, resumeId, claudeAccountId, commandProfileId, label, sessionName = null, cols, rows, previousSession = null, env: place = 'local', childRequest = null, parent = null, parentLabel = null, task = null }) {
    if (!pty) return { ok: false, error: 'node-pty non installato. Esegui: npm install' };
    const where = parseEnvKey(place);
    if (!where) return { ok: false, error: `Ambiente non valido: ${place}` };
    if (isRemote(where)) return spawnRemote({ id, type, cwd, resumeId, claudeAccountId, commandProfileId, label, sessionName, cols, rows, remote: where });
    const r = await spawnLocal({ id, type, cwd, resumeId, claudeAccountId, commandProfileId, label, sessionName, cols, rows, previousSession, childRequest, restored: parent ? { parent, parentLabel, task } : null });
    if (childRequest && agentTools) agentTools.childStarted(childRequest, r);
    return r;
  }

  /**
   * Sessione su un server SSH o in una distro WSL: il processo locale e' il
   * client (ssh, wsl.exe), che sul server entra nella directory e lancia il
   * comando del profilo (lib/remote-env.js). Le directory si scrivono, non
   * si controllano: se manca, lo dice il server e si parte dalla home.
   */
  async function spawnRemote({ id, type, cwd, resumeId, claudeAccountId, commandProfileId, label, sessionName, cols, rows, remote }) {
    if (!REMOTE_TYPES.has(type)) return { ok: false, error: 'Su un ambiente remoto si aprono solo terminali e agenti, non Git o Editor.' };
    const dir = validateRemoteDir(cwd);
    if (!dir.ok) return { ok: false, error: dir.error };
    // La chiave andrebbe nella riga di comando del server, leggibile da tutti con `ps`
    if (claudeAccountId && claudeAccountId !== 'oauth') {
      return { ok: false, error: 'Su un ambiente remoto gli account a chiave API non si usano: scegli "OAuth" e fai il login di claude sul server.' };
    }
    const shell = type === 'shell';
    const session = viaTmux ? tmuxLib.sessionName(type) : null;
    let composed = { bin: null, args: [], baseArgs: [], profileEnv: {}, injectedEnv: {}, profile: null };
    if (!shell) {
      // Solo il segnale di Codex attraversa ssh (OSC 9 nel terminale); gli
      // altri scriverebbero un file sul disco del server, che nessuno legge.
      const inject = type === 'codex' ? (a, pEnv) => signalInjection({ id, session, type, args: a, profileEnv: pEnv }) : null;
      // Nessuna espansione locale di ~ e $VAR: valgono quelle del server
      const c = composeCommand(type, resumeId, commandProfileId, { profiles, home: null, env: {}, platform: 'linux', inject, sessionName });
      if (!c.ok) return { ok: false, error: c.error };
      composed = c;
    }
    const vars = { ...(composed.profileEnv || {}), ...(composed.injectedEnv || {}) };
    const secret = remoteSecretProblem(vars);
    if (secret) return { ok: false, error: secret };

    const clientName = remote.kind === 'ssh' ? 'ssh' : 'wsl.exe';
    const client = resolveClient(clientName);
    if (!client.path) return { ok: false, error: `'${clientName}' non trovato nel PATH.\n` + REMOTE_CLIENT_HINT[remote.kind] };
    const wrapped = wrapRemote({ env: remote, cwd: dir.dir, bin: composed.bin, args: composed.args, vars, shell, sshBin: client.path, wslBin: client.path });

    const env = augmentedEnv([wrapped.cmd], {}, withoutSignal(process.env), localeOpts());
    const sessionEnv = { PATH: pathOf(env), COLORTERM: env.COLORTERM, ...localeVars(env) };
    const key = envKey(remote);
    const profile = composed.profile;
    const r = await launch({
      id, type, session, cmd: wrapped.cmd, args: wrapped.args, cols, rows, previousSession: null,
      procCwd: os.homedir(), env, sessionEnv, replay: null,
      meta: {
        type,
        cwd: dir.dir,
        env: key,
        label: label || null,
        profile_id: (profile && profile.id) || null,
        profile_label: (profile && profile.label) || null,
        resume_id: resumeId || null,
        account_id: claudeAccountId || null,
        account_name: null,
      },
      historyEntry: {
        type,
        cwd: dir.dir,
        env: key,
        resumeId: resumeId || null,
        claudeAccountId: claudeAccountId || null,
        claudeAccountName: null,
        commandProfileId: (profile && profile.id) || null,
        commandProfileLabel: (profile && profile.label) || null,
        tmuxSession: session,
        cmd: shell ? `${key} shell` : [key, ...Object.entries(composed.profileEnv || {}).map(([k, v]) => `${k}=${v}`), composed.bin, ...composed.baseArgs].join(' '),
      },
    });
    if (!r.ok) return r;
    return { ok: true, cwd: dir.dir, env: key, session, moved: null, requested: dir.dir };
  }

  async function spawnLocal({ id, type, cwd, resumeId, claudeAccountId, commandProfileId, label, sessionName, cols, rows, previousSession, childRequest, restored }) {
    // Strumenti per aprire altre sessioni, o il compito se questa l'ha aperta un
    // agente (docs/plans/110). La parentela sta in tmux: senza, niente.
    const extras = (viaTmux && agentTools && agentTools.extrasFor({ type, childRequest, restored })) || { args: [], env: {}, meta: {} };
    if (extras.error) return { ok: false, error: extras.error };

    // Se la cartella non c'è più (un worktree tolto) la sessione parte altrove:
    // `moved` torna alla scheda, che lo dice
    const where = describeWorkdir(cwd);
    const workdir = where.dir;
    const session = viaTmux ? tmuxLib.sessionName(type) : null;
    const inject = (a, pEnv) => {
      const signals = signalInjection({ id, session, type, args: a, profileEnv: pEnv });
      return { args: [...signals.args, ...extras.args], env: { ...signals.env, ...extras.env } };
    };
    const { cmd, args, baseArgs, wrapped, commandLine, profileEnv, injectedEnv, missing, searchedPath, error, profile } = buildCommand(type, resumeId, commandProfileId, { profiles, inject, sessionName });
    if (!cmd) {
      if (error) return { ok: false, error };
      return {
        ok: false,
        error: `Binario '${missing}' non trovato nel PATH.\nPATH cercato: ${searchedPath}\n` + installHint(missing),
      };
    }

    const unsafe = childRequest ? childCommandProblem({ wrapped }) : null;
    if (unsafe) return { ok: false, error: unsafe };

    const identity = claudeIdentity(type, claudeAccountId, profile, profileEnv);
    if (identity.error) return { ok: false, error: identity.error };

    // Le variabili del profilo vengono per ultime: sono la scelta esplicita
    // dell'utente (es. CLAUDE_CONFIG_DIR) e devono vincere sui default.
    const env = { ...augmentedEnv([cmd], identity.vars, withoutSignal(process.env), localeOpts()), ...(profileEnv || {}), ...injectedEnv };
    // Al processo dentro tmux arrivano esplicitamente le variabili che
    // contano; il resto lo eredita dal server (vedi lib/tmux.js, spawnArgs).
    // pathOf: su Windows la chiave e' `Path`, e `env.PATH` darebbe undefined.
    const sessionEnv = { PATH: pathOf(env), COLORTERM: env.COLORTERM, ...localeVars(env), ...identity.vars, ...(profileEnv || {}), ...injectedEnv };
    const r = await launch({
      id, type, session, cmd, args, commandLine, cols, rows, previousSession,
      procCwd: workdir, env, sessionEnv,
      replay: viaTmux ? restoreFor({ type, previousSession, cmd, args }) : null,
      meta: {
        type,
        cwd: workdir,
        label: label || null,
        profile_id: (profile && profile.id) || null,
        profile_label: (profile && profile.label) || null,
        resume_id: resumeId || null,
        account_id: claudeAccountId || null,
        account_name: identity.name,
        ...extras.meta,
      },
      historyEntry: {
        type,
        cwd: workdir,
        resumeId: resumeId || null,
        claudeAccountId: claudeAccountId || null,
        claudeAccountName: identity.name,
        commandProfileId: (profile && profile.id) || null,
        commandProfileLabel: (profile && profile.label) || null,
        tmuxSession: session,
        // Il comando dell'utente, senza gli hook iniettati né il guscio di cmd.exe
        cmd: [...Object.entries(profileEnv || {}).map(([k, v]) => `${k}=${v}`), wrapped || cmd, ...baseArgs].join(' '),
      },
    });
    if (!r.ok) return r;
    // La directory risolta torna alla scheda: e' quella su cui il titolo
    // automatico cerca la conversazione, non quella digitata dall'utente.
    return { ok: true, cwd: workdir, session, moved: where.moved, requested: where.requested };
  }

  /**
   * Avvia il processo gia' composto: dentro tmux (il pty e' un client) o
   * figlio diretto dell'app. Comune a sessioni locali e remote.
   * `procCwd` e' la directory del processo locale: per una sessione remota
   * la home, perche' quella vera sta in `meta.cwd` ed e' sul server.
   */
  async function launch({ id, type, session, cmd, args, commandLine, cols, rows, previousSession, procCwd, env, sessionEnv, replay, meta, historyEntry }) {
    try {
      let p;
      if (viaTmux) {
        // Ripristino dopo un riavvio: la sessione stampa il testo di prima e
        // poi DIVENTA la shell (exec). Il testo finisce cosi' nella history di
        // tmux, che e' quella con cui scorre la rotella.
        const created = await tmux.control.create({
          name: session,
          cmd: replay ? replay.cmd : cmd,
          args: replay ? replay.args : args,
          cwd: procCwd,
          env: replay ? { ...sessionEnv, ...replay.env } : sessionEnv,
          cols,
          rows,
          meta,
        });
        if (!created.ok) return { ok: false, error: 'tmux: ' + created.error };
        // Il pty e' sempre e solo un client: uguale per sessioni nuove e riattaccate.
        p = openPty(tmux.bin, tmuxLib.attachArgs({ confPath: tmux.confPath, socket: tmux.socket, name: session }), { cols, rows, cwd: procCwd, env, passthrough: Boolean(tmux.attachBin) });
      } else {
        // Su Windows un .cmd passa da cmd.exe con la riga gia' composta
        // (lib/win-command.js): node-pty la usa cosi' com'e' invece di
        // ricomporla dall'argv con regole che cmd.exe non capirebbe.
        p = openPty(cmd, commandLine || args, { cols, rows, cwd: procCwd, env });
      }
      track(id, p, session, type);
      // Consumato: il file di prima ha fatto il suo mestiere e puo' contenere
      // segreti. Da qui in avanti si salva sotto il nome della sessione nuova.
      if (previousSession && scrollbackStore) scrollbackStore().remove(previousSession);
      // Anche il suo segnale: quella sessione non c'è più, nessuno lo leggerebbe
      if (previousSession && previousSession !== session) dropSignal(previousSession);
      if (session) syncSnapshot();
      history().append(historyEntry);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  /**
   * Riaggancia una sessione tmux esistente (riapertura dell'app).
   * Una sessione sparita nel frattempo e' un caso normale, non un errore:
   * il chiamante la degrada a "ricreabile via resume".
   */
  async function attach({ id, session, type, cols, rows }) {
    if (!viaTmux) return { ok: false, error: 'tmux non disponibile: niente a cui riattaccarsi.' };
    if (!tmuxLib.isAisSession(session)) return { ok: false, error: `Sessione non riconosciuta: ${session}` };
    if (!(await tmux.control.has(session))) return { ok: false, gone: true, error: `La sessione ${session} non esiste più.` };
    // Un client gia' attaccato a questa sessione appartiene a un renderer che
    // non c'e' piu' (hard refresh): si chiude, e la scheda nuova prende il suo posto.
    for (const [oldId, c] of clients) if (c.session === session) close(oldId);
    try {
      // Con psmux, l'exe della versione con cui la sessione e' nata (lib/tmux.js, attachBin)
      const bin = tmux.attachBin ? await tmux.attachBin(session).catch(() => tmux.bin) : tmux.bin;
      const p = openPty(bin, tmuxLib.attachArgs({ confPath: tmux.confPath, socket: tmux.socket, name: session }), {
        cols, rows, cwd: os.homedir(), env: augmentedEnv([bin], {}, process.env, localeOpts()),
        passthrough: Boolean(tmux.attachBin),
      });
      track(id, p, session, type);
      syncSnapshot();
      return { ok: true, session };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  /**
   * Aggiorna i metadati salvati sulla sessione tmux. L'etichetta cosi' torna al
   * riattacco; l'id della conversazione (resume_id) arriva qui quando il
   * titolo automatico lo scopre — e' cio' che rende ripristinabile dopo un
   * riavvio una sessione nata "nuova".
   */
  function setMeta(id, { label, resumeId, iconKey, iconMode, turnTree, turnAt } = {}) {
    const c = clients.get(id);
    if (!c || !c.session) return { ok: false };
    const meta = {};
    if (label !== undefined) meta.label = String(label || '');
    if (resumeId !== undefined) meta.resume_id = String(resumeId || '');
    if (iconKey !== undefined) meta.icon_key = String(iconKey || 'shell');
    if (iconMode !== undefined) meta.icon_mode = String(iconMode || 'auto');
    // La fotografia dell'ultimo giro (docs/plans/32): solo uno sha, mai altro
    if (turnTree !== undefined && isTreeId(turnTree)) {
      meta.turn_tree = String(turnTree);
      meta.turn_at = String(Number(turnAt) || Date.now());
    }
    tmux.control.setMeta(c.session, meta).then(syncSnapshot).catch(() => {});
    return { ok: true };
  }

  function setLabel(id, label) {
    return setMeta(id, { label });
  }

  /** Sessioni vive nel server tmux dell'app, con i loro metadati. Vuoto senza tmux. */
  async function listLive({ strict = false } = {}) {
    if (!viaTmux) return [];
    const attachedNow = new Set([...clients.values()].map((c) => c.session).filter(Boolean));
    return (await tmux.control.list({ strict })).map((s) => ({ ...s, attachedHere: attachedNow.has(s.name) }));
  }

  /*
   * Con la copy-mode aperta dallo scorrimento i tasti andrebbero ai comandi
   * della copy-mode (q, spazio, frecce) e non al programma. Si chiude prima,
   * come un terminale che torna in fondo quando scrivi; i tasti che arrivano
   * nel frattempo aspettano in coda, per non scavalcarsi.
   */
  function write(id, data) {
    const c = clients.get(id);
    if (!c) return;
    if (c.inMode) {
      c.inMode = false;
      c.typedSinceScroll = true;
      // Uno scroll ancora in volo aprirebbe la copy-mode DOPO la chiusura: si aspetta lui.
      c.pending = Promise.resolve(c.scrolling).then(() => tmux.control.cancelScroll(c.session)).catch(() => {});
    }
    if (!c.pending) { c.p.write(data); return; }
    const next = c.pending.then(() => { try { c.p.write(data); } catch {} });
    c.pending = next;
    next.then(() => { if (c.pending === next) c.pending = null; });
  }

  /**
   * Scorrimento nella history di tmux (vedi lib/tmux.js): `lines` righe
   * (> 0 verso l'alto), oppure salto a `fromBottom` righe dal fondo, oppure
   * nessuno dei due per leggere soltanto lo stato. null senza tmux: allora la
   * history e' quella di xterm e il renderer scorre da se'.
   */
  async function scroll(id, { lines, fromBottom } = {}) {
    const c = clients.get(id);
    if (!viaTmux || !c || !c.session) return null;
    const ctl = tmux.control;
    const moving = fromBottom !== undefined || lines !== undefined;
    const move = fromBottom !== undefined ? ctl.scrollTo(c.session, fromBottom)
      : lines !== undefined ? ctl.scroll(c.session, lines)
        : ctl.scrollState(c.session);
    if (moving) {
      // Il comando e' un processo a parte: puo' arrivare a tmux prima che si
      // sappia com'e' andata. Da subito i tasti vanno trattati come in
      // copy-mode (write la chiude, dopo aver aspettato questo).
      c.inMode = true;
      c.typedSinceScroll = false;
      c.scrolling = move.catch(() => null);
    }
    const state = await move.catch(() => null);
    // Se nel frattempo si e' scritto, la copy-mode l'ha gia' chiusa write.
    if (state && !c.typedSinceScroll) c.inMode = state.inMode;
    return state;
  }

  /** Cronologia della sola shell aperta, per la ricerca nella sidebar. */
  async function captureShell(id) {
    const c = clients.get(id);
    if (!viaTmux || !c || c.type !== 'shell' || !c.session) return null;
    return tmux.control.capture(c.session).catch(() => null);
  }

  /**
   * Il comando iniziale per una sessione che riparte con il testo di prima,
   * oppure null se non c'e' niente da ripristinare. Solo le shell: gli agenti
   * ricaricano la conversazione con --resume e sono TUI in alternate screen,
   * dove una cattura sarebbe un fotogramma, non una cronologia.
   */
  function restoreFor({ type, previousSession, cmd, args }) {
    if (!previousSession || !scrollbackStore || !shouldCapture({ type, alternate: false })) return null;
    const store = scrollbackStore();
    const text = store.read(previousSession);
    if (!text) return null;
    return replayCommand({ file: store.fileFor(previousSession), shell: cmd, args });
  }

  /**
   * Salva il testo di una sessione, se ha senso salvarlo. Si legge prima lo
   * stato del pane: con un pager o un vim aperto (alternate screen) si
   * terrebbe il file di prima, che e' piu' utile di un fotogramma.
   */
  async function captureOne(c) {
    if (!c.session || !scrollbackStore || !shouldCapture({ type: c.type, alternate: false })) return false;
    const state = await tmux.control.scrollState(c.session).catch(() => null);
    if (!state || !shouldCapture({ type: c.type, alternate: state.alternate })) return false;
    const text = await tmux.control.capture(c.session).catch(() => null);
    if (text == null) return false;
    scrollbackStore().save(c.session, text);
    c.dirty = false;
    return true;
  }

  /** Le sole sessioni che hanno scritto qualcosa dall'ultimo salvataggio. */
  function captureDirty() {
    if (!viaTmux || !scrollbackStore) return Promise.resolve();
    return Promise.all([...clients.values()].filter((c) => c.dirty).map((c) => captureOne(c).catch(() => false)));
  }

  /**
   * I file di sessioni che non esistono piu': l'app uccisa prima di poterli
   * cancellare li lascia indietro, e contengono cio' che si e' visto a
   * schermo. Senza questa passata la cartella cresce per sempre.
   *
   * Valide sono le sessioni vive E quelle del registro: dopo un riavvio tmux
   * non ne ha nessuna, e i file da ripristinare sono proprio di quelle che
   * vivono ormai solo nel registro. Questa passata gira prima del modal.
   */
  async function sweepScrollback() {
    if (!viaTmux || !scrollbackStore) return;
    try {
      const live = await tmux.control.list();
      const registered = liveStore ? liveStore().read() : [];
      scrollbackStore().sweep([...live, ...registered].map((s) => s.name));
    } catch { /* niente lista, niente pulizia: si riprova al prossimo avvio */ }
  }

  let captureTimer = null;
  /** Avvia il salvataggio periodico, dopo aver ripulito gli orfani dell'avvio precedente. */
  function startCapture(everyMs = CAPTURE_EVERY_MS) {
    if (captureTimer || !viaTmux || !scrollbackStore) return;
    sweepScrollback();
    captureTimer = setInterval(() => { captureDirty(); }, everyMs);
    // Il timer non deve tenere vivo il processo da solo.
    if (typeof captureTimer.unref === 'function') captureTimer.unref();
  }

  function stopCapture() {
    if (captureTimer) clearInterval(captureTimer);
    captureTimer = null;
  }

  function resize(id, cols, rows) {
    const c = clients.get(id);
    if (!c || !(cols > 0) || !(rows > 0)) return;
    try { c.p.resize(cols, rows); } catch {}
  }

  /**
   * Chiude il pty della scheda. Con tmux e' uno *stacco*: il client se ne va,
   * la sessione e il suo processo restano. Senza tmux il processo muore.
   */
  function close(id) {
    const c = clients.get(id);
    if (c) {
      try { c.p.kill(); } catch {}
      clients.delete(id);
      // Senza tmux il processo muore con il pty: il suo stato non serve più
      if (!c.session) dropSignal(c.signalKey);
    }
    return { ok: true, detached: Boolean(c && c.session) };
  }

  /** Dopo una kill-session tmux ha bisogno di un attimo per riflettere la lista. */
  const settle = () => new Promise((r) => setTimeout(r, 150));

  /** Termina davvero: uccide la sessione tmux (e con lei il processo), poi il client. */
  async function terminate(id) {
    const c = clients.get(id);
    if (c && c.session) { await tmux.control.kill(c.session); forget(c.session); }
    const r = close(id);
    if (c && c.session) { await settle(); await syncSnapshot(); }
    return r;
  }

  /** Termina una sessione tmux a cui non si e' attaccati (ripulitura dalla lista). */
  async function terminateSession(session) {
    if (!viaTmux || !tmuxLib.isAisSession(session)) return { ok: false };
    for (const [id, c] of clients) if (c.session === session) close(id);
    const ok = await tmux.control.kill(session);
    forget(session);
    await settle(); await syncSnapshot();
    return { ok };
  }

  /**
   * Sessioni da proporre in ripristino all'avvio: quelle nel registro che tmux
   * non ha piu'. Riallinea il registro nel farlo. Vedi lib/live-sessions.js.
   */
  async function restorable() {
    if (!viaTmux || !liveStore) return [];
    const { restorableSessions } = require('../lib/live-sessions');
    const live = await tmux.control.list();
    const { restorable: lost, reconciled } = restorableSessions(liveStore().read(), live);
    if (reconciled.length !== liveStore().read().length) liveStore().write(reconciled);
    return lost;
  }

  /** L'utente ha detto "non ora": il registro si svuota, altrimenti lo richiederebbe a ogni avvio. */
  function discardRestorable() {
    if (liveStore) liveStore().clear();
    return { ok: true };
  }

  /**
   * Il testo salvato di una sessione che non esiste piu'. Si cancella subito:
   * e' quello che si e' visto a schermo, e li' passano token e chiavi.
   */
  function forget(session) {
    if (session && scrollbackStore) scrollbackStore().remove(session);
    if (session) dropSignal(session);
  }

  /**
   * I file di stato di sessioni che non esistono più. Senza tmux nessuna
   * sopravvive all'app: si cancellano tutti.
   */
  async function sweepSignals() {
    if (!signalStore) return;
    try {
      const live = viaTmux ? (await tmux.control.list()).map((s) => s.name) : [];
      signalStore().sweep(live);
    } catch (e) { console.error('[agent-signals] pulizia non riuscita:', e.message); }
  }

  let stopSignals = null;
  /** All'avvio: via i file orfani, poi si ascoltano gli hook. */
  function startSignals() {
    if (stopSignals || !signalStore) return;
    sweepSignals();
    try {
      stopSignals = signalStore().watch(onSignal);
    } catch (e) {
      console.error('[agent-signals] osservazione non avviata, resta l euristica:', e.message);
    }
  }

  /** Alla chiusura dell'ultima finestra: stacca tutti i client. Con tmux le sessioni sopravvivono. */
  function closeAll() {
    for (const [, c] of clients) {
      try { c.p.kill(); } catch {}
    }
    clients.clear();
  }

  return {
    spawn, attach, listLive, sessionOf: (id) => (clients.get(id) || {}).session || null, setLabel, setMeta, restorable, discardRestorable, write, scroll, captureShell, resize, close, terminate, terminateSession, closeAll,
    startCapture, stopCapture, captureDirty, sweepScrollback, onSignal, sweepSignals, startSignals,
    get viaTmux() { return viaTmux; },
    get size() { return clients.size; },
    // compatibilita' con il nome precedente
    kill: close, killAll: closeAll,
  };
}

module.exports = { createPtyManager, isPtyAvailable: () => !!pty };
