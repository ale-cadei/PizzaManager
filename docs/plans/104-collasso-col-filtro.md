# 104 — Col filtro i gruppi si chiudono (`fix/collasso-col-filtro`)

Col filtro dei contatori acceso (piano 100) i gruppi erano forzati aperti: il
click sulla testata salvava il collasso ma il render lo ignorava, quindi il
gruppo non si chiudeva.

## Decisioni

- Col filtro i collassi stanno in un insieme a parte (`filterCollapsed`),
  solo in memoria: si parte tutti aperti, come prima, e ogni gruppo si può
  chiudere e riaprire.
- I collassi salvati (`aisess.collapsedProjects`) non si toccano col filtro
  acceso; spento il filtro tornano quelli.
- A ogni cambio di filtro (acceso o spento un contatore) i gruppi ripartono
  aperti, come le card che restavano per inerzia (piano 102).

## Test

`tests/sidebar-filtro-contatori.test.js`.

## Stato

Fatto, smoke da fare.
