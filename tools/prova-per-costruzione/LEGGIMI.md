# Router offline e prova per costruzione

Il packet [0141](../../docs/tasks/0141-nucleo-router-offline.md) aggiorna il prototipo del 3/11 alla Interface approvata da Giacomo il 4/11/2026. Il nucleo è fuori dall'app: nessuna modifica a `public/`, G2 o prompt. Google e Infomaniak sono identità delle richieste simulate; i loro Adapter reali non sono ancora migrati.

`genera.mjs` ora ammette esclusivamente `--secco`. Senza il flag si ferma prima di leggere casi, credenziali o cassa e senza importare trasporti reali. Le vecchie istruzioni per chiamate pagate non sono più applicabili. Usare una cartella di uscita nuova: casse e report legacy vengono rifiutati esplicitamente, senza conversione, azzeramento o rigenerazione sopra i risultati precedenti.

## Moduli e confini

| Modulo | Responsabilità |
|---|---|
| `strategie-core.mjs` | Richieste isolate, registro versionato, scelta, guardie su ogni invio, esito, traccia e contabilità; nessun I/O. |
| `cassa.mjs` | Ticket di prenotazione, chiusura unica, accantonamenti e persistenza opzionale. |
| `strategie/semplici.mjs` | `diretta@1`, `temperatura-propria@1`; `senza-penalita@1` resta sperimentale. |
| `strategie/costruzione.mjs` | `copia-e-verifica@1`, `completamento@1`, `scelta-per-numero@1`: adattamento meccanico, prompt e parser invariati. Tutte sperimentali. |
| `strategie/registro.mjs` | Registro delle sei implementazioni esatte. |
| `spedisci-finto.mjs` | Trasporto sintetico, copia delle richieste, risposte anche differite; non inventa usage assente. |
| `genera.mjs` | Consumer della stessa Interface con cassa e servizi finti, report e set locali. |
| `prompts.mjs`, `costruzione-core.mjs`, `unita.mjs` | Prompt, valutazione e segmentazione preesistenti: immutati. |
| `spedisci-infomaniak.mjs`, `spedisci-gemini.mjs` | Adapter storici in sola lettura, esclusi dal router. Le regressioni loopback dirette non certificano R06. |

`misura-secca.mjs` e `casi-da-0140.mjs` restano strumenti separati. Questo lavoro non modifica i risultati o il codice congelato dello 0140.

## Interface

```js
const richiesta = nuovaRichiesta({
    provider: 'google', model: 'modello-finto', fase: 'materiali',
    payload: { contents: [{ role: 'user', parts: [{ text: 'Esempio inventato.' }] }],
        generationConfig: { maxOutputTokens: 1000 } },
    opzioniPonte: {}, dati: null
});
const strategia = registroCompleto().trova('diretta', '1');
const esito = await eseguiConStrategia(strategia, richiesta, {
    spedisci: spedisciFinto(rispostaGemini('Risposta inventata.', {
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 }
    })),
    cassa: nuovaCassa({ tetto: 1 }),
    massimoCosto: () => 0, costoRisposta: () => 0,
    listino: { valuta: 'CHF', versione: 'finto-1', data: '2026-11-04', convenzione: 'Simulazione gratuita' },
    validaCompletamento: () => ({ stato: 'non_disponibile', motivo: 'qualita-non-valutata', copertura: null })
}, { maxInvii: 1, maxTentativi: 1, maxOutputTokens: 1000, maxCosto: 0 });
```

Gli import provengono dai moduli elencati sopra. L'esempio simula un invio; `STOP` non certifica il materiale. Il validatore del compito è obbligatorio e può produrre `completo`, `parziale` o `non_disponibile`, con motivo e copertura `{ richiesti, ottenuti }`. Se dichiara completo con 4/6, il core mantiene parziale; il consumer preserva inoltre la quantità richiesta prima dei filtri (2 buchi disponibili su 6 richiesti restano 2/6 e `chiesteNelPrompt` conserva 2); il taglio della risposta finale resta parziale. Non si deduce un taglio dalla somma dei token, né dall'OR dei tagli precedenti.

`servizi` può inoltre contenere `signal` e `valido()`, controllati prima e dopo il trasporto. `validaOpzioni(richiesta)` è obbligatorio quando ci sono opzioni: deve verificarne l'applicabilità a provider e modello. In questo packet attesta solamente il contratto del finto; la prova delle opzioni sul filo appartiene agli Adapter. Funzioni e cassa non vengono consegnate alla strategia.

`massimoCosto(richiestaEffettiva)` deve restituire un massimo finito non negativo. Non sostituire il massimo garantito con una stima della lunghezza del prompt. `costoRisposta(risposta, richiesta)` restituisce costo noto in CHF o `null`; viene consultato solo in presenza di usage valido. Il listino dichiara versione, data e convenzione: non si sommano valute diverse. Il primo packet contabilizza solo CHF, nessuna conversione implicita.

Il trasporto restituisce una risposta nella forma Gemini. Un suo errore verificato prima di spedire può dichiarare `inviata: false`: solo quel rifiuto libera la prenotazione senza contare un consumo. Gli errori dopo la risposta non possono usare quel flag. Un guasto di rete senza prova di mancata spedizione conserva la riserva. Gli errori esterni sono sanitizzati; la traccia non accetta credenziali/header nei payload. I testi della fonte rimangono dati locali: non pubblicare tracce di progetti reali.

## Contratto della strategia e scelta

Ogni strategia è congelata, con `nome`, `versione`, `fornitori`, `fasiAmmesse`, `opzioniAmmesse`, `maxInvii`, `validaDati`, `prepara`, `esegui`. Le liste sono congelate; le versioni sono stringhe numeriche esatte. `validaDati` deve restituire `true` solo per il contratto chiuso. I dati sono JSON stretti: niente cicli, proprietà sconosciute, funzioni o conversioni implicite. Le strategie semplici accettano `null` o `{}`; quelle di costruzione accettano unità e i parametri già prodotti dal consumer.

`prepara` riceve una copia distinta dallo snapshot. Può cambiare solo `generationConfig` e opzioni ammesse; anche una mutazione in-place di altre proprietà è rifiutata. `esegui({ richiesta, spedisci, contesto })` riceve una richiesta congelata e restituisce la risposta proposta. La costruzione del prompt prevista dalla strategia avviene qui; ogni invio ripassa le guardie. Provider, modello, fase e dati originali non cambiano durante l'esecuzione. Le sole sequenze a due invii sono fixture dei test.

Le strategie sono moduli fidati, non codice esterno in una sandbox. Il core non seleziona modelli, non crea approvazioni del docente e non ha un linguaggio generale di ricette.

`scegli({ registro, acceso, richiesta, regole, versioni, avvisa, necessaria })` applica:

1. Spento: `null`, avviso se c'è un marcatore; con `necessaria: true`, errore esplicito.
2. Acceso: `_strategia`, poi regola per fase, poi `diretta@1`.
3. Nomi senza `@versione` richiedono un pin esplicito in `versioni`. Nessuna scelta automatica della versione più recente o ripiego su versioni note.

La fase è `mappa`, `materiali`, `giudice` o `null`, ammessa solo se dichiarata. Il marcatore viene letto prima della pulizia e tolto dalla richiesta al finto; `_respectTemp` rimane il parametro previsto dal ponte. La normalizzazione finale dei veri provider sarà verificata nel packet Adapter.

## Esito, cassa e arresto

L'esito separa `risposta`, `completamento`, `contabilita` e `traccia`. Il core non aggiunge i vecchi `_mappaiChiamate`, `_mappaiChf`, `_mappaiRegistri` né sovrascrive `usageMetadata` con somme. La traccia contiene input, preparazione, limiti, listino e richiesta effettiva di ogni tentativo finto; `usageTotale` è cumulativo nella contabilità. Le tracce deterministiche si possono confrontare offline.

La contabilità distingue `totaleNoto`, `accantonamenti`, `tentativiSenzaUsage` e stato completo/incompleto. `stimaSeparata` è `null`: qui non viene calcolata una stima distinta; un massimo accantonato non è una spesa misurata. Usage assente resta assente. I token della CLI secca sono dichiaratamente sintetici (1 in, 1 out), non una misura del prompt.

La cassa prenota sincronicamente prima di attendere la risposta: due esecuzioni concorrenti devono condividere **la stessa istanza**. Il ticket è opaco, legato alla cassa e chiudibile una sola volta. Il costo noto sostituisce il massimo; costo ignoto conserva il massimo. Se il costo supera il massimo, viene registrato e la cassa si blocca. Una prenotazione aperta recuperata da disco viene accantonata come incerta e blocca altri invii. Nessun lock multiprocesso o riconciliazione automatica è promesso da questa versione.

Una risposta tardiva aggiorna i consumi ma non viene consegnata come nuovo risultato applicabile. Il lavoro precedente rimane in `risposta`, con `completamento.stato = 'annullato'` o `errore`: il consumer deve controllare lo stato prima di applicarlo. Il consumer secco salva set soltanto per `completo` o `parziale`. `traccia.invii` conta gli invii logici prenotati, inclusi quelli poi fermati prima del trasporto; le spedizioni effettive sono i tentativi con `inviata:true`. Il core attende anche i tentativi già avviati prima di chiudere l'esito; dopo la chiusura non accetta altri invii.

## Prove e avvio locale

```bash
node --test tests/strategie-core.test.js tests/strategie-cassa.test.js tests/prova-per-costruzione.test.js
npm test
node tools/prova-per-costruzione/genera.mjs --casi <cartella-casi> --braccio copia-e-verifica --modello finto --secco --giri 1 --out <cartella-nuova>
```

I test usano fixture inventate. Due regressioni storiche degli Adapter aprono un server su `127.0.0.1` con chiavi sintetiche: nessuna API pubblica. Le richieste di costruzione sono confrontate con SHA256 acquisiti prima della migrazione, per due provider e tre strategie, anche attraverso `giro`.

R01–R05, R07–R08 sono verificati entro il confine offline. **R06 completo rimane aperto**: Adapter reali con ogni tentativo sorvegliato, streaming, polyfill, IPC, trasferimento UMD senza duplicazione e integrazione nell'app. Questi test non validano qualità didattica, tempi di revisione del docente o nuovi prompt. Le idee raccolte durante il lavoro restano nel registro separato per la fase successiva.
