# 102 — Contatori su una riga, filtro che non fa sparire le card (`feat/contatori-riga-e-filtro-fermo`)

Ritocco dei piani 100 e 101 su richiesta dell'utente.

## Decisioni

- **Una riga sola.** `.side-section` non va più a capo: «Aperte (N)» a
  sinistra, i contatori a destra che si stringono con «…» (`inline-block`,
  `min-width: 0`, `text-overflow: ellipsis`; il pallino è un `::before`
  inline). Il numero resta sempre leggibile perché viene per primo.
- **In colonna solo se non basta**: container query su `.side-section`
  (`container-type: inline-size`, soglia 219px di contenuto, cioè sidebar sotto
  ~260px). Sopra la soglia ogni contatore ha almeno ~60px («3 AL…»).
  Misurato in Electron: 480/360 interi, 300 «3 AL LA…», 260 al limite, 240 in
  colonna.
- **Il filtro non toglie le card sotto gli occhi.** Una sessione mostrata dal
  filtro resta finché l'utente non cambia filtro (accende o spegne un
  contatore): `kept` tiene gli id mostrati e il render li conserva. Le nuove
  che entrano nel filtro si aggiungono.
- **Un filtro a zero resta acceso** (prima si spegneva da solo) e il bottone
  resta premibile per spegnerlo; spento a zero torna `disabled`.
- **`signal()` aggiorna `lastRender`**: prima un click sui filtri dopo un
  segnale ridisegnava con lo stato vecchio.

## Test

`tests/sidebar-filtro-contatori.test.js`, `tests/sidebar-contatori.test.js`.

## Stato

Fatto, smoke da fare.
