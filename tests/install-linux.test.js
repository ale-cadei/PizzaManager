const assert = require('node:assert');
const path = require('path');
const { test: ok } = require('node:test');
const { installLinux, debPath, INSTALL_DIR } = require('../scripts/install-linux');

const ROOT = '/src/PizzaManager';
const quiet = () => {};

/* Righe di comando come le vede `pgrep -f`. Il server tmux delle sessioni ha
   nella sua il percorso della config dentro /opt/PizzaManager, e resta vivo
   ad app chiusa: è proprio lì che sta la trappola. */
const APP_PROCS = [
  '/opt/PizzaManager/aisessionmanager',
  '/opt/PizzaManager/aisessionmanager --type=zygote --no-zygote-sandbox',
];
const TMUX_SERVER = '/usr/bin/tmux -L aisession -f /opt/PizzaManager/resources/app.asar.unpacked/app/tmux.conf new-session -d -s ais-shell-x';

/* Un finto spawnSync: registra le chiamate e risponde per comando. `pgrep -f`
   applica davvero lo schema (regex estesa) alle righe di `processes`. */
function fakeSpawn({ running = false, processes, ci = 0, build = 0, apt = 0 } = {}) {
  const procs = processes || (running ? APP_PROCS : []);
  const calls = [];
  const spawn = (cmd, args = []) => {
    calls.push([cmd, ...args]);
    if (cmd === 'pgrep') {
      const re = new RegExp(args[args.indexOf('-f') + 1]);
      return { status: procs.some((p) => re.test(p)) ? 0 : 1 };
    }
    if (cmd === 'npm') return { status: ci };
    if (cmd === 'npx') return { status: build };
    return { status: apt };
  };
  return { spawn, calls };
}

function run(opts = {}) {
  const errors = [];
  const lines = [];
  const removed = [];
  const code = installLinux({
    platform: 'linux', arch: 'x64', root: ROOT, exists: () => true,
    remove: (p) => removed.push(p), log: (l) => lines.push(l), error: (l) => errors.push(l),
    ...opts,
  });
  return { code, errors, lines, removed };
}

ok('install:linux: riallinea i moduli, costruisce il .deb e lo installa con apt', () => {
  const { spawn, calls } = fakeSpawn();
  const { code, lines } = run({ spawn });
  assert.strictEqual(code, 0);
  const deb = path.join(ROOT, 'dist', 'PizzaManager-linux-amd64.deb');
  assert.deepStrictEqual(calls.slice(1), [
    ['npm', 'ci'],
    ['npx', 'electron-builder', '--linux', 'deb'],
    ['sudo', 'apt-get', 'install', '-y', '--reinstall', deb],
  ]);
  assert.ok(lines.some((l) => l.includes(INSTALL_DIR)), lines.join('\n'));
});

ok('install:linux: toglie il .deb vecchio prima di costruire', () => {
  const { spawn } = fakeSpawn();
  const { removed } = run({ spawn });
  assert.deepStrictEqual(removed, [path.join(ROOT, 'dist', 'PizzaManager-linux-amd64.deb')]);
});

ok('install:linux: con PizzaManager aperta si ferma prima di costruire', () => {
  const { spawn, calls } = fakeSpawn({ running: true });
  const { code, errors } = run({ spawn });
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(calls.map((c) => c[0]), ['pgrep'], 'niente build né apt');
  assert.ok(/aperta/.test(errors.join()), errors.join());
});

ok('install:linux: il server tmux delle sessioni, vivo ad app chiusa, non conta come app aperta', () => {
  const { spawn, calls } = fakeSpawn({ processes: [TMUX_SERVER] });
  const { code, errors } = run({ spawn });
  assert.strictEqual(code, 0, errors.join());
  assert.ok(calls.some((c) => c[0] === 'npx'), 'costruisce');
});

ok('install:linux: app aperta insieme al server tmux, si ferma', () => {
  const { spawn } = fakeSpawn({ processes: [TMUX_SERVER, ...APP_PROCS] });
  assert.strictEqual(run({ spawn }).code, 1);
});

ok('install:linux: se npm ci fallisce rimanda a build-essential e non costruisce', () => {
  const { spawn, calls } = fakeSpawn({ ci: 1 });
  const { code, errors } = run({ spawn });
  assert.strictEqual(code, 1);
  assert.ok(!calls.some((c) => c[0] === 'npx' || c[0] === 'sudo'));
  assert.ok(/build-essential/.test(errors.join()), errors.join());
});

ok('install:linux: una build fallita non installa niente', () => {
  const { spawn, calls } = fakeSpawn({ build: 1 });
  assert.strictEqual(run({ spawn }).code, 1);
  assert.ok(!calls.some((c) => c[0] === 'sudo'));
});

ok('install:linux: build finita ma senza .deb non chiama apt', () => {
  const { spawn, calls } = fakeSpawn();
  const { code, errors } = run({ spawn, exists: () => false });
  assert.strictEqual(code, 1);
  assert.ok(!calls.some((c) => c[0] === 'sudo'));
  assert.ok(/\.deb/.test(errors.join()), errors.join());
});

ok('install:linux: apt fallito è un errore', () => {
  const { spawn } = fakeSpawn({ apt: 100 });
  assert.strictEqual(run({ spawn }).code, 1);
});

ok('install:linux: fuori da Linux rimanda agli altri comandi', () => {
  const { spawn, calls } = fakeSpawn();
  const { code, errors } = run({ spawn, platform: 'darwin' });
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(calls, []);
  assert.ok(/install:mac/.test(errors.join()) && /install:win/.test(errors.join()), errors.join());
});

ok('debPath: il nome che electron-builder dà al .deb per ogni architettura', () => {
  assert.strictEqual(debPath(ROOT, 'x64'), path.join(ROOT, 'dist', 'PizzaManager-linux-amd64.deb'));
  assert.strictEqual(debPath(ROOT, 'arm64'), path.join(ROOT, 'dist', 'PizzaManager-linux-arm64.deb'));
});
