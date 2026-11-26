# 99 — Contatori al posto del selettore Tipo | Progetto (`feat/sidebar-contatori`)

Il selettore Tipo | Progetto in testa alla sidebar non serviva più: le sessioni
si guardano per progetto. Al suo posto due contatori che dicono a colpo
d'occhio quante sessioni stanno lavorando e quante hanno finito e aspettano di
essere viste.

## Decisioni

- **Sempre per progetto.** `groupSessions` raggruppa solo per `projectRoot`
  (`groupByType` via). `TYPE_ORDER` e `TYPE_LABELS` restano: servono al
  sottotitolo della card e ad altri moduli.
- **Le chiavi vecchie** `aisess.groupMode` e `aisess.collapsedGroups` (collassi
  per tipo) non si leggono più. Restano nel localStorage, innocue.
- **«N al lavoro»** conta le sessioni con `running`; **«N da vedere»** quelle
  con `needsAttention`, di qualunque tipo: anche le richieste di permesso, che
  aspettano l'utente quanto un lavoro finito.
- **Un contatore a zero non si vede**; entrambi a zero, la riga resta vuota.
  Durante la ricerca spariscono come spariva il selettore.
- **Si aggiornano anche in `signal()`**, non solo in `render()`: i segnali
  arrivano senza ridisegnare le card (le animazioni non ripartono), e i
  contatori devono seguirli lo stesso.
- Il contenitore ha `role="status"` e `aria-live="polite"`; il testo va con
  `textContent`.

## Test

`tests/sidebar-contatori.test.js`; i test della modalità per tipo sono stati
tolti o portati sui progetti.

## Stato

Fatto, smoke da fare.
