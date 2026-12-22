# Adapter offline dello 0142

Il percorso collega Google HTTP completo e Infomaniak SSE al core 0141, con `diretta@1` e un solo tentativo.
Trasporto, validatore Google e servizi di simulazione sono obbligatori. Non ci sono endpoint, chiavi,
letture dell'ambiente, chiamate di rete o trasporti reali predefiniti. Gli Adapter non attivano l'app o la CLI.

## Interface

`eseguiOffline(input)`, da `collegamento-offline.mjs`, riceve:

- `acceso`: booleano esplicito. Se falso restituisce `stato: 'spento'`, senza Adapter o ripieghi.
- `richiesta`: i sei campi del core: provider, model, fase, payload, opzioniPonte, dati.
- `identita`: provider, model e fase congelati, uguali alla richiesta.
- `trasporto`: funzione fidata iniettata; riceve la richiesta nativa congelata e `{signal}`.
- `simulazione`: `confermata: true`, cassa, massimoCosto, costoRisposta, listino e maxCosto.
  Il listino deve avere valuta CHF, versione, data e convenzione che inizi con `SIMULAZIONE:`.
  Nessun prezzo è implicito. La cassa può essere condivisa da più esecuzioni.
- Infomaniak: `contesto` del contratto e, facoltativamente, `profilo`. Google: `validaContenuto` del compito.
- Facoltativi: `signal`, `valido()`, `timer` con imposta/annulla. Lo stesso segnale esterno è legato a core e Adapter;
  il trasporto riceve un segnale derivato, annullato anche al timeout locale.

L'output contiene esitoRouter originale, archivio immutabile dei tentativi, provenienza, cassaSimulata
ed esplicita validazioneApplicabile. Quest'ultima resta null per giro annullato/scaduto o risposta non valida.
Un archivio con contenuto leggibile non autorizza l'applicazione. Il numero tentativo è locale all'istanza
ed è associabile al tentativo del core; ogni esecuzione crea un Adapter privato.
Le copie identiche passano il controllo di integrità richiesto dal core: non si tratta di un'autenticazione crittografica.

## Trasporti e limiti

Google: `creaAdapterGoogle({modello, fase, trasporto, validaContenuto, signal?, timer?})`.
Il trasporto riceve `{model, body}`: model identifica il modello, body è il corpo nativo generateContent.
Restituisce `{status, body}`, con body stringa o Uint8Array già completo; può fornire `chiudi()` per la pulizia,
anche dopo un timeout. Nessuno streaming Google. Attesa massima locale 180 s, raw e richiesta entro 1 MiB.
Il raw conserva i byte; oltre il limite resta un prefisso dichiarato. Il JSON non viene riparato.
Una sola candidata testuale, STOP e metadati ammessi permettono il controllo del contenuto: STOP non misura la copertura.
Le parti thought rimangono nella risposta originale e non confluiscono nel testo finale.
Il validatore del compito riceve `(testoFinale, rispostaOriginaleCongelata)` e restituisce stato, motivo, copertura
nel formato del core. È codice fidato, sincrono. Non usa o estende il contratto svizzero.

Infomaniak: `creaAdapterInfomaniakStream({contesto, trasporto, profilo?, signal?, timer?})`.
Il trasporto riceve il corpo nativo OpenAI-compatible e restituisce `{status, body: AsyncIterable<Uint8Array>}`.
Richiesta JSON Schema strict, stream true, include_usage true, n 1, reasoning_effort none.
I checkpoint ammessi sono esattamente Gemma 4 31B, Mistral Small 4 119B e Qwen 3.5 397B elencati nel contratto.
Gemma resta sul provider Infomaniak. Sono ammessi solo testo e fase giudice.
Limiti recuperati: 4 MiB, 100000 chunk, 10000 eventi; 180 s per apertura/primo dato, 90 s fra dati.
I byte e i confini dei chunk sono copiati prima del riuso dei buffer. DONE e EOF fisico sono distinti.
Un return() non cooperativo non blocca la conclusione locale.

Entrambi espongono spedisci, validaCompletamento e archivio. Non fanno ritenti, anche con 429/500.
Una guardia prima del trasporto produce zero invii; un errore dentro il trasporto conta come invio incerto,
anche se l'errore pretende inviata false. La traccia del core distingue prenotazione e invio effettivo.
Le funzioni iniettate sono fidate: questo modulo non è una sandbox per eseguire trasporti arbitrari.

## Contenuto, metadati, consumo

Il contratto giudice-json@1 e lo schema restano invariati. Il validatore giudice-json-contenuto@2 distingue
schema, vincoli locali e copertura; la qualità didattica rimane non-verificata.
Il profilo rigoroso refusal-null-osservato@1 è predefinito. Il profilo
infomaniak-sse-refusal-non-osservato@1 deve essere scelto esplicitamente. Assenza, null, stringa vuota,
rifiuto e valore invalido restano osservazioni distinte, anche dopo DONE.

Raw, metadati originali e uso ricevuto non sono sostituiti da zeri. I contatori incompleti o incoerenti
restano in diagnostica, senza consumi normalizzati. Una risposta applicabile può avere costo incerto.
Uno stream non integro conserva l'uso osservato ma il raccordo non chiama il calcolatore del costo finale:
la cassa mantiene la riserva. Una risposta completa arrivata dopo la scadenza del giro viene contabilizzata
senza applicarla. Se il trasporto ignora abort, l'attesa termina e gli eventuali dati non più ricevuti
non vengono dichiarati conosciuti; si tenta soltanto la pulizia tardiva.

## Provenienza e differenze intenzionali

Sei moduli provengono dalle consegne locali del 5/11, immutate: adapter-stream-profilo-20261105
(Adapter, lettore, metadati, richiesta/uso, contenuto) e contratto-json-20261105 (motore JSON).
La prima consegna cambiava soltanto gli import relativi. Il giro di correzioni richiesto da Giacomo il 9/11
aggiunge la classificazione del rifiuto nell'Adapter Infomaniak @3; il modulo richiesta/uso separa il ragionamento dai candidati (R1). Gli altri quattro moduli recuperati
mantengono soltanto le modifiche agli import. Google passa a @2 per riconciliazione e diagnostica;
il raccordo passa a @2 per distinguere rifiuto e costo incerto. Entrambi gli Adapter espongono diagnosticaFine. I quattro file core/cassa/semplici/registro
restano byte-identici alla base 0141. Le 44 fixture e il generatore SSE sono sintetici, mai risposte dei modelli.
Gli attesi nativi sono fissi: trasformazione scritta indipendentemente, schema fotografato dalla consegna storica.
La fixture attesi.json conserva anche 44 risultati completi del validatore storico, con impronta e provenienza.
Per i tre checkpoint cambia soltanto il campo modello: questa uguaglianza è stata verificata sulla sorgente
storica prima del congelamento. I 132 test confrontano tutto l'esito (valore, prove, segnalazioni, errori,
copertura e completamento); i marcatori ambito/versioneValidatore sono verificati separatamente.

Il nuovo raccordo ha versione, identità e hash di provenienza propri; usa servizi simulati espliciti.
Rispetto al vecchio collegamento di prova non applica automaticamente costo zero agli stream interrotti.
Per Google conserva la trasformazione testuale ammessa del trasporto storico; esclude retry, formati/opzioni
aggiuntivi, lettura delle chiavi, prezzi in USD e conversioni implicite.
Non importa i vecchi trasporti con rete. Non dichiara equivalenza con il ponte dell'app Infomaniak.

Nel primo giro salvato l'Adapter v1 rappresentava refusal assente con stato-assente e lo escludeva dal lettore.
La v2 già approvata registra non-osservato e applica la politica separata: con il profilo rigoroso l'esclusione
rimane. Cambiano versioneAdapter, versioneValidatore, profilo, metadati.versione/trasporto/refusal,
criteriMetadati, diagnosticaContenuto, errori, stream.versione/errori/refusal e il motivo del completamento
(stream-non-integro → metadati-non-ammessi). Raw, chunk, testo, uso e fine non cambiano. Nel giro 1 la validazione applicabile resta null e la copertura
resta 0/4; la diagnostica del contenuto v2 è nuova e non equivale a giudizi già prodotti dalla v1.
Il replay elenca le differenze per campo; non applica il profilo permissivo al primo giro.

## Verifiche riproducibili

Dalla radice del repository, con Node 24:

`node --test tests/router-adapter-*.test.js`

La suite usa solo fixture sintetiche ed è autonoma da credenziali e cartelle private.
Il replay privato è distinto e non viene saltato come test verde quando mancano i dati:

`node tools/prova-per-costruzione/adapters/replay-offline.mjs --indice /percorso/indice-locale.json /percorso/uscita-nuova`

L'indice contiene versione 1, attese (numero di risposte), giri (id, directory, giroSha256, profilo,
moduloOriginale, moduloAdottato) e moduliSha256 con i moduli storici fidati e le loro dipendenze.
Il lettore verifica il sigillo, l'inventario, il manifest, i confini dei chunk e il profilo ufficiale.
Confronta il modulo originale con tutta la risposta salvata. Per il modulo adottato v2 confronta tutta
la risposta nuova, aggiornando due campi attesi: _giudiceJSON.versioneAdapter e _streamInfomaniak.versione, da
infomaniak-giudice-json-stream-offline@2 a @3. Si aggiunge _giudiceJSON.diagnosticaFine con
categoria regolare e motivoRicevuto stop: gli attesi sono fissi e il replay verifica che tutti i raw
abbiano quella fine e thoughtsTokenCount esplicito zero. Nessun altro campo è escluso;
il rapporto elenca le differenze per percorso. Nessuno dei 12 raw contiene un rifiuto. Confronta inoltre
l'Adapter diretto con il percorso core. Controlla nuovamente le impronte prima di scrivere in una directory nuova.
Né i raw privati né l'indice locale devono essere aggiunti a Git. Dieci eccezioni puntuali in .gitignore
rendono visibili soltanto questi moduli e questa guida.

Per giro 2 e P10, moduloOriginale e moduloAdottato sono lo stesso file: il loro confronto prova
la ripetibilità, non costituisce un oracolo indipendente. Il rapporto riporta questa circostanza per ogni caso.
Il confronto col codice adottato nel repository è una regressione contro una sorgente storica congelata.
Gli attesi nativi scritti a mano e i casi contrari sintetici forniscono verifiche distinte.

Il packet 0142 contiene i risultati della verifica del 9/11. R06 resta parziale: integrazione strumenti/app,
P3/P5, nuovi prompt e modifiche al G2 richiedono lavori successivi. L'equivalenza tecnica riguarda gli input
ammessi e le stesse risposte iniettate; non significa risposte identiche fra modelli o qualità didattica certificata.

## Convenzione comune dei token (correzione R1)

Si usa il significato Google: candidatesTokenCount e thoughtsTokenCount sono contatori separati.
Infomaniak riporta completion_tokens comprensivo del ragionamento: l'Adapter sottrae i reasoning_tokens
osservati per ottenere candidatesTokenCount e li espone separatamente in thoughtsTokenCount.
Google conserva i due contatori ricevuti. Il calcolatore somma i due una sola volta per l'uscita totale.
Esempio sintetico: Google 12 candidati + 8 di ragionamento e Infomaniak 20 completion, di cui 8 reasoning,
espongono entrambi candidates 12 e thoughts 8. I due usageOriginale rimangono diversi e intatti.

Il totale deve coincidere con prompt + candidati + ragionamento osservato. Se resta una quota non spiegata,
l'uso è incerto; non si deduce il ragionamento per differenza. Se il dettaglio Infomaniak manca, non è possibile
separarlo: si conserva il conteggio completion e thoughts resta assente, non zero. Lo zero ricevuto resta zero.
I token di cache sono una parte del prompt, non un consumo da aggiungere. La convenzione riguarda il percorso
offline: non cambia i registri precedenti o la contabilità dell'app.

## Motivi di conclusione: tabella comune (R4)

La risposta espone anche _googleHTTP.diagnosticaFine o _giudiceJSON.diagnosticaFine:
categoria (regolare, limite, filtro, strumento, rifiuto o ignota) e motivoRicevuto originale.
Le categorie sono diagnostica derivata, non metadati inventati del provider. Il core non viene modificato:
il suo booleano troncata indica il limite d'uscita; false non significa che una risposta filtrata sia completa.

| Valore ricevuto | Google → core | Infomaniak → core | Conseguenza |
|---|---|---|---|
| Fine normale | STOP → STOP | stop → STOP | Si può verificare il contenuto; non prova copertura o correttezza. |
| Limite d'uscita | MAX_TOKENS → MAX_TOKENS | length → MAX_TOKENS | Troncamento registrato; risultato non applicabile in questi Adapter. |
| Altro valore, compresi blocchi e strumenti | Stringa originale | Stringa originale | Non applicabile; raw e motivo ricevuto conservati. |
| Motivo assente | null | null | Non si inventa STOP. SSE registra sse-fine-assente. |
| Rifiuto del modello | Eventuali blocchi nella risposta originale | refusal osservato, senza riscrivere finish_reason | Non applicabile. Rifiuto e integrità del flusso sono distinti. |

Un rifiuto in un flusso integro produce `metadati-non-ammessi`, anche quando il modello non emette testo.
Le diagnosi originali, fra cui `sse-rifiuto`, restano nell'archivio. Se l'uso è coerente, il raccordo consulta
il calcolatore simulato; un rifiuto non significa consumo gratuito. Con byte mancanti, anomalie, interruzione
o uso incoerente il costo resta incerto e la riserva rimane accantonata. Il profilo non autorizza mai il rifiuto.
Le chiamate a strumenti restano fuori dal contratto testuale: diagnostica strumento, nessuna applicazione.
Per tool_calls presenti nel corpo si mantiene per prudenza stream-non-integro e costo incerto, come nella
consegna storica. Questa scelta conservativa è dichiarata e non è estesa al rifiuto.

## Responsabilità del futuro trasporto reale (R5)

L'Adapter verifica l'identità della richiesta; il trasporto fidato dovrà vincolare quella identità all'endpoint
corretto (ADR 0004): provider Infomaniak, anche per Gemma, solo su Infomaniak; provider Google solo su Google.
Nessun passaggio automatico all'altro fornitore. La chiave Google va nell'intestazione `x-goog-api-key`,
mai nell'URL, nel corpo o nelle opzioni consegnate dall'Adapter. Il token Infomaniak non deve arrivare a Google.
Le credenziali e gli endpoint appartengono al trasporto fidato, non alla richiesta del modello.
Lo 0142 non costruisce né certifica quel trasporto reale: le prove verificano esattamente richiesta e `{signal}`.

## Differenze puntuali rispetto al ponte Infomaniak dell'app (R6)

Confronto in sola lettura con `public/js/infomaniak_bridge.js` alla base 1ae6e3ef.
La colonna del ponte riguarda il suo traduttore; altri chiamanti dell'app possono aggiungere propri parametri.

| Campo o passaggio | Ponte dell'app alla base verificata | Adapter offline 0142 |
|---|---|---|
| messages | Parti unite con newline e trim; possibili aggiunte per imporre JSON | Parti concatenate senza aggiunte o trim, ruoli ammessi verificati |
| temperature | 0.3 salvo _respectTemp | Valore esplicito della richiesta, 0.1 nei raw di riferimento |
| Limite d'uscita | max_tokens, default 4000 | max_completion_tokens obbligatorio, senza default |
| frequency_penalty / presence_penalty | 0.3 / 0.1, oppure zero con opzione | Campi assenti |
| Ragionamento | chat_template_kwargs.enable_thinking false per Qwen | reasoning_effort none per i tre checkpoint; chat_template_kwargs assente |
| response_format | json_schema per modelli selezionati, nome mappai_response, strict false, schema convertito | json_schema per i tre checkpoint, nome mappai_giudice_v1, strict true, schema congelato |
| stream / stream_options / n | Non impostati dal traduttore | true / include_usage true / 1 |
| Modalità senza schema | Può aggiungere istruzioni ai messaggi | Nessuna modalità alternativa o modifica del prompt |
| finish_reason | stop diventa STOP, gli altri valori restano tali | stop → STOP, length → MAX_TOKENS; assenza rimane null |
| usage mancante | Il traduttore espone zero | Uso normalizzato assente, costo incerto; originali conservati |
| refusal / raw SSE | Non rappresentati da translateResponse | Osservazioni separate dal contenuto, byte e chunk conservati |

Queste differenze sono intenzionali e non sono un confronto di qualità. Il riferimento nativo dello 0142 è
l'esperimento streaming già approvato, non il ponte dell'app.
