# 108 — I consumi in un thread (`fix/consumi-in-thread`)

Sintomo: a volte le lettere scritte in un terminale non compaiono subito, poi
arrivano tutte insieme, col PC scarico.

## Causa trovata

Il primo `usage-snapshot` dopo l'avvio legge tutte le conversazioni degli
ultimi 8 giorni nel main process, con chiamate sincrone. Misurato il
2026-12-21: 37 file, 509 MB, main fermo **~1,9 s**. I tasti passano dal main
(`pty-write`), quindi restano in coda. A regime la cache rilegge solo le righe
nuove e il giro costa pochi ms.

Spiega i blocchi all'avvio. Per quelli a metà lavoro non c'è ancora una causa.

## Decisioni

- **Tutto `collectUsage` nel thread** (`lib/usage/usage-worker.js`), non la sola
  lettura: tornano i totali, non migliaia di eventi da copiare ogni 8 secondi.
  Stesso schema di `lib/search-worker.js` (piano 22), senza annullamento: ogni
  richiesta ha la sua risposta.
- **Le cache vivono nel thread** (file letti, opencode, quota): è uno solo e
  dura quanto l'app. Se muore riparte alla richiesta dopo, rileggendo tutto.
- **Il PATH della shell di login viaggia con la richiesta**: la cache di
  `lib/login-path.js` è del main e il thread non la vede. Senza, un opencode
  installato con nvm sparirebbe dalla barra.
- I profili li legge il thread da sé, dalla cartella dati.

## Verifica

- `tests/usage-worker.test.js`, e in `tests/wiring.test.js` il divieto di
  richiamare `lib/usage` dal main.
- Smoke dell'app installata: da fare.
