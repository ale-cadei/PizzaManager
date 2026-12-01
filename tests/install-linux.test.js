const assert = require('node:assert');
const path = require('path');
const { test: ok } = require('node:test');
const { installLinux, debPath, INSTALL_DIR } = require('../scripts/install-linux');

const ROOT = '/src/PizzaManager';
const quiet = () => {};

/* Un finto spawnSync: registra le chiamate e risponde per comando. */
function fakeSpawn({ running = false, ci = 0, build = 0, apt = 0 } = {}) {
  const calls = [];
  const spawn = (cmd, args = []) => {
    calls.push([cmd, ...args]);
    if (cmd === 'pgrep') return { status: running ? 0 : 1 };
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
  assert.deepStrictEqual(calls, [['pgrep', '-f', `${INSTALL_DIR}/`]], 'niente build né apt');
  assert.ok(/aperta/.test(errors.join()), errors.join());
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
