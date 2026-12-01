#!/usr/bin/env node
/* Costruisce PizzaManager per Linux e la installa (`npm run install:linux`).
 * È il gemello di scripts/install-mac.sh e install-win.js: l'app installata è
 * una fotografia del codice al momento del build, dopo un merge va rifatta.
 *
 * Il formato è il `.deb`, installato con apt in /opt/PizzaManager, con la voce
 * nel menu delle applicazioni. Non l'AppImage: sulle Ubuntu recenti AppArmor
 * nega a Electron i namespace utente che servono al suo sandbox, mentre il
 * `.deb` installa `chrome-sandbox` setuid e parte senza storie. E una build
 * locale non ha il marcatore `buildFrom=release` (lib/update-policy.js),
 * quindi l'aggiornamento automatico dell'AppImage non servirebbe comunque. */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PRODUCT = 'PizzaManager';
const INSTALL_DIR = `/opt/${PRODUCT}`;

/* electron-builder chiama le architetture come Debian: x64 → amd64. */
const DEB_ARCH = { x64: 'amd64', arm64: 'arm64', arm: 'armv7l', ia32: 'i386' };

/** Dove electron-builder mette il `.deb` (artifactName in package.json). */
function debPath(root, arch) {
  return path.join(root, 'dist', `${PRODUCT}-linux-${DEB_ARCH[arch] || arch}.deb`);
}

/* Due istanze (questa e `npm start`, o la copia installata aperta) sarebbero
   due client sullo stesso socket tmux e sulla stessa cartella dati.
   Lo schema è ancorato all'inizio della riga: il server tmux delle sessioni
   (`/usr/bin/tmux -L aisession -f /opt/PizzaManager/…/tmux.conf`) ha il
   percorso nel mezzo e resta vivo apposta ad app chiusa, quindi senza `^`
   l'app risulterebbe sempre aperta. I processi di Electron partono tutti da
   /opt/PizzaManager/aisessionmanager, anche lanciata dal link in /usr/bin. */
function isRunning(spawn) {
  return spawn('pgrep', ['-f', `^${INSTALL_DIR}/`]).status === 0;
}

function installLinux({
  platform = process.platform,
  arch = process.arch,
  spawn = spawnSync,
  exists = fs.existsSync,
  remove = (p) => fs.rmSync(p, { force: true }),
  root = path.join(__dirname, '..'),
  log = console.log,
  error = console.error,
} = {}) {
  if (platform !== 'linux') {
    error('install:linux gira solo su Linux (su macOS: npm run install:mac, su Windows: npm run install:win).');
    return 1;
  }
  if (isRunning(spawn)) {
    error(`${PRODUCT} è aperta: chiudila e rilancia.`);
    return 1;
  }
  const opts = { cwd: root, stdio: 'inherit' };

  // electron-builder impacchetta i node_modules che trova: una dipendenza
  // aggiunta da un merge resterebbe fuori (install-mac.sh, monaco-editor).
  if (spawn('npm', ['ci'], opts).status !== 0) {
    error('npm ci non riuscito. Di solito manca il compilatore per node-pty: sudo apt install build-essential python3');
    return 1;
  }

  // Un .deb rimasto da una build precedente non deve finire installato al
  // posto di quello che questa build non è riuscita a produrre.
  const deb = debPath(root, arch);
  remove(deb);
  if (spawn('npx', ['electron-builder', '--linux', 'deb'], opts).status !== 0) {
    error('Build non riuscita: vedi l\'output di electron-builder qui sopra.');
    return 1;
  }
  if (!exists(deb)) {
    error(`Build finita ma non trovo ${path.relative(root, deb)}.`);
    return 1;
  }

  // --reinstall: la versione in package.json cambia solo con le release, e
  // senza apt direbbe «già installato» ignorando la build nuova.
  const apt = spawn('sudo', ['apt-get', 'install', '-y', '--reinstall', deb], opts);
  if (apt.status !== 0) {
    error(`apt-get è uscito con codice ${apt.status}.`);
    return 1;
  }
  log(`Installata: ${INSTALL_DIR} (menu applicazioni → ${PRODUCT})`);
  return 0;
}

if (require.main === module) process.exitCode = installLinux();

module.exports = { installLinux, debPath, INSTALL_DIR };
