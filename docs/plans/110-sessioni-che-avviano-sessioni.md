# 110 — Un agente apre altre sessioni (`feat/agenti-avviano-sessioni`)

Dipende da: 36 (worktree), 46 (segnale esatto), 6 (tmux). Taglia: grande, tre passi.

## Perché

L'utente lo fa già a mano: apre una seconda scheda, ricopia il compito, aspetta
che finisca, riporta la risposta alla prima. Qui lo fa l'agente, con schede
vere: si vedono in sidebar, ci si può entrare e scrivere.

Idea vista in Axiboard, che la riprende da `crew` (MIT). **Il codice di Axiboard
è GPL-3 e noi siamo MIT: si riprende l'idea, non si copia né si traduce il codice.**

## Cosa vede l'utente

«Fai scrivere i test a un Codex in un worktree, poi fammi il riassunto.»
Compare una scheda nuova, senza rubare il focus, con scritto da chi è nata.
Quando finisce, la prima sessione legge la risposta e va avanti.

## I quattro strumenti (server MCP `pizzamanager`)

| Strumento | Riceve | Restituisce |
|---|---|---|
| `start_session` | `agent` (`claude`\|`codex`), `prompt`, `name?`, `worktree?` (nome del branch) | id, cartella |
| `wait_session` | `id`, `timeout_s?` | `finito`, `chiede`, `al lavoro` (tempo scaduto) o `chiusa` |
| `read_session` | `id`, `last?` | ultimi messaggi, solo testo (`lib/transcripts.js`) |
| `stop_session` | `id` | esito |

Fuori dalla prima versione: messaggi fra sessioni, ruoli e squadre, coda di
merge, OpenCode, Antigravity, Copilot, sessioni SSH/WSL.

## Decisioni

- **Server HTTP nel main, solo su 127.0.0.1**, con controllo di `Host` e
  rifiuto di ogni richiesta con `Origin`. La porta si salva e si riusa: le
  sessioni tmux sopravvivono all'app e tengono l'indirizzo vecchio.
- **Un token per sessione**, passato nell'ambiente (`new-session -e`) e mai
  negli argomenti, che si leggono con `ps`. In tmux resta solo il suo hash
  (`@ais_*`): niente registri paralleli.
- **Iniezione per processo**, come il piano 46: `--mcp-config` per Claude,
  `-c mcp_servers.…` per Codex. Mai nella configurazione dell'utente.
- **La scheda la crea il renderer**, con `createTab`: il main glielo chiede. Serve
  un'opzione per non attivarla e il prompt iniziale fino a `composeCommand`.
- **Prompt iniziale come argomento**, preceduto da `Compito:` così un testo che
  comincia con `-` o `/` non diventa un'opzione o un comando.
- **«Ha finito» si legge, non si cambia.** Si riusano i segnali del piano 46;
  `attention.js` e gli hook non si toccano (sono di Ale). Quello di Codex passa
  da OSC 9 e lo conosce solo il renderer, che lo inoltra al main.
- **Permessi:** l'agente non li sceglie e non può passare opzioni. Stesso agente
  → il comando della sessione madre; agente diverso → il primo comando
  configurato per quel tipo.
- **Ognuno vede solo le sue figlie:** aspetta, legge e ferma soltanto quelle.
- **Strumenti separati dal motore:** la logica chiama avvia/aspetta/leggi/ferma
  su un'interfaccia, senza sapere di tmux. Se un giorno si cambia motore
  (herdr-core, vedi `idee.md`) si riscrive solo lo strato sotto.
- **Limiti:** 4 figlie vive per sessione e un solo livello (una figlia non
  riceve gli strumenti).
- **Interruttore nelle impostazioni, spento finché non lo si accende.**
- **Worktree:** `createWorktree` del piano 36. Parte dall'ultimo commit: le
  modifiche non committate della madre non ci sono, e lo strumento lo dice.
  Unire resta una scelta dell'utente.

## Passi

1. **Spike** (niente UI): un server MCP finto con Claude e Codex veri. Risponde a:
   - il token arriva da una variabile d'ambiente in entrambi?
   - quanto può durare una chiamata prima che la CLI la interrompa? Decide il
     tempo massimo di `wait_session`;
   - `--mcp-config` si somma ai server dell'utente?
   - che succede ad app chiusa e poi riaperta?
2. **Logica in `lib/`**, coi test prima: protocollo, token, limiti, parentela,
   attesa, lettura. Nessun Electron.
3. **Collegamento**: `app/` per il server, `pty.js` per l'iniezione, scheda
   figlia in sidebar, interruttore, smoke con `AISESS_PROFILE`.

## Rischi

- **Quota:** ogni figlia consuma la sua. I limiti fermano le catene, non la spesa.
- **Istruzioni malevole** in un file letto dall'agente possono fargli aprire
  sessioni: per questo permessi non scelti da lui, limiti e interruttore.
- **Stessa cartella:** senza worktree due agenti si pestano i file. La
  descrizione di `start_session` consiglia il worktree a chi deve modificare.
- **Id della conversazione:** `read_session` deve sapere quale file leggere. Per
  Claude si fissa con `--session-id`; per Codex va trovato dopo l'avvio.
- **Windows:** un prompt su più righe attraverso `cmd.exe` è da provare.

## Spike: risultati (2026-12-23, Linux)

Claude Code 2.1.357 e Codex 0.179.0. Script in `110-spike/` (`bash run.sh`, quasi
6 minuti e un po' di quota; scrive `out/`, `work/`, `port` e `server.log` accanto
a sé: non committarli). Le prove interattive e le varianti sono state fatte a
mano, in un tmux di prova (`-L aistest-110`), con lo stesso server finto.

**Token e configurazione**
- **Token da variabile d'ambiente: sì in entrambi.** Claude espande
  `"Authorization": "Bearer ${VAR}"` nel JSON di `--mcp-config`; Codex usa
  `mcp_servers.<nome>.bearer_token_env_var`.
- **Server HTTP con risposte JSON semplici: basta.** Claude chiede prima
  `server/discover` e accetta un risultato vuoto.
- **`--mcp-config` si somma** ai server dell'utente, e due `--mcp-config` sulla
  stessa riga si sommano fra loro: un profilo che ne ha già uno non è un problema.

**Quanto può durare una chiamata**

| CLI | Senza impostazioni | Con impostazioni |
|---|---|---|
| Claude | interrotta a 60 s (`-p` e interattivo) | `"timeout": 600000` nel server: 400 s con `-p`, 330 s in interattivo |
| Codex | 90 s sì, interrotta a 300 s | `tool_timeout_sec=600`: 330 s con `exec` |

- Con Claude, rispondere in SSE supera i 60 s ma si ferma a 300 s: i commenti di
  keep-alive non contano come avanzamento. `timeout` basta e non serve SSE.
- **Claude interattivo dopo 120 s sposta la chiamata in background e chiude il
  turno.** Quando la risposta arriva si risveglia da solo e la usa. Nel frattempo
  si può scrivergli. Chiudendo il turno dovrebbe scattare il suo hook `Stop`, e
  quindi «ha finito» sulla scheda madre: dedotto dagli hook del piano 46, non
  provato nell'app.
- Oltre 400 s non è stato provato niente.

**Permessi**
- In interattivo **entrambi chiedono conferma** a ogni strumento non autorizzato
  (Claude provato in modalità `default`). «Always allow» di Codex va evitato
  nelle prove: è pensato per ricordare la scelta oltre la sessione.
- Si autorizzano per processo: Claude `--allowedTools=mcp__<server>__<strumento>`
  (con `=`: altrimenti prende anche gli argomenti che seguono), Codex
  `default_tools_approval_mode="approve"` sul solo nostro server. In `codex exec`
  senza, la chiamata viene annullata.

**App chiusa e riaperta** (server fermato e riavviato, stessa porta e token)
- Entrambi riprendono a usare gli strumenti senza riavviare la sessione.
- A server spento Claude riceve subito `ECONNREFUSED`. Se il server cade durante
  una chiamata, tutti e due ricevono subito un errore: l'attesa va richiesta.

## Deciso dopo lo spike (dall'utente, 2026-12-23)

- **`wait_session` dura al massimo 10 minuti**, poi risponde `al lavoro` e
  l'agente può richiederla. Il limite della CLI sta sopra (`timeout` per Claude,
  `tool_timeout_sec` per Codex). Si accetta che dopo 2 minuti la scheda madre di
  Claude possa segnalare «ha finito» mentre aspetta: da guardare nello smoke.
- **I quattro strumenti li autorizziamo noi**, per processo e solo sul nostro
  server. Il consenso è l'interruttore nelle impostazioni.
- **Ogni apertura è tracciata** (chiesto dall'utente): un registro su disco dice
  chi ha aperto cosa, quando, con quale compito, dove e con quale esito, compresi
  i rifiuti e le chiusure. La scheda figlia mostra da chi è nata e il compito;
  il registro si legge accanto all'interruttore.
- **Compito al massimo 8000 byte**: tmux rifiuta comandi oltre ~16 KB («command
  too long»). Per testi più lunghi l'agente li scrive in un file e lo indica.
- **Solo con tmux** (o psmux): parentela e hash del token stanno lì.

## Trovato strada facendo

- **`lib/transcripts.js` non leggeva i formati nuovi**, e quindi nemmeno ricerca
  ed export. Codex 0.179 mette i messaggi in `item_completed`; Claude 2.1.357
  scrive righe `api-request-blob` che sembravano messaggi dell'utente.
  Corretto, da committare a parte.
- **La scheda figlia deve conoscere subito la sua conversazione** (`conversationId`):
  senza, il titolo automatico le dava quella della madre, e `read_session`
  leggeva la madre.
- **Codex, la prima volta in un progetto, chiede se fidarsi della cartella** e non
  manda segnali. Dopo 20 secondi senza conversazione lo stato è «chiede». I
  worktree ereditano la fiducia del progetto, in Claude e in Codex.
- Codex può aprirsi sulla domanda «vuoi aggiornare?». Una figlia ferma lì risulta
  «chiede» (dedotto dalla regola dei 20 secondi, non provato). Nello smoke un Invio
  arrivato su quella domanda ha aggiornato Codex da 0.179 a 0.180: le prove fino
  alla figlia «Lento2» sono con 0.179, la madre Codex con 0.180.
- **Interrompere Claude con Esc non fa scattare nessun hook:** l'attesa va avanti
  fino al tempo massimo. Lo stesso per un comando che ha già un suo `--settings`.

## Smoke (2026-12-23, Linux, `AISESS_PROFILE=agenti`)

Con Claude e Codex veri, in un repository di prova:
- madre Claude → figlia Claude nella stessa cartella: aperta, attesa, letta;
- due figlie insieme, Codex e Claude, ciascuna nel suo worktree;
- madre Codex → figlia Claude;
- app chiusa e riaperta: stessa porta, la madre già viva continua a usare gli strumenti;
- attesa di 150 secondi: dopo 2 minuti la madre Claude segnala «ha finito»
  (previsto e accettato), poi si risveglia da sola e legge la risposta;
- figlia uccisa da fuori: «chiusa»; dialogo e registro a posto;
- dopo le correzioni della revisione: ripristino di madre e figlia, compito a
  Codex con gli accenti, token assente dagli argomenti di tutti i processi.

Non provati: Windows, macOS, l'app impacchettata.

## Revisione del ramo (2026-12-23)

Corretti, ciascuno con un test:
- **Il token si leggeva fra i processi.** `new-session -e` lo metteva negli
  argomenti, e il server tmux conserva per sempre quelli del client che l'ha
  fatto nascere. Ora passa dall'ambiente del client con `update-environment`
  (`TOKEN_PRELUDE` in `lib/tmux.js`). Su Windows resta `-e`.
- **Windows, CLI `.cmd`:** il compito arrivava a cmd.exe senza protezione. La
  figlia si rifiuta: con le CLI installate da npm la funzione lì non c'è.
- Il separatore dei metadati in un nome toglieva la parentela, e con lei il
  limite di 4.
- tmux che non risponde non vuol più dire «sessione chiusa».
- Un agente che si presenta prima che il suo hash sia in tmux viene aspettato.
- Codex si trova anche con link simbolici, `CODEX_HOME` e accenti nel compito.
- Claude fermo sulla fiducia nella cartella risulta «chiede»; senza hook lo
  stato si ricava dalla conversazione.
- Una figlia ripristinata dopo un riavvio della macchina resta figlia, senza strumenti.
- Porta occupata: se ne usa un'altra per quella volta e il dialogo lo dice.
- Il registro segna anche le figlie finite da sole; `live-sessions.json` è 0600.

Limiti rimasti:
- La madre ripristinata ha un nome nuovo: non vede le figlie di prima.
- Il permesso chiesto da Codex si dimentica se l'app si riavvia.
- Una figlia finita mentre l'app è chiusa, o dopo un riavvio dell'app, non
  lascia la riga «terminata» nel registro.
- L'attesa oltre 400 secondi (Claude) e 330 (Codex) non è stata provata.

Emerso, non di questo ramo:
- `ANTHROPIC_API_KEY` degli account a chiave API passa ancora da `new-session -e`
  e quindi si legge fra i processi, come succedeva al token.
- `ensureUtf8Locale` su Linux non riconosce le localizzazioni installate:
  `locale -a` scrive `it_IT.utf8`, il codice cerca `it_IT.UTF-8`.

## Quale profilo Claude

Decisione dell'utente (2026-12-23): una scelta unica per tutti i progetti.
- Claude apre Claude: stesso profilo della madre. Se non c'è più, si rifiuta.
- Codex apre Claude: il profilo scelto nel dialogo dell'interruttore. Con più
  profili e nessuna scelta si rifiuta e si dice dove scegliere: il primo della
  lista poteva essere l'account sbagliato. Con un profilo solo, quello.
- Claude apre Codex: il primo profilo Codex della lista.
- Il registro scrive il profilo usato.

Provato nell'app con due profili veri: rifiuto senza scelta, Codex → Lavoro,
Claude Lavoro → Claude Lavoro, con `CLAUDE_CONFIG_DIR` controllato nei processi.

## Stato

Fatto e provato su Linux. Da unire.
