const { app, BrowserWindow, ipcMain, dialog, Notification, Menu, shell, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const { getDefaultShell, platformLabel } = require('./lib/shell');
const { getLoginPathSync, primeLoginPath } = require('./lib/login-path');
const path = require('path');
const { resolveAllBinaries } = require('./lib/binaries');
const { checkDeps, backendInfo } = require('./lib/setup-check');
const { detectTmux } = require('./lib/tmux');
const { devProfile } = require('./lib/dev-profile');
const { createHistoryStore } = require('./lib/history');
const { createAccountStore } = require('./lib/accounts');
const { createProfileStore } = require('./lib/profiles');
const { createLiveSessionsStore } = require('./lib/live-sessions');
const { createScrollbackStore } = require('./lib/scrollback');
const { createAgentSignalStore } = require('./lib/agent-signals');
const { listClaudeSessions } = require('./lib/claude-sessions');
const { listOpencodeSessionsIn, opencodeHistoryDirs } = require('./lib/opencode-sessions');
const { listCodexSessions } = require('./lib/codex-sessions');
const { listAntigravitySessions } = require('./lib/antigravity-sessions');
const { listCopilotSessions } = require('./lib/copilot-sessions');
const { createSearchWorker } = require('./lib/search-worker');
const { createUsageWorker } = require('./lib/usage/usage-worker');
const { computeRecentDirs } = require('./lib/recent-dirs');
const { findProjectRoot } = require('./lib/project-root');
const { listExtensions } = require('./lib/extensions');
const { createWindow } = require('./app/window');
const { runMenuAction } = require('./app/menu');
const { createPtyManager } = require('./app/pty');
const { createAgentTools } = require('./app/agent-tools');
const { registerClipboardHandlers } = require('./app/clipboard');
const { installQuitCapture } = require('./app/quit-capture');
const { registerExportHandlers } = require('./app/export');
const { registerGitHandlers } = require('./app/git');
const { registerEditorHandlers } = require('./app/editor');
const { registerKernelHandlers } = require('./app/notebook-kernel');
const { registerNotifyHandlers } = require('./app/notify');
const { registerUpdateHandlers } = require('./app/updater');
const { registerFeedbackHandlers } = require('./app/feedback');
const { registerRemoteEnvHandlers } = require('./app/remote-envs');

// La cartella dei dati NON segue il nome dell'app. Electron la deriva da
// productName: un rebrand ("PizzaManager") la sposterebbe in una cartella nuova
// e vuota, e l'utente si ritroverebbe senza profili, cronologia e account —
// e' successo. Il nome qui e' fisso per sempre, qualunque cosa dica package.json.
// AISESS_PROFILE=nome (istanza di prova, lib/dev-profile.js): cartella e socket tmux suoi.
const USER_DATA_DIR_NAME = 'AISessionManager';
const profile = devProfile(process.env, USER_DATA_DIR_NAME);
app.setPath('userData', path.join(app.getPath('appData'), profile.userDataDir));

let mainWindow = null;

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// Gli store si creano alla prima richiesta: app.getPath('userData') va chiamato
// quando Electron e' pronto, non al caricamento del modulo.
const lazy = (make) => { let v = null; return () => (v || (v = make())); };
const history = lazy(() => createHistoryStore({ dir: app.getPath('userData') }));
const accounts = lazy(() => createAccountStore({ dir: app.getPath('userData') }));
const profiles = lazy(() => createProfileStore({ dir: app.getPath('userData') }));
const liveStore = lazy(() => createLiveSessionsStore({ dir: app.getPath('userData') }));
const scrollbackStore = lazy(() => createScrollbackStore({ dir: app.getPath('userData') }));
const signalStore = lazy(() => createAgentSignalStore({ dir: app.getPath('userData') }));
// Ricerca nei messaggi delle conversazioni: in un thread, il main resta libero
const conversationSearch = lazy(() => createSearchWorker());
// Anche i consumi: il primo giro legge centinaia di MB (piano 108)
const usageWorker = lazy(() => createUsageWorker({ dir: app.getPath('userData') }));

// tmux (su Windows il psmux del pacchetto, piani 06 e 52) tiene vive le sessioni ad app chiusa; senza, muoiono con la finestra.
const tmux = detectTmux({ confPath: path.join(__dirname, 'app', 'tmux.conf'), psmuxConfPath: path.join(__dirname, 'app', 'psmux.conf'),
  psmux: { packaged: app.isPackaged, resourcesPath: process.resourcesPath, appDir: __dirname }, socket: profile.socket });

// Gli strumenti con cui un agente apre altre sessioni (piano 110)
const agentTools = createAgentTools({ ipcMain, ptys: () => ptys, profiles, signalStore, sendToRenderer, dir: app.getPath('userData') });

const ptys = createPtyManager({
  accounts, history, profiles: { load: () => profiles().load() }, sendToRenderer, tmux, liveStore, scrollbackStore, signalStore, agentTools,
  // Lingua di sistema: sceglie LANG per i processi quando l'app, avviata dal
  // Finder, non ce l'ha. Funzione perche' app.getLocale() vale solo dopo `ready`.
  systemLocale: () => { try { return app.getLocale(); } catch { return null; } },
});

function fail(prefix, e) {
  return { ok: false, error: prefix + String((e && e.message) || e) };
}

// ---------- Finestra e ciclo di vita ----------
ipcMain.handle('menu-action', async (event, { action } = {}) => runMenuAction(action, mainWindow));
app.whenReady().then(() => {
  // La shell di login si interroga in background: la finestra appare subito,
  // gli handler che hanno bisogno del PATH completo la aspettano (await).
  primeLoginPath();
  // Il testo delle shell: via i file orfani, poi si salva a intervalli (un
  // riavvio non avvisa); l'ultima volta prima di uscire la fa quitCapture.
  ptys.startCapture();
  // Lo stato esatto che gli hook degli agenti scrivono su file (piano 46)
  ptys.startSignals();
  agentTools.start();
  mainWindow = createWindow({ onRendererReload: () => ptys.closeAll() });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow({ onRendererReload: () => ptys.closeAll() });
  });
});

app.on('window-all-closed', () => {
  // Con tmux e' uno stacco: le sessioni restano vive e si ritrovano alla riapertura.
  ptys.closeAll();
  if (process.platform !== 'darwin') app.quit();
});

// ---------- PTY ----------
ipcMain.handle('pty-spawn', async (event, opts) => ptys.spawn(opts));
ipcMain.handle('pty-attach', async (event, opts) => ptys.attach(opts));
ipcMain.on('pty-write', (event, { id, data }) => ptys.write(id, data));
ipcMain.on('pty-resize', (event, { id, cols, rows }) => ptys.resize(id, cols, rows));
ipcMain.handle('pty-scroll', (event, { id, ...req }) => ptys.scroll(id, req));
ipcMain.handle('pty-capture-shell', (event, { id } = {}) => ptys.captureShell(id));
// 'pty-kill' chiude il pty della scheda: con tmux e' uno stacco, il processo resta.
ipcMain.handle('pty-kill', async (event, { id }) => ptys.close(id));
ipcMain.handle('pty-terminate', async (event, { id }) => ptys.terminate(id));
ipcMain.handle('list-live-sessions', async () => ptys.listLive());
ipcMain.on('pty-set-label', (event, { id, label }) => ptys.setLabel(id, label));
ipcMain.on('pty-set-meta', (event, { id, ...meta }) => ptys.setMeta(id, meta));
// Dopo un riavvio della macchina: cosa c'era e non c'e' piu' (lib/live-sessions.js)
ipcMain.handle('restorable-sessions', async () => ptys.restorable());
ipcMain.handle('discard-restorable', async () => ptys.discardRestorable());
ipcMain.handle('terminate-session', async (event, { session } = {}) => ptys.terminateSession(session));

// ---------- Ambiente ----------
ipcMain.handle('get-defaults', async () => {
  await primeLoginPath();
  return {
    shell: getDefaultShell(),
    homedir: os.homedir(),
    platform: process.platform,
    label: platformLabel(process.platform, getDefaultShell()),
    path: getLoginPathSync(),
    binaries: resolveAllBinaries(),
    tmux: { available: ptys.viaTmux, ...backendInfo({ available: ptys.viaTmux, path: tmux && tmux.bin, version: tmux && tmux.psmuxVersion }) },
  };
});

// Binari, PATH e (per la schermata vuota) che cosa manca: lib/setup-check.js. tmux si attiva solo ripartendo.
ipcMain.handle('check-deps', async () => { await primeLoginPath(); return checkDeps({ tmuxAvailable: ptys.viaTmux }); });
ipcMain.handle('app-relaunch', () => { app.relaunch(); app.quit(); });

ipcMain.handle('dialog-cwd', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// ---------- Cronologia e directory recenti ----------
ipcMain.handle('get-history', async () => history().load());

ipcMain.handle('get-recent-dirs', async (event, { limit, env } = {}) => {
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  try {
    return computeRecentDirs(history().load(), { limit, env, exists: isDir });
  } catch (e) {
    console.error('get-recent-dirs fallito:', e);
    return [];
  }
});

ipcMain.handle('resolve-project', async (event, { cwd } = {}) => {
  try {
    return { ok: true, root: findProjectRoot(cwd) };
  } catch (e) {
    console.error('resolve-project fallito:', e);
    return { ...fail('', e), root: null };
  }
});

// ---------- Account Claude ----------
// Le chiavi API non lasciano mai il main process: alla UI vanno solo id+nomi.
ipcMain.handle('list-claude-accounts', async () => ({ oauth: accounts().detectOauth(), accounts: accounts().list() }));
ipcMain.handle('add-claude-account', async (event, payload = {}) => accounts().add(payload));
ipcMain.handle('delete-claude-account', async (event, { id } = {}) => accounts().remove(id));

// ---------- Profili di comando ----------
ipcMain.handle('get-command-profiles', async () => {
  try {
    return { ok: true, config: profiles().load(), defaults: profiles().defaults() };
  } catch (e) {
    console.error('get-command-profiles fallito:', e);
    return { ...fail('', e), config: { version: 1, profiles: {} }, defaults: {} };
  }
});

ipcMain.handle('save-command-profiles', async (event, { profiles: raw } = {}) => {
  const v = profiles().validate(raw);
  if (!v.ok) return v;
  try {
    return { ok: true, config: profiles().save({ profiles: raw }) };
  } catch (e) {
    return fail('Salvataggio fallito: ', e);
  }
});

ipcMain.handle('reset-command-profiles', async () => {
  try {
    return { ok: true, config: profiles().save({ profiles: profiles().defaults() }) };
  } catch (e) {
    return fail('Ripristino fallito: ', e);
  }
});

// ---------- Scoperta sessioni native ----------
ipcMain.handle('list-opencode-sessions', async (event, { limit, dirs } = {}) => listOpencodeSessionsIn(Array.isArray(dirs) ? dirs : opencodeHistoryDirs(history().load()), limit));
ipcMain.handle('list-codex-sessions', async (event, { limit } = {}) => {
  try { return listCodexSessions(limit); } catch (e) { return { ...fail('', e), sessions: [] }; }
});
ipcMain.handle('list-claude-sessions', async (event, { limit } = {}) => {
  try { return listClaudeSessions(limit); } catch (e) { return { ...fail('', e), sessions: [] }; }
});
ipcMain.handle('list-antigravity-sessions', async (event, { limit } = {}) => {
  try { return listAntigravitySessions(limit); } catch (e) { return { ...fail('', e), sessions: [] }; }
});
ipcMain.handle('list-copilot-sessions', async (event, { limit } = {}) => {
  try { return listCopilotSessions(limit); } catch (e) { return { ...fail('', e), sessions: [] }; }
});
ipcMain.handle('list-extensions', async (event, { cwd } = {}) => listExtensions({ cwd: typeof cwd === 'string' ? cwd : null }));
ipcMain.handle('search-conversations', async (event, { query, scope, allSnippets } = {}) => conversationSearch().search(query, scope, allSnippets));
// Una conversazione in Markdown: il percorso lo sceglie il dialog, non il renderer
registerExportHandlers(ipcMain, { getWindow: () => mainWindow });

// ---------- Uso di token: sessione, finestra 5h, settimana (barra in basso) ----------
// `tab` porta solo id: la config dir dell'account la ricava lib/usage dai profili
ipcMain.handle('usage-snapshot', async (event, { active, tab } = {}) => usageWorker().collect({ active, tab, loginPath: getLoginPathSync() }));

// ---------- Appunti (per term-clipboard.js nel renderer) ----------
registerClipboardHandlers(ipcMain);
registerRemoteEnvHandlers(ipcMain, { history: { load: () => history().load() } }); // ssh e WSL nella nuova sessione (piani 93, 96)
registerUpdateHandlers(ipcMain, { electron: { app, shell }, sendToRenderer });
registerFeedbackHandlers(ipcMain, { electron: { app, shell }, viaTmux: () => ptys.viaTmux });
registerGitHandlers(ipcMain, { userDataDir: () => app.getPath('userData') });
const quitCapture = installQuitCapture({ app, ptys }); // un quit annullato dall'editor la fa ripartire
registerEditorHandlers(ipcMain, { electron: { app, shell, BrowserWindow, dialog, clipboard }, onQuitCancelled: quitCapture.reset });
registerKernelHandlers(ipcMain, { app }); // kernel dei notebook (docs/plans/79)

// ---------- Notifiche di sistema e badge (docs/plans/38) ----------
registerNotifyHandlers(ipcMain, { electron: { app, Notification, Menu }, getWindow: () => mainWindow, sendToRenderer, icon: path.join(__dirname, 'assets', 'notification-icon.png') });
