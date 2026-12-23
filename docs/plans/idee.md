# Idee — feature da valutare

Raccolta dal brainstorming del 2026-09-23. Non sono piani: quando un'idea
diventa un branch, qui si spunta «piano» e si rimanda al file numerato
(`NN-nome.md`), che resta la fonte di verità.

Legenda passi: **studio** = capire se/come farla · **piano** = file in
`docs/plans/` · **fatto** = mergiato su `main` · **provato** = verificato
nell'app installata.

---

## Prima di tutto

### Dividere `renderer/renderer.js`
Piano: [21-split-renderer.md](21-split-renderer.md). Era a 1464 righe
(limite 800): avvio, modali nuova sessione / resume / account, creazione e
chiusura delle schede, titoli automatici, attenzione e «sta lavorando»,
ripristino dopo riavvio, ordine manuale, menubar, resize della sidebar,
barra usage. Quasi ogni feature qui sotto ci mette le mani: dividerlo
prima le rende più economiche. Refactor puro, stesso comportamento, merge in
giornata.

- [x] piano
- [x] fatto (PR #30)
- [x] provato

---

## Agenti in parallelo

### Ogni agente nel suo git worktree
«Nuova sessione in un worktree»: l'app crea `git worktree add` su un branch
nuovo, ci lancia l'agente, la card mostra il branch. A lavoro finito: «Unisci»
o «Butta» (rimuove worktree e branch). Due agenti sullo stesso repo smettono di
pestarsi i file.

- [x] studio — fatto con l'utente il 2026-10-01: worktree in
      `<Progetto>.worktrees/`, base = branch corrente, `node_modules` in
      symlink, Unisci prudente / Tieni il branch / Butta, sotto-sezioni nel
      gruppo del progetto
- [x] piano — [36-sessione-worktree.md](36-sessione-worktree.md)
- [ ] fatto (branch `feat/sessione-worktree`, PR aperta)
- [x] provato — repository di prova: crea, Unisci, conflitto, Butta con
      modifiche, Tieni il branch + Resume, worktree fatti fuori dall'app

### Pannello «cosa ha cambiato»
Accanto al terminale, `git diff` del progetto della sessione: file toccati,
righe +/−, aggiornato mentre l'agente lavora. Con i worktree: diff del branch
contro `main`.

- [x] studio — fatto con l'utente il 2026-10-01: pannello sovrapposto al
      terminale con linguetta-contatore, contro `HEAD` o contro la base del
      worktree, contatore sulla riga del worktree, Unisci passa dal pannello,
      solo lettura
- [x] piano — [32-pannello-modifiche.md](32-pannello-modifiche.md)
- [ ] fatto
- [ ] provato

### Review attiva: commenti, commit, PR e merge dall'app
Il pannello delle modifiche è in sola lettura e «Unisci» vale solo per i
worktree. Quattro pezzi, un piano e un branch ciascuno, in quest'ordine:
1. commenti sulle righe del diff, inviati all'agente come prompt (incollati,
   l'Invio lo dà l'utente) — [44-review-commenti.md](44-review-commenti.md);
2. commit dal pannello: stage/unstage per file e messaggio (prima scrittura
   del pannello: lock, agente che lavora nello stesso momento);
3. merge di un branch qualsiasi, non solo worktree → base;
4. push di un branch. L'apertura della PR no (deciso il 2026-10-09): la si
   fa a mano o la fa l'agente, niente `gh` né token nell'app.

- [x] studio — fatto con l'utente il 2026-10-08: ordine sopra; commenti per
      riga, in memoria, solo schede agente
- [x] piano — 44 (commenti, fatto), 53 (commit, fatto), 54 (unisci un
      branch, fatto), 55 (push dal selettore dei branch, fatto); poi,
      chiesti il 2026-10-09: 56 (scartare un file, fatto), 57 (commento su più
      righe, fatto)
- [ ] fatto
- [ ] provato

### Conflitti risolti dall'agente
Dal pannello «Conflitti» (piano 69) un pulsante «Chiedi all'agente» che manda
alla sessione agente del repository un prompt con l'operazione a metà e
l'elenco dei file, incollato come i commenti sul diff (piano 44). Lasciato
fuori dal 69 su scelta dell'utente (2026-10-28).

- [ ] studio
- [ ] piano
- [ ] fatto
- [ ] provato

### Segnale esatto «ha finito / ti sta chiedendo qualcosa»
Oggi il lampeggio c'è, ma è **dedotto dall'output** (`renderer/attention.js`:
soglie di byte e di tempo) e si vede solo dentro l'app. L'idea:
- per Claude, usare i suoi hook `Stop` e `Notification`: è Claude stesso a
  dire «ho finito» o «mi serve un permesso», niente euristiche; distingue anche
  i due casi (lampeggio diverso per «aspetta te»);
- notifica di sistema macOS/Linux e badge sul Dock quando l'app non è in
  primo piano;
- Codex/opencode restano sull'euristica attuale.

Le notifiche di sistema si fanno subito sul segnale di oggi, senza toccarlo:
[38-notifiche-sistema.md](38-notifiche-sistema.md) (fatto, provato su
macOS; Linux da provare). Il segnale esatto (hook) resta qui, ci lavora Ale.

- [x] studio — fatto il 2026-10-08: Claude con `--settings`, opencode con un
      plugin in `OPENCODE_CONFIG_CONTENT`, Codex con OSC 9 (i suoi hook
      iniettati vengono saltati dalla fiducia per hash). Antigravity resta
      sull'euristica: hook solo in `~/.gemini/config/hooks.json`, globali;
      da riprendere quando li renderà iniettabili per processo
- [x] piano — [46-hook-esatti.md](46-hook-esatti.md)
- [x] fatto — branch `feat/hooks-esatti`, verifiche nel piano
- [ ] provato

### Il nome della sessione anche a Codex e Antigravity
Il piano [86](86-nome-sessione-alla-cli.md) passa a Claude il nome dato nel
dialog «Nuova sessione» (`--name`). Codex 0.166.0 e agy 1.2.4 non hanno un
flag: il nome si cambia solo con `/rename` dentro l'interfaccia, e scriverlo
nel terminale è stato scartato (tempi dell'interfaccia, segnale «ha finito»).
Codex ha una API interna `thread/name/set`, troppo costosa da agganciare oggi.
Da riprendere quando avranno un flag di avvio.

- [ ] studio
- [ ] piano
- [ ] fatto
- [ ] provato

---

## Navigazione e memoria

### Ricerca in tutte le conversazioni passate
Casella di ricerca testuale sui `.jsonl` di Claude, Codex e opencode (i
lettori esistono già in `lib/*-sessions.js`); risultato → «Riprendi» con
`--resume` nella sua directory.

- [x] studio — scansione senza indice (~1,5 s su 300 MB), solo nei messaggi
- [x] piano — [22-ricerca-conversazioni.md](22-ricerca-conversazioni.md)
- [x] fatto — linguetta 🔎 Cerca nel Resume (Claude Code e Codex; opencode e Antigravity solo per titolo)
- [ ] provato

### Esportare una conversazione in Markdown
Dalla card o dal resume: «Esporta in .md» → file con domande, risposte e
tool usati, leggibile e condivisibile. Branch `feat/export-markdown` (piano 23): riusa il suo
`lib/transcripts.js`.

- [x] piano — [23-export-markdown.md](23-export-markdown.md)
- [x] fatto — ⤓ sulla card e «⤓ .md» nel Resume (Claude Code e Codex; domande, risposte e nomi dei tool)
- [ ] provato

### Due sessioni affiancate
Es. agente a sinistra, shell dello stesso progetto a destra. Dubbio aperto: con
la sidebar diventano tre colonne. Possibili risposte: sidebar che si riduce a
icone quando lo split è attivo, oppure split solo orizzontale (shell in basso,
bassa e a scomparsa).

- [ ] studio — decidere il layout prima di tutto
- [ ] piano
- [ ] fatto
- [ ] provato

### Scrollback delle shell dopo un riavvio del Mac
Chiudere e riaprire l'app non perde niente (tmux tiene vive le sessioni). Dopo
un **riavvio della macchina** invece il ripristino (branch 8) ricrea la shell
nella stessa cartella, ma vuota. Come fa VS Code con «History restored»: si
salva il testo del terminale e lo si rimette sopra la shell nuova. Il processo
non torna (un server che girava va rilanciato), torna quello che c'era scritto.
- **salvare**: `tmux -L aisession capture-pane -p -e -S -5000` (ultime 5000
  righe, con i colori), periodico sulle sessioni che hanno scritto e alla
  chiusura dell'app: a uno spegnimento brusco la chiusura non arriva;
- **ripristinare dentro tmux**, non in xterm (tmux ci ridisegnerebbe sopra):
  la sessione nuova stampa il file salvato e una riga `── cronologia
  ripristinata ──`, poi avvia la shell. Così il testo vecchio si scorre con la
  rotella come il resto;
- il file può contenere segreti comparsi a schermo: `0600` + `chmodSync`, e si
  cancella quando la sessione si chiude con la ✕;
- serve alle **shell**: Claude e Codex con `--resume` ricaricano già la
  conversazione da sé;
- Windows (senza tmux): addon `serialize` di xterm, lo stesso di VS Code.

- [x] piano — [26-scrollback-shell.md](26-scrollback-shell.md) (due branch: con tmux e senza)
- [x] fatto con tmux (macOS, Linux) — branch `feat/scrollback-shell`
- [ ] fatto senza tmux (Windows) — branch `feat/scrollback-senza-tmux`
- [ ] provato

---

## Fuori dalla scrivania

### PizzaManager sul telefono
Un'app vera che mostra quello che si vede qui: stesse sessioni, stessi
progetti, stesso terminale dal vivo. Sostituisce la «vista web in sola
lettura»: la pagina web è stata scartata dall'utente il 2026-12-23.

**Cosa c'è dentro**
- schermata principale = la sidebar: progetti, worktree, icone degli agenti,
  contatori «al lavoro» e «da vedere»;
- un tocco apre il terminale della sessione, lo stesso del PC: tmux accetta più
  client sulla stessa sessione, il telefono è uno in più;
- barra di tasti sopra la tastiera: Esc, Tab, frecce, Ctrl-C, Invio;
- più avanti il diff delle modifiche. Fuori: editor, notebook, mappa git.

**Orientamento** (da confermare nello studio)
- Un solo codice con Expo/React Native: Giacomo ha iPhone, Ale Android.
  iPhone via TestFlight (una build scade dopo 90 giorni), Android con un APK.
- Il PC fa da server, spento finché non lo si accende. Abbinamento con QR,
  connessione cifrata, Tailscale per l'uso fuori casa: niente porte aperte.
  Chi può scrivere da lì esegue comandi sul PC: la sicurezza viene prima.
- Notifiche ad app chiusa: su iPhone servono le push di Apple. Le può mandare il
  PC, ma con una chiave privata che non può stare nell'app pubblica: va bene
  per noi due, per tutti servirebbe un piccolo server. Su Android può bastare
  una connessione in background, con notifica fissa. Nel testo mai il
  contenuto della chat.

**Ordine**
0. Prova: una schermata sola col terminale di una sessione di prova, sull'iPhone.
   Claude si legge? La tastiera dà fastidio? Se va male, la conversazione
   si mostra come chat e il terminale diventa la seconda vista.
1. Ponte sul PC: abbinamento, connessione, elenco delle sessioni.
2. App solo da guardare: sidebar e terminale.
3. Scrivere: tastiera, barra dei tasti, risposta ai permessi.
4. Notifiche.
5. Diff.

**Domande aperte**
- Larghezza: una sessione tmux ha una misura sola. Stretta per il telefono, si
  stringe anche sul PC finché il telefono è collegato (`window-size latest`).
- Windows: psmux accetta due client sulla stessa sessione?
- Senza tmux il terminale non ha un secondo client: cosa si mostra?
- Repo: cartella dentro questo o repo a parte?

Da guardare: l'app di [Axiboard](https://github.com/Axiumine/axiboard)
(`companion/`), che fa la stessa cosa con Expo e xterm.js in una WebView. Solo
idee: è GPL-3, noi siamo MIT, il codice non si copia.

- [ ] studio — prova del terminale sull'iPhone
- [ ] piano
- [ ] fatto
- [ ] provato

### Sessioni su una macchina remota
Le sessioni girano in tmux su un'altra macchina via SSH e continuano col Mac
spento. Non serve per forza comprare un server: basta una macchina sempre
accesa (un PC Linux, un Raspberry, una VPS da pochi euro al mese).

- [ ] studio — c'è una macchina adatta?
- [ ] piano
- [ ] fatto
- [ ] provato

---

## Distribuzione

### Installare da sorgente su Windows: `npm run install:win`
Come `install:mac`: costruisce il setup e lo installa in silenzio, rifiuta
se l'app è aperta. Nel piano [24-windows-prova-vera.md](24-windows-prova-vera.md).

- [x] piano
- [ ] fatto (branch `fix/windows`)
- [x] provato su Windows 11

### Provare herdr-core al posto di psmux (Windows)
[herdr-core](https://github.com/herdrdev/herdr-core) (`hc`, Rust, Apache-2.0)
tiene vivi i terminali come tmux, ma è nativo su Windows x64 e si può mettere
nel pacchetto. Potrebbe togliere i difetti di psmux (barra a scatti, ultima
riga vuota, `^B` in PowerShell) e rendere inutile il fork qui sotto.
Da provare **sul fisso Windows**, fuori dall'app, prima di decidere:
- colori, Unicode, mouse e scroll con Claude, Codex e PowerShell;
- chiudere e riaprire il client: la sessione è ancora lì, col testo di prima;
- riavvio del PC (`hc run --keep`, `restore_screen = true`);
- `hc update` con sessioni aperte: restano vive?
- antivirus e SmartScreen sull'eseguibile;
- API: bastano per metadati, scroll e cattura che oggi chiediamo a psmux?

Da tenere a mente: è nato a ottobre 2026, e chi raggiunge il suo socket
controlla tutti i terminali. Se regge sostituisce prima psmux; Mac e Linux
restano su tmux e se ne riparla dopo qualche mese.

- [ ] studio — prova su Windows
- [ ] piano
- [ ] fatto
- [ ] provato

### Fork di psmux: barra di scorrimento fluida su Windows
Piano: [51-fork-psmux.md](51-fork-psmux.md). Con psmux originale (piano 52)
su Windows tutto funziona, ma la barra di scorrimento va a scatti di rotella e
ha una lunghezza stimata. Il fork `JackGrieco/psmux` è già clonato sul fisso
Windows (branch `pizza/base` su v3.3.8, Rust installato): correggere i comandi
di scorrimento da riga di comando, con una PR all'autore per ognuna.

- [x] studio — 2026-10-10, spike psmux
- [x] piano
- [ ] fatto
- [ ] provato

### Aggiornamento automatico
Già pianificato: [18-aggiornamento-automatico.md](18-aggiornamento-automatico.md)
(repo pubblico solo per le release, `electron-updater`, banner «Riavvia»).
Tre branch:

- [x] `chore/release-pubblica` — fatto nel [piano 44](44-release-firmata.md):
      `JackGrieco/PizzaManager-releases`, pubblico, solo Release
- [x] `feat/auto-update` — scarica da sé, banner «Riavvia ora» a pacchetto
      pronto, controllo ogni 4 ore
- [x] `chore/firma-mac` — fatto nel [piano 44](44-release-firmata.md): senza
      firma Squirrel.Mac rifiuta gli aggiornamenti, quindi era un prerequisito
      e non un optional
- [ ] provato su macOS
- [ ] provato su Linux (collega)
