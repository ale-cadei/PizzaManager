# 101 — Contatori sempre in vista, filtri che si sommano (`feat/contatori-sempre-visibili`)

Ritocco del piano 100 su richiesta dell'utente.

## Decisioni

- **Sempre visibili**, anche a zero («0 al lavoro», «0 da vedere»). A zero il
  bottone è `disabled` e sbiadito: filtrerebbe una lista vuota, e un filtro che
  va a zero si spegne già da solo.
- **Bordo colorato solo sul contatore premuto** (`.is-active`). Prima «da
  vedere» aveva sempre il bordo tinto di accento.
- **I due filtri si sommano**: lo stato è una lista di chiavi (`filters`), non
  più una sola. Premuti entrambi restano le sessioni al lavoro *o* da vedere;
  un secondo click spegne solo quello. `filterSessions(sessions, filters)`
  prende un array (unione). Un filtro che va a zero si spegne, l'altro resta.

## Test

`tests/sidebar-contatori.test.js`, `tests/sidebar-filtro-contatori.test.js`.

## Stato

Fatto, smoke da fare.
