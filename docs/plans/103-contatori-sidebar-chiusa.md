# 103 — Contatori anche a sidebar collassata (`feat/contatori-sidebar-chiusa`)

Da collassata (piano 72) la testata spariva, e con lei i contatori. Ora
restano.

## Decisioni

- **La testata resta**, «APERTE (N)» no: in 72px non ci sta. La parola è
  testo nudo nel markup, quindi si spegne con `font-size: 0` sulla sezione
  (niente modifica all'HTML); `#count` si nasconde.
- **Contatori in colonna**, a tutta larghezza, solo pallino e numero. Il
  numero visibile viene da `data-count` (scritto da `sidebar.js` insieme al
  testo) via `::after`; il testo intero «3 al lavoro» resta nel bottone per
  tooltip e screen reader.
- Stesso comportamento da aperta: click = filtro, combinabili, bordo acceso
  solo se premuti, a zero sbiaditi.
- Misurato in Electron a 72px: due pillole 48×27 una sotto l'altra, pallino e
  numero centrati.

## Test

`tests/sidebar-contatori.test.js`.

## Stato

Fatto, smoke da fare.
