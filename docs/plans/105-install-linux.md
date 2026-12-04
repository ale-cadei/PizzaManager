# 105 — `npm run install:linux` (`feat/install-linux`)

Su macOS e Windows l'app installata si rifà da `main` con un comando
(`install:mac`, `install:win`). Su Linux mancava: c'era solo `dist:linux`, che
lascia i pacchetti in `dist/` e l'installazione a mano.

## Decisioni

- **`.deb`, non AppImage.** Sulle Ubuntu recenti AppArmor nega a Electron i
  namespace utente del suo sandbox e l'AppImage non parte senza
  `--no-sandbox`; il `.deb` installa `chrome-sandbox` setuid. L'unico
  vantaggio dell'AppImage (l'aggiornamento automatico) a una build locale non
  serve: senza il marcatore `buildFrom=release` l'updater è spento
  (`lib/update-policy.js`).
- **Solo il `.deb`** (`electron-builder --linux deb`), non anche l'AppImage
  come `dist:linux`: metà del tempo di build.
- **`sudo apt-get install -y --reinstall ./…deb`**: apt risolve le dipendenze
  (dpkg no); `--reinstall` perché la versione cambia solo con le release e
  apt altrimenti direbbe «già installato».
- Come gli altri due: si ferma se l'app installata è aperta
  (`pgrep -f '^/opt/PizzaManager/'`: ancorato, perché il server tmux ha il
  percorso della config nella riga e resta vivo ad app chiusa; senza `^` lo
  script diceva sempre «è aperta»), riallinea i moduli con `npm ci`, e un
  `.deb` vecchio in `dist/` viene tolto prima della build, così una build
  fallita non installa quello precedente.
- Se `npm ci` fallisce il messaggio rimanda a `build-essential`: è il caso
  tipico (manca `cc1plus`, `node-pty` non si compila).

## Verifica

- `tests/install-linux.test.js`: ordine dei passi e casi d'errore con uno
  `spawn` finto.
- Prima installazione vera sulla macchina Linux: da fare (serve
  `build-essential`).
