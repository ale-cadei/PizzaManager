# 106 — Il filtro dei contatori sceglie i progetti (`feat/filtro-per-progetto`)

Col filtro «al lavoro» o «da vedere» (piani 100–104) restavano solo le card
che lo passavano: il gruppo di un progetto si svuotava delle altre sessioni e
non si vedeva più il contesto. Ora il filtro tiene i **progetti** che hanno
almeno una sessione al lavoro (o da vedere), con tutte le loro sessioni.

## Decisioni

- `filterProjects(sessions, filters, keyOf)` in `renderer/sidebar.js`: le
  sessioni che passano il filtro (`filterSessions`, invariato) scelgono le
  chiavi di progetto (`Groups.projectKeyOf`, la stessa dei gruppi), poi
  restano tutte le sessioni di quei progetti. I due filtri si sommano ancora.
- L'inerzia del piano 102 vale per progetto: un progetto mostrato resta
  finché l'utente non cambia filtro, anche se smette di lavorare. Un progetto
  nascosto che si mette al lavoro compare al render successivo (`signal()`
  risponde `false`, come prima).
- I contatori contano sempre le sessioni, non i progetti.

## Test

`tests/sidebar-filtro-contatori.test.js` (le sessioni della fixture stanno
ognuna nel suo progetto, così i test precedenti valgono invariati).

## Stato

Fatto, smoke da fare.
