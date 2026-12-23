# Piani di refactoring

Un file per branch. Ogni piano è **autosufficiente**: una sessione che apre solo
quel file ha tutto il contesto per eseguirlo, senza aver letto gli altri.

## Sequenza

| # | Branch | Dipende da | Taglia | Stato |
|---|--------|-----------|--------|-------|
| 1 | `chore/cleanup` | — | ~1h | ✅ mergiato (PR #1) |
| 2 | [`refactor/extract-modules`](02-extract-modules.md) | 1 | 1 g | ✅ fatto (2ª volta, vedi nota) |
| 3 | [`fix/security`](03-security.md) | 2 | ~1h | ✅ fatto (ridotto, vedi 03) |
| 4 | [`fix/robustness`](04-robustness.md) | 2 | ~4h | ✅ fatto |
| 5 | [`spike/tmux`](05-spike-tmux.md) | — | ~4h | ✅ fatto, [risultati](05-risultati.md) |
| 6 | [`feat/tmux-backend`](06-tmux-backend.md) | 2, 5 | 1 g | ✅ fatto |
| 8 | `feat/restore-after-reboot` | 6 | ½ g | ✅ fatto (vedi sotto) |
| 7 | [`feat/claude-account-login`](07-account-claude-login.md) | — | 1-2 gg | proposto, non pianificato |
| 8 | [`feat/raggruppamento-per-progetto`](08-raggruppamento-sessioni.md) ([task](08-raggruppamento-sessioni-tasks.md)) | 2 | ~½ g | ✅ fatto |
| 9 | [ordinamento manuale](09-ordinamento-manuale.md) — sul branch dell'8 | 8 | ~2h | ✅ fatto |
| 10 | [`feat/pizza-branding`](10-pizza-branding.md) | — | ~1h | ✅ fatto |
| 11 | [`feat/nuova-sessione-nel-progetto`](11-nuova-sessione-nel-progetto.md) | 8 | ~1h | ✅ fatto |
| 12 | [`feat/windows`](12-windows.md) | — | ~1 g | ✅ fatto, provato su Windows (vedi 24) |
| 13 | [`chore/release-build`](13-release-build.md) | 12 | ~2h | ✅ fatto |
| 14 | [`feat/barra-usage`](14-barra-usage.md) | — | ~1 g | ✅ fatto |
| 15 | [`feat/quota-token-5h`](15-quota-token-5h.md) | 14 | ~½ g | ✅ fatto |
| 16 | [`spike/quota-claude`](16-spike-quota-claude.md) | 15 | ~3h | ✅ risposto ([risultati](16-risultati.md)) |
| 17 | [`feat/quota-endpoint-claude`](17-quota-endpoint-claude.md) | 15, 16 | ~2h | ✅ fatto |
| 18 | [aggiornamento automatico](18-aggiornamento-automatico.md) — 3 branch | 13 | ~1 g | ✅ 1 e 2 fatti (44, `feat/auto-update`); firma mac fatta nel 44 |
| 19 | [`feat/sposta-progetti-e-chat-corrente`](19-sposta-progetti-e-chat-corrente.md) | 8, 9, 14 | ~2h | fatto, da provare nell'app |
| 20 | [`feat/onboarding`](20-onboarding.md) | — | ~1 g | fatto, da provare nell'app |
| 21 | [`refactor/split-renderer`](21-split-renderer.md) | — | ~2h | ✅ fatto (PR #30) |
| 22 | [`feat/ricerca-conversazioni`](22-ricerca-conversazioni.md) | 21 | ~1 g | fatto, da provare nell'app |
| 23 | [`feat/export-markdown`](23-export-markdown.md) | 22 | ~½ g | fatto, da provare nell'app |
| 24 | [`fix/windows`](24-windows-prova-vera.md) | 12, 13 | ~½ g | fatto, CI verde (PR #33), da mergiare |
| 25 | [`feat/sessione-git`](25-sessione-git.md) | 21 | ~1 g | fatto, da provare nell'app |
| 26 | [`feat/scrollback-shell`](26-scrollback-shell.md) | 6, 8 | ~½ g | fatto, da provare nell'app |
| 26b | [`feat/scrollback-senza-tmux`](26-scrollback-shell.md) — Windows | 26 | ~1 g | proposto |
| 27 | [`feat/git-cambia-branch`](27-git-cambia-branch.md) | 25 | ~1 g | fatto, da provare nell'app |
| 28 | [`fix/rotella-codex`](28-rotella-codex.md) | 6 | ~1h | fatto, da provare nell'app |
| 29 | [`feat/plugin-skill`](29-plugin-skill.md) | — | ~½ g | fatto, da provare nell'app |
| 30 | [`feat/plugin-skill-progetto`](30-plugin-skill-progetto.md) | 29 | ~½ h | fatto, da provare nell'app |
| 31 | [`feat/git-branch-map-claude`](31-mappa-branch.md) | 25, 27 | ~1 g | fatto, da provare nell'app |
| 32 | [`feat/pannello-modifiche`](32-pannello-modifiche.md) | 25, 27, 31, 36 | ~2 g | fatto, provato nell'app (pannello, ultimo giro); da provare Unisci e contatori dei worktree |
| 33 | [`feat/animaletti`](33-animaletti.md) | — | ~1 g | fatto, da provare nell'app |
| 34 | [`feat/git-main-a-sinistra`](34-git-main-a-sinistra.md) | 25, 27 | ~½ g | fatto, provato nell'app (smoke) |
| 35 | [`feat/quota-per-profilo`](35-quota-per-profilo.md) | 17 | ~½ g | fatto, provato nell'app (smoke) |
| 36 | [`feat/sessione-worktree`](36-sessione-worktree.md) | 8, 25, 27 | ~1½ g | fatto, provato nell'app |
| 37 | [`fix/collassi-al-riavvio`](37-collassi-al-riavvio.md) | 8, 6 | ~1h | fatto, da provare nell'app |
| 38 | [`feat/notifiche-sistema`](38-notifiche-sistema.md) — macOS e Linux | — | ~½ g | fatto, provato nell'app su macOS; da provare su Linux |
| 39 | [`feat/temi-colori`](39-temi-colori.md) — temi pronti nel dialogo Colori | — | ~¼ g | fatto, provato nell'app |
| 40 | [`spike/psmux`](40-windows-sessioni-persistenti.md) → fase 2 — Windows, **più il pacchetto che non si costruisce** | 6, 8, 24, 26 | ~½ g + ~1 g | spike fatto: psmux regge, il mouse si risolve con `mouse on` ([risultati](40-risultati.md)); fase 2: piano 52 con psmux originale; pacchetto ancora da fare |
| 41 | [`fix/temi-personalizzati`](41-temi-personalizzati.md) — i ritocchi restano al loro tema | 39 | ~¼ g | fatto |
| 42 | [`fix/opencode-resume-id`](42-opencode-resume-id.md) — le schede opencode tornano dopo un riavvio | 8 | ~2h | fatto, provato nell'app |
| 43 | [`feat/modifiche-staged`](43-modifiche-staged.md) — «Da committare»: staged e non staged nel pannello | 32 | ~½ g | fatto, provato nell'app (smoke sotto xvfb) |
| 44 | [`chore/release-firmata`](44-release-firmata.md) — 1.1.0 firmata, notarizzata, su repo pubblico | 13 | ~½ g | fatto, da mergiare |
| 44 | [`feat/review-attiva`](44-review-commenti.md) — commenti sul diff, inviati all'agente | 32, 43 | ~1 g | fatto, provato nell'app (smoke sotto xvfb, agente finto) |
| 48 | [`feat/segnalazioni`](48-segnalazioni.md) — bacheca di richieste e problemi nell'app | 18, 44 | ~1 g | ✅ mergiato (PR #51), nella 1.5.0 |
| 46 | [`feat/hooks-esatti`](46-hook-esatti.md) — lavora / ha finito / chiede un permesso, dagli hook di Claude, opencode e Codex | 38 | ~1½ g | fatto, smoke da fare |
| 49 | [`chore/via-personaggi-di-terzi`](49-via-personaggi-di-terzi.md) — tre personaggi non nostri fuori dal catalogo degli animaletti | 33 | ~2h | ✅ mergiato (PR #52), smoke da fare |
| 50 | [`fix/segnalazioni-rifiniture`](50-segnalazioni-rifiniture.md) — titolo cliccabile, tipo visibile, etichette `stato:*`, e il testo che non arrivava su GitHub | 48 | ~1h | ✅ mergiato (PR #53) |
| 51 | [fork di psmux](51-fork-psmux.md) (`JackGrieco/psmux`) — barra di scorrimento fluida, con PR all'autore | 40 | ~1 g | idea, non bloccante ([idee](idee.md)) |
| 52 | [`feat/psmux-backend`](52-psmux-backend.md) — psmux nel pacchetto, sessioni persistenti su Windows | 40, 26 | ~1½ g + ½ g CI | proposto, da fare sul fisso Windows |
| 53 | [`feat/commit-pannello`](53-commit-pannello.md) — stage, unstage e commit dal pannello | 43, 44 | ~1 g | fatto, provato nell'app (smoke sotto xvfb, agente finto) |
| 54 | [`feat/unisci-branch`](54-unisci-branch.md) — unire un branch qualsiasi nel corrente | 27, 36, 53 | ~1 g | fatto, provato nell'app (smoke sotto xvfb: merge, conflitto, cartella sporca) |
| 55 | [`feat/push-branch`](55-push-branch.md) — push di un branch dal selettore (la PR resta a mano o all'agente) | 27, 54 | ~½ g | fatto, provato nell'app (smoke sotto xvfb: pubblica, ⇡2, rifiuto senza force) |
| 56 | [`feat/scarta-file`](56-scarta-file.md) — scartare le modifiche non staged di un file, con Annulla | 43, 53 | ~1 g | fatto, provato nell'app (smoke sotto xvfb: scarta e Annulla, cancella un non tracciato, Annulla rifiutato dopo una riscrittura) |
| 57 | [`feat/commenti-righe`](57-commenti-righe.md) — un commento su un gruppo di righe (Shift+clic) | 44 | ~1 g | fatto, provato nell'app (smoke sotto xvfb: gruppo con Shift+clic, avviso su un altro blocco, ✎ che restringe il gruppo, testo incollato all'agente finto) |
| 58 | [`feat/resume-worktree`](58-resume-worktree.md) — ⟲ sulla riga del worktree, Resume delle sole sue chat | 36, 8 | ~2h | fatto, provato nell'app |
| 59 | [`fix/codex-segnale-ereditato`](59-codex-segnale-ereditato.md) — `AISESS_SIGNAL_FILE` dell'app non passa alle sessioni | 46 | ~1h | fatto |
| 60 | [`feat/sessione-editor`](60-sessione-editor.md) — scheda editor: albero del progetto, Monaco, più file, ripristino | 25 | ~2-3g | ✅ fatto, provato nel `.deb` (smoke sotto xvfb via CDP: evidenziazione, worker TS, Ctrl+F) |
| 61 | [`feat/editor-copia-file`](61-editor-copia-file.md) — copiare file e cartelle dall'esterno nell'albero dell'editor: trascina, «Copia qui file…», incolla | 60 | ~1-2g | ✅ fatto, smoke su GNOME/Wayland (Nautilus: drop, finestra, Ctrl+V) |
| 62 | [`feat/editor-pannello`](62-editor-pannello.md) — albero dell'editor ridimensionabile e nascondibile (bottone, Ctrl+B), ricordato al riavvio | 60, 61 | ~0,5-1g | ✅ fatto, smoke ok (striscia, ☰, Ctrl+B, riavvio) |
| 63 | [`feat/editor-barrette`](63-editor-barrette.md) — barrette nel margine dell'editor per le righe aggiunte, modificate e tolte rispetto a HEAD, dal vivo | 60 | ~1g | ✅ fatto, smoke ok |
| 64 | [`feat/editor-apri-da-modifiche`](64-editor-apri-da-modifiche.md) — bottone nel pannello modifiche che apre il file nell'editor alla prima riga cambiata | 63 | ~0,5-1g | ✅ fatto, smoke ok |
| 65 | [`feat/editor-commenti`](65-editor-commenti.md) — commenti sulle righe dell'editor e prompt da copiare negli appunti | 60 | ~1-2g | ✅ fatto, smoke ok |
| 66 | [`fix/git-worktrees-in-graph`](66-grafo-worktree.md) — worktree nella timeline git: Unisci con `--no-ff` firmato, linea tratteggiata ed etichetta ⌂ | 25, 36 | ~½g | ✅ fatto |
| 67 | [`chore/versionamento-qui`](67-versionamento-qui.md) — release, issue e feed tornano nel repo del codice: via il secondo repo e il suo PAT | 44, 18, 50 | ~½g | ✅ mergiato |
| 68 | [`fix/linguetta-git-in-git-session`](68-linguetta-modifiche-git.md) — linguetta «Modifiche» anche nella scheda git, trascinabile su e giù | 32, 25 | ~½g | ✅ fatto, smoke ok (xvfb + CDP: linguetta nella scheda git, trascinata, clic dopo il rilascio ignorato) |
| 69 | [`feat/conflicts`](69-conflitti.md) — conflitti git dall'app: pannello «Conflitti» per merge/rebase/cherry-pick/revert a metà, blocchi nell'editor, «Unisci» chiede invece di annullare | 53, 54, 36, 64 | ~3-4g | ✅ fatto, smoke ok (xvfb + CDP: merge dalla scheda git, binari, blocchi nell'editor con Ctrl+Z, rebase da terminale, «Annulla merge» di un worktree) |
| 70 | [`feat/icone-in-filemanager`](70-icone-albero-editor.md) — icone nell'albero della scheda editor: cartella aperta/chiusa, file per nome noto o estensione (Material Icon Theme, MIT) | 60 | ~0,5g | ✅ fatto, smoke ok (xvfb + CDP: 134 righe, 134 icone caricate, console pulita) |
| 73 | [`feat/row-last-modify`](73-autore-riga.md) — chi ha toccato la riga del cursore, e quando: testo grigio in fondo alla riga, fumetto con hash, mail e data | 60, 63 | ~0,5g | ✅ fatto, smoke ok (xvfb + CDP: testo a fine riga, fumetto al passaggio, «Modifica non committata» su riga nuova non salvata) |
| 74 | [`feat/evidezia-sintassi`](74-evidenzia-sintassi.md) — evidenziazione anche per i file di config: `.env`, `.gitignore`, `Makefile`, `.toml`, rc di shell, `Dockerfile.*`… (nome del file → linguaggio, grammatiche Monarch per quelli che Monaco non ha) | 60 | ~0,5g | ✅ fatto, smoke ok (xvfb + CDP: `.env`, `.gitignore`, `Makefile`, `.toml`, `.bashrc`, `Dockerfile.dev` col loro linguaggio e più colori, `.txt` resta testo) |
| 75 | [`feat/redesign-file-editor`](75-editor-1c.md) — scheda editor ridisegnata («1c»): «Aperti» al posto delle sotto-schede, icone, barra di stato, conflitto flottante, Ctrl+P, filtro | 60-65, 69, 70-74 | ~3-4g | ✅ fatto, smoke ok su macOS (istanza di prova); da provare su Windows e Linux |
| 76 | [`feat/multi-window`](76-schermo-diviso.md) — due sessioni a schermo diviso: card trascinata su un bordo dell'area, linea trascinabile (20–80%, doppio click 50/50), ⇄ scambia e ✕ toglie all'hover, si ricompone al riavvio | — | ~1g | ✅ fatto, smoke ok (xvfb + CDP: affiancate e impilate, scambio, ridimensiono con refit, click sull'altra metà, terza scheda, chiusura di una metà, divisione ritrovata dopo riavvio con sessioni tmux) |
| 77 | [`feat/jupyter-notebooks`](77-notebook-jupyter.md) — i `.ipynb` si aprono come notebook in sola lettura (markdown, codice colorato, output testo/immagini/tabelle HTML isolate), con un bottone per passare al JSON e modificarlo | 60 | ~1g | ✅ fatto, smoke ok (xvfb + CDP: celle e output, iframe senza script, toggle col JSON e ridisegno dopo modifica, JSON rotto → messaggio) |
| 78 | [`feat/notebook-completo`](78-notebook-modifica.md) — notebook modificabile dalla vista: selezione, tasti di Jupyter in modo comando (A/B, D D, M/Y/R, Z, Shift+Invio), Monaco dentro la cella, barra della cella (sposta, tipo, cancella output, elimina) e del notebook; il JSON resta il file, undo compreso | 77 | ~1g | ✅ fatto, smoke ok (xvfb + CDP: frecce, B, M, Invio → Monaco nella cella, Esc scrive il testo, Z annulla, D D, Shift+Invio, Ctrl+S dalla cella su disco col formato di Jupyter, console pulita) |
| 79 | [`feat/notebook-esecuzione`](79-notebook-esecuzione.md) — le celle si eseguono: ponte Python con jupyter_client, Ctrl/Shift+Invio, ▶ della cella, «Esegui tutto», interrompi/riavvia, output in streaming nel JSON; senza Python o ipykernel la barra lo dice | 78 | ~1–2g | ✅ fatto, smoke ok (xvfb + CDP: Ctrl+Invio avvia il kernel e scrive `[1]` e lo stdout, Shift+Invio esegue e passa oltre, «Esegui tutto» si ferma al ZeroDivisionError, ■ interrompe un `sleep` con KeyboardInterrupt, ↻ riavvia, traceback colorati, JSON col formato di Jupyter, chiudere il file spegne il ponte, console pulita) |
| 80 | [`feature/improvements-groups`](80-gruppo-in-cima.md) — tasto ⤒ sulla testata di ogni gruppo: la lista scorre finché il gruppo comincia subito sotto «SESSIONI APERTE», anche per gli ultimi (spazio in fondo aggiunto e tolto risalendo); gruppi, sidebar, albero dell'editor e pannello modifiche che si aprono e chiudono animati | — | ~2h | ✅ fatto, smoke ok (xvfb + CDP: gruppo 330↔0px in ~180ms, ⤒ porta l'ultimo gruppo a 0px dalla cima; sidebar 300↔72px, albero editor 256↔0px, pannello modifiche translateX 448↔0px) |
| 81 | [`feat/release-system`](81-windows-non-blocca.md) — Windows nella release solo coi suoi test verdi sul commit del tag: CI Windows che non fa rosso `main`, test Windows in `release.yml` (rossi → avviso, niente build, job verde), app Windows che legge «manca `latest.yml`» come nessun aggiornamento, README e guida ai rilasci | 52, 67 | ~2h | fatto, da verificare al primo push e al primo tag |
| 82 | [`feature/anteprima-codice-e-modifiche`](82-anteprima-codice-e-modifiche.md) — righe cambiate segnate nella barra di scorrimento dell'editor (e nella minimappa); bottone in testata che accende e spegne l'anteprima del codice per tutte le schede, ricordato al riavvio | 63 | ~2h | ✅ fatto, smoke ok (xvfb + CDP: Monaco vero, file di 800 righe, segni verde/blu/rosso nella barra di scorrimento e nel bordo della minimappa, minimappa accesa/spenta e ricordata in localStorage) |
| 83 | [`feature/visualizzatore-md`](83-visualizzatore-md.md) — un `.md` nell'editor si vede reso in sola lettura col bottone «▤ Anteprima» / «{ } Sorgente» in testata (parser e disegno dei notebook); più il cap di memoria ai test dopo un test che finiva la RAM | 60, 77 | ~2h | fatto, test verdi; smoke da fare |
| 84 | [`feat/release-windows-build`](84-windows-build-non-blocca.md) — anche un guasto del build Windows (`npm ci`, `fetch:psmux`, `electron-builder`) esclude Windows dalla release con un avviso, togliendo dalla bozza i file Windows caricati a metà, invece di fare rosso il job | 81 | ~1h | scartato per ora: procedura a mano in `docs/rilasci/README.md` §3 |
| 85 | [`fix/worktree-agenti-nascosti`](85-worktree-agenti-nascosti.md) — i worktree dei sub-agenti di Claude Code (`.claude/worktrees/`) non compaiono fra i worktree del progetto | 36 | ~30min | fatto, test verdi; smoke da fare |
| 86 | [`feat/rename-sessioni`](86-nome-sessione-alla-cli.md) — il nome dato a una sessione nel dialog «Nuova sessione» arriva alla CLI: Claude con `--name`, opencode dal plugin del piano 46 (`client.session.update`); una rinomina successiva arriva al prossimo resume; codex e agy fuori | 46 | ~3h | ✅ fatto, smoke ok (CDP, profilo di prova: Claude e opencode 1.19.5, nome dal dialog e rinomina → resume) |
| 87 | [`docs/readme-licenza-mit`](87-readme-licenza-mit.md) — licenza MIT al posto di quella proprietaria; README italiano e inglese con la stessa struttura e le funzioni della 2.0.0, la rete descritta per intero, psmux e gli altri ringraziati; due componenti mancanti negli avvisi di terze parti | — | ~2h | fatto |
| 88 | [`feat/switch-split`](88-cambia-orientamento-split.md) — terzo pulsante ↻ sulla linea dello schermo diviso: da affiancate a impilate e viceversa, stesse sessioni e proporzione | 76 | ~1h | ✅ fatto (test unitari; smoke nell'app non fatto) |
| 89 | [`feature/side-git-improvements`](89-branch-e-push-nel-pannello.md) — il pannello delle modifiche dice branch e worktree della scheda, la distanza dall'upstream, e ha il pulsante Push / Pubblica (mai forzato) | 55 | ~2h | ✅ fatto, test verdi, smoke ok (profilo di prova; push vero non provato dall'app) |
| 91 | [`feat/pizzamanagericoninnotifications`](91-icona-pizza-nelle-notifiche.md) — le notifiche hanno l'icona della pizza con Peppo; via gli hook di notifica esterni di Claude e opencode | 38 | ~30 min | ✅ fatto, test verdi, smoke notifica ok |
| 92 | [`feat/fenicottero`](92-fenicottero.md) — fenicottero ed elicottero fra gli animaletti, dal pacchetto Pixel Reef | 33 | ~1h | fatto, da provare nell'app |
| 93 | [`feat/sessioni-ssh`, `feat/sessioni-wsl`](93-sessioni-remote.md) — nel modal «Nuova sessione» si sceglie dove: questo computer, un host di `~/.ssh/config` o una distro WSL | 06, 12 | ~1,5 g | `feat/sessioni-ssh` fatto, test verdi; smoke con un host da fare. WSL da fare |
| 94 | [`feat/editor-remoto`](94-editor-remoto.md) — l'editor apre una cartella su un server SSH: un helper Python lanciato via ssh fa file e git lì | 60, 93 | ~2 g | fatto, test verdi; smoke con un host da fare |
| 95 | [`feat/editor-copia-taglia`](95-editor-copia-taglia.md) — Ctrl+C / Ctrl+X sulle voci dell'albero dell'editor e Ctrl+V in un'altra cartella: copia o sposta, appunti del sistema, i file aperti seguono | 61 | ~3h | fatto, test verdi; smoke nell'app da fare |
| 96 | [`feat/ssh-diretto`](96-ssh-diretto.md) — nel «Dove» della nuova sessione «Altro server…»: `utente@host:porta` scritto a mano, poi fra i recenti | 93 | ~3h | fatto, smoke da fare |
| 97 | [`feat/copilot-support`](97-copilot.md) — sessione GitHub Copilot CLI: nuova sessione, Resume, profili, colore | — | ~½ g | fatto, da mergiare |
| 98 | [`feat/editor-selezione-multipla`](98-editor-selezione-multipla.md) — albero dell'editor: Ctrl+click e Shift+click per scegliere più righe, copia/taglia/incolla di tutte, anche fra editor diversi | 95 | ~½ g | fatto, smoke da fare |
| 99 | [`feat/sidebar-contatori`](99-sidebar-contatori.md) — via il selettore Tipo \| Progetto: gruppi sempre per progetto, al suo posto i contatori «al lavoro» e «da vedere» | — | ~½ g | fatto, smoke da fare |
| 100 | [`feat/filtro-contatori`](100-filtro-contatori.md) — «Sessioni aperte» diventa «Aperte»; i contatori «al lavoro» e «da vedere» si cliccano e filtrano la sidebar | 99 | ~2h | fatto, smoke da fare |
| 101 | [`feat/contatori-sempre-visibili`](101-contatori-sempre-visibili.md) — contatori in vista anche a zero, bordo acceso solo su quello premuto, i due filtri si sommano | 100 | ~1h | fatto, smoke da fare |
| 102 | [`feat/contatori-riga-e-filtro-fermo`](102-contatori-riga-e-filtro-fermo.md) — contatori su una riga con «…» (in colonna solo se stretta); col filtro acceso le card non spariscono finché non lo cambi | 101 | ~1h | fatto, smoke da fare |
| 103 | [`feat/contatori-sidebar-chiusa`](103-contatori-sidebar-chiusa.md) — a sidebar collassata i contatori restano: in colonna, pallino e numero | 102 | ~½h | fatto, smoke da fare |
| 104 | [`fix/collasso-col-filtro`](104-collasso-col-filtro.md) — col filtro dei contatori i gruppi si chiudono e riaprono, senza toccare i collassi salvati | 103 | ~½h | fatto, smoke da fare |
| 105 | [`feat/install-linux`](105-install-linux.md) — `npm run install:linux`: come `install:mac` e `install:win`, costruisce il `.deb` da sorgente e lo installa con apt | — | ~1h | fatto, test verdi; prima installazione vera da fare |
| 106 | [`feat/filtro-per-progetto`](106-filtro-per-progetto.md) — i filtri «al lavoro» e «da vedere» tengono i progetti con quelle sessioni, con tutte le loro sessioni | 104 | ~½h | fatto, smoke da fare |
| 107 | [`feat/aggiornamento-progetti`](107-worktree-subito.md) — i worktree creati o tolti fuori dall'app (da Claude, da un terminale) compaiono subito: si osserva `.git/worktrees` | 36 | ~2h | fatto, smoke ok su macOS |
| 108 | [`fix/consumi-in-thread`](108-consumi-in-thread.md) — la barra dei consumi legge le conversazioni in un thread: all'avvio i terminali non si fermano più | 14, 22 | ~1h | fatto, smoke da fare |
| 109 | [`fix/ritorno-in-primo-piano`](109-ritorno-in-primo-piano.md) — tornando sulla finestra le lettere non arrivano più in ritardo: ogni worktree si legge una volta sola, pochi alla volta | 36, 107, 108 | ~1h | fatto, smoke da fare |
| 110 | [`feat/agenti-avviano-sessioni`](110-sessioni-che-avviano-sessioni.md) — un agente apre altre schede, aspetta che finiscano e ne legge la risposta: quattro strumenti MCP (avvia, aspetta, leggi, ferma) per Claude e Codex | 6, 36, 46 | grande, 3 passi | fatto, da unire |

**3 e 4 sono paralleli** fra loro (toccano parti diverse), ma entrambi dopo il 2.
**7 non è in coda**: è una proposta di ergonomia, il suo caso d'uso è già
risolto a mano dalla configurazione comandi. Si fa se e quando si decide.
**5 non dipende da niente**: si può fare in qualsiasi momento, anche subito.
**6 non si pianifica prima che il 5 abbia risposto** — vedi il file.

## Perché il 2 viene prima di tutto

`main.js` fa `require('electron')` alla riga 1, quindi niente di quello che
contiene è importabile fuori da Electron. Conseguenza concreta:
`tests/run-tests.js` **ricopia** `buildCommand` invece di importarla, e 9 test
su 13 sono `grep` sul testo dei sorgenti. Se domani qualcuno rompe la vera
`buildCommand`, i test restano verdi.

Finché non è risolto, ogni altra modifica si fa senza rete.

## Nota sul branch 2: fatto due volte

La prima esecuzione (PR #5) è rimasta aperta una settimana; nel frattempo
`main` ha ricevuto i profili di comando (+200 righe in `main.js`, +434 in un
file test qui rinominato) e la PR non era più mergiabile. Ricomporla costava
quanto rifarla: è stata chiusa e l'estrazione rifatta sulla base nuova — più
corta, perché `command-profiles`, `recent-dirs` e `codex-sessions` erano già
moduli separati. **Un branch di refactor si merge il giorno stesso.**

Le convenzioni che ne derivano stanno in [`CLAUDE.md`](../../CLAUDE.md).

## Regola comune a tutti i branch

Un branch fa **solo** quello che dice il suo piano. Se durante il lavoro salta
fuori qualcosa che appartiene a un altro branch, si annota e si lascia lì:
mescolare rovina il confronto "stesso comportamento prima e dopo", che è
l'unica garanzia che un refactor non abbia rotto niente.

I numeri di riga citati nei piani si riferiscono a `main` al 2026-09-09
(commit `e6c551a`) e vanno presi come indicazione: cercare per nome di funzione.

## Branch 8 — ripristino dopo un riavvio della macchina ✅ fatto (2026-09-16)

tmux protegge dalla chiusura dell'app, non dal riavvio del computer. Ora:

- **Registro** `live-sessions.json` in userData: specchio di tmux, riscritto a
  ogni spawn / stacco / termina / cambio titolo o id (`lib/live-sessions.js`).
  Non è la cronologia: è l'insieme delle sessioni aperte adesso.
- **L'id della conversazione arriva appena noto**: subito se la sessione nasce
  da un Resume; altrimenti quando il titolo automatico (`session-titles.js`)
  trova il `.jsonl` — quel punto scriveva già l'id nella scheda, ora lo spedisce
  anche a tmux (`@ais_resume_id`) e quindi al registro. È il pezzo che rende
  ripristinabili le sessioni nate "nuove", cioè quasi tutte.
- **All'avvio**: se tmux è vuoto e il registro no → modal «Ripristinare le
  sessioni di prima?» con spunte. Con id → `--resume` nella stessa directory,
  stesso profilo e account; senza → sessione pulita dello stesso tipo nella
  stessa directory; shell → shell nella stessa directory. «Non ora» svuota il
  registro. Se tmux ha ancora *qualche* sessione, quelle mancanti sono state
  uccise di proposito: niente da proporre, registro riallineato.

Verificato sull'app: Claude nata nuova → id scoperto dal titolo → ⌘Q →
`kill-server` (= riavvio) → riapertura → modal → Ripristina →
`claude --resume <quell'id>`. Coperto dal test d'integrazione su tmux reale.

Fuori, volutamente: lo scrollback (si potrebbe salvare con `capture-pane` e
ricopiarlo grigio al ripristino; è un trucco visivo, il processo è nuovo).

## Idee per feature nuove

Brainstorming con checklist di avanzamento: [idee.md](idee.md).

## Backlog — rilevato ma non assegnato a un branch

Cose emerse durante l'analisi che non appartengono a nessuno dei sei branch.
Non sono urgenti; stanno qui per non essere dimenticate.

- **`aisessionmanager-tokens.css` e `renderer/tokens.css` sono identici**, copia
  letterale byte per byte. Due file da tenere allineati a mano: prima o poi
  divergeranno. Serve una sola fonte di verità.
- **La palette del terminale è duplicata in due linguaggi**: esadecimali
  hardcoded nel tema di xterm (`TERM_THEME` in `renderer/app-state.js`)
  e variabili in `tokens.css`. Stesso problema, stessa soluzione.
- **Scorciatoie da tastiera per le schede** (⌘T / ⌘W) e `Esc` per chiudere i
  modali. ⌘N per la nuova sessione esiste già dal commit `e6c551a`.
- **Icona `.icns` per macOS**: `assets/icon.png` è a risoluzione singola.
- **`npm run dist` punta a Linux anche su Mac**; `dist:mac` esiste ma non è il
  default.
- **`safeStorage` per le API key** (era nel branch 3, differito). Su macOS lega
  l'accesso alla firma dell'app: un'app in sviluppo non è firmata e ogni rebuild
  può perdere l'accesso alla chiave, facendo sparire gli account. Il file su
  disco diventa opaco. Per un programma non ancora distribuito è più fastidio che
  protezione: torna in gioco quando si firma l'app per distribuirla.
- **Google Fonts caricati da rete** (`renderer/index.html`): IBM Plex Mono e
  Inter arrivano da fonts.googleapis.com. Offline si ricade sul fallback locale,
  ma è una dipendenza di rete in un'app desktop; valutare di includerli.
- **La suite di test assume Unix** (bit di esecuzione, path POSIX nei test di
  `binaries` e `claude-sessions`): su un runner Windows fallisce, per questo
  `release.yml` non la esegue. Farla girare anche lì vorrebbe dire iniettare
  `platform: 'linux'` nei test che oggi usano il default.
- ~~La CI su `windows-2022` è rossa dal 2026-09-28~~: corretta in
  `fix/ci-windows` (PR #55). Erano 31 test che presumevano Unix, più un difetto
  vero (la cartella del worktree restava su Windows). In locale su Windows è
  tutto verde.
- **GitHub Actions è fermo (2026-10-10).** I job Windows appesi 6 ore hanno
  finito i minuti dell'account `ale-cadei`, e i job non partono più. Decisione
  dell'utente: **test e build si fanno in locale** finché il repo non diventa
  pubblico (si decide nella settimana del 2026-10-12). Mac e Windows sono
  dell'utente, Linux è del collega. Prima di un merge: `npm run test:unit`
  verde sulle macchine che la modifica tocca. `ci.yml` ha ora un limite di 20
  minuti, perché un blocco non bruci di nuovo i minuti.
- **`npm audit`**: 15 vulnerabilità, tutte in `electron-builder` /
  `electron-rebuild`, quindi devDependencies che non finiscono nel bundle. Da
  sistemare prima di distribuire l'app.
