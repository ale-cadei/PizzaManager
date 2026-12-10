# 107 — I worktree creati fuori dall'app compaiono subito (`feat/aggiornamento-progetti`)

Dipende da: 36 (sessione in un worktree). Taglia: ~2h.

## Perché

Spesso il worktree lo crea Claude dentro una sessione, non PizzaManager. Nella
sidebar compariva «dopo un po'»: l'elenco si rileggeva solo al ritorno del
focus sulla finestra, quindi mai finché si resta nell'app a guardare l'agente.

## Alternative (scelta dell'utente: la 1)

1. **Osservare `.git/worktrees`.** Ogni worktree ci lascia una voce, chiunque
   lo crei; git si interroga solo quando cambia qualcosa.
2. Rileggere ogni pochi secondi: un processo git per progetto, quasi sempre a
   vuoto, e comunque in ritardo.
3. Rileggere a fine turno di Claude: tardi, e non vede le shell.
4. Pulsante «ricarica»: scartato dall'utente.

## Decisioni

- `lib/worktree-watch.js`: per ogni progetto due `fs.watch` non ricorsivi,
  - `.git`, di cui interessa solo la voce `worktrees`: git crea la cartella col
    primo worktree e la toglie con l'ultimo;
  - `.git/worktrees`, quando c'è: una voce per worktree.
  Commit, stage e `git status` toccano altro e non fanno partire niente.
- Eventi ravvicinati → una rilettura sola (300 ms dopo l'ultimo).
- Il renderer manda l'elenco intero delle radici in sidebar quando cambia
  (`worktree-watch`); il main chiude gli osservatori di quelle sparite e
  risponde con `worktree-changed` e la radice da rileggere.
- Il ritorno in primo piano resta come rete di sicurezza: rilegge tutto, come
  prima, e riarma gli osservatori mancanti (errore, `git init` fatto dopo).
- Un osservatore che fallisce non si riarma da solo: con EMFILE girerebbe a vuoto.
- Nessuna modifica alla UI.

## Emerso strada facendo

Dopo «Unisci» o «Butta» le sessioni da chiudere si cercavano fra i worktree in
cache: se l'osservatore la aggiorna prima della risposta del main, il worktree
non c'è più e le sessioni restano aperte su una cartella sparita.
`sessionsInWorktree` ora guarda solo il percorso (commit `fix:` a parte).

## Limiti noti

- La sessione che ha creato il worktree resta sotto il progetto principale:
  la card segue la cartella di partenza. Il worktree nuovo dice «nessuna
  sessione». Se serve, è un altro piano.
- `.claude/worktrees/` resta nascosto (piano 85).
- Submodule e repository con la directory git altrove (`.git` è un file) non
  si osservano: per loro vale il ritorno in primo piano.
- Cambiare branch dentro un worktree non cambia `.git/worktrees`: l'etichetta
  si aggiorna al ritorno in primo piano, come prima.

## Test

`tests/worktree-watch.test.js` (`fs.watch` finto, e un giro con git vero),
`tests/worktree-cache.test.js`, `tests/git-ipc.test.js`,
`tests/worktrees-page.test.js`.

## Stato

Fatto, test verdi. Smoke ok su macOS (profilo di prova, via CDP): worktree
creati e tolti da fuori compaiono in 0,3–0,5 s senza nessun evento di focus,
anche togliendo l'ultimo, ricreandolo e dopo una ricarica della pagina.
Linux e Windows non provati.
