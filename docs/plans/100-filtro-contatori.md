# 100 — Contatori che filtrano la sidebar (`feat/filtro-contatori`)

I contatori del piano 99 dicevano quante sessioni lavorano e quante aspettano,
ma per trovarle bisognava scorrere tutti i gruppi. Ora un click su «N al
lavoro» o «N da vedere» lascia nella sidebar solo quelle sessioni. L'etichetta
«Sessioni aperte» diventa «Aperte»: più corta, lascia posto ai contatori.

## Decisioni

- **I contatori sono `<button type="button">`** con `aria-pressed` e la classe
  `is-active` sul filtro acceso. Il contenitore resta `role="status"`.
- **Un filtro alla volta.** Un click accende quel filtro (e spegne l'altro), un
  secondo click sullo stesso lo spegne.
- **Stessi criteri dei numeri**: `filterSessions` usa `running` e
  `needsAttention`, come `sessionCounts`, quindi il numero sul bottone è quello
  delle card che restano.
- **I contatori e `(N)` contano sempre tutte** le sessioni aperte, anche con il
  filtro acceso.
- **Col filtro i gruppi si vedono aperti**: un gruppo chiuso nasconderebbe le
  sessioni chieste. I collassi salvati non cambiano e tornano a filtro spento.
- **Il filtro segue i segnali.** Se una sessione filtrata smette di lavorare (o
  viene vista), `signal()` rifà la lista con lo stato nuovo. Se una sessione
  nascosta entra nel filtro, `signal()` risponde `false` (card non disegnata) e
  il renderer rifà la sidebar, come già succedeva.
- **Un filtro che arriva a zero si spegne da solo**: il suo bottone sparisce, e
  senza spegnerlo la lista resterebbe vuota senza un modo per tornare indietro.
- **Non si salva**: riaprendo l'app la sidebar riparte completa.

## Test

`tests/sidebar-filtro-contatori.test.js`.

## Stato

Fatto, smoke da fare.
