# 109 — Lettere in ritardo al ritorno sulla finestra (`fix/ritorno-in-primo-piano`)

Sintomo: si torna su PizzaManager, si scrive, e le lettere compaiono dopo
secondi, tutte insieme. Il PC è scarico. Non c'entra il blocco del piano 108,
che è solo all'avvio.

## Causa

Al `focus` della finestra si rileggono i numeri di tutti i worktree noti. Con
una trentina di worktree veri l'elenco ne conteneva **324**:

- una scheda nasce con `projectRoot` uguale alla sua cartella, finché il main
  non risponde con la radice vera (`tabs.js`);
- `worktree-cache.js` chiedeva l'elenco anche per quelle radici provvisorie e
  non le dimenticava più. Per git ogni worktree elenca tutti gli altri: venti
  schede in worktree dello stesso progetto, venti copie dell'elenco.

Partivano **1681 processi git** in pochi secondi. Lanciarne uno (`spawn`) ferma
il main per ~4 ms, e il main è quello che inoltra i tasti ai terminali.

## Decisioni

- `worktree-cache.js`: `sync` dimentica le radici che non sono più in sidebar.
  Il contatore delle richieste è unico, così una radice dimenticata e tornata
  non accetta la risposta di prima.
- `changes-cache.js`: ogni percorso si legge una volta sola, due letture alla
  volta (`READ_LIMIT`). Due ritorni di fila non raddoppiano la coda.

## Verifica

Istanza di prova (piano 108) con 22 schede nelle cartelle vere, `focus`
simulato, un tasto ogni ~60 ms (2026-12-21):

| | prima | dopo |
|---|---|---|
| worktree in elenco | 324 | 26 |
| processi git | 1681 | 180 |
| eco più lenta | 2737 ms | 47 ms |

- `tests/worktree-cache.test.js`, `tests/changes-cache.test.js`.
- Smoke dell'app installata: da fare.
