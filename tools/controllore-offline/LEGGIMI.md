# Controllore offline — una richiesta attraverso il router

Questo strumento verifica il collegamento fra un caso già preparato del controllore e il router 0142.
Legge una risposta locale, inventata o già salvata. Non chiama modelli e non produce nuovi giudizi.
Il completamento tecnico non certifica la qualità del materiale o la correttezza dei commenti.

## Esecuzione e consultazione

```sh
node tools/controllore-offline/esegui.mjs --secco --caso /percorso/caso.json --out /percorso/cartella-nuova
node tools/controllore-offline/esegui.mjs --stato --out /percorso/cartella-del-caso
```

La cartella di uscita deve essere nuova, con genitore già esistente e senza collegamenti simbolici nel percorso.
Deve stare fuori dai repository: il controllo rifiuta ogni antenato con `.git`, anche quando è un file di worktree.
Anche una cartella vuota o incompleta viene rifiutata. Due avvii concorrenti sullo stesso percorso non possono
acquisirlo entrambi. Non esistono ripresa, sovrascrittura forzata, coda o modalità reale.

Il codice di uscita 0 significa che l'archivio è concluso e verificato. Il messaggio successivo distingue una
risposta completa da una incompleta o non applicabile. Un archivio concluso può contenere un annullamento,
un errore del trasporto simulato o un costo incerto: sono evidenze conservate, non un'approvazione dei materiali.
Il codice 1 indica uso non valido, archivio incompleto/corrotto o errore di esecuzione/salvataggio.

`--stato` legge soltanto: non apre la cassa, non acquisisce lock, non corregge dati e non rilancia il caso.
In caso di errore il lock e i dati già scritti restano disponibili per la diagnosi. Il caso non è riavviabile.
Un blocco presente può indicare una prova ancora in corso oppure interrotta. Non basta un processo attivo per
distinguere i due casi. Il comando di stato segnala il blocco senza rimuoverlo e senza dedurre un risultato valido.
Non riprendere la prova e non cancellare il blocco.

## Documento del caso

`caso-controllore-offline@1` ammette soltanto queste chiavi:

| Campo | Contenuto |
|---|---|
| versione | `caso-controllore-offline@1` |
| id | Identificatore locale, lettere minuscole, cifre e trattini; massimo 120 caratteri. |
| origine | `sintetica` oppure `raw-storico`. |
| richiesta | Sei campi del core: provider, model, fase, payload, opzioniPonte e dati. |
| identita | provider, model e fase identici alla richiesta; Infomaniak e giudice. |
| contesto | Contesto del contratto giudice-json@1, con il checkpoint esplicito. |
| profilo | Profilo dei metadati già ammesso dallo 0142; mai cambiato automaticamente. |
| risposta | status HTTP simulato, chunks come array di stringhe base64 canoniche, provenienza. |
| simulazione | tettoCHF, massimoCHF, prezzoInputCHFPerMilione, prezzoOutputCHFPerMilione, listino. |

Il listino ha valuta `CHF`, versione, data `AAAA-MM-GG` e convenzione che inizia con `SIMULAZIONE:`.
La data deve esistere nel calendario; una stringa come 9999-99-99 viene rifiutata prima di creare l'uscita.
Tetto e prezzi sono numeri finiti dichiarati per la prova. I prezzi non rappresentano tariffe dei provider.
La nuova spesa reale è sempre zero. I consumi simulati attraversano la cassa 0141; uso ignoto conserva il massimo.
Il prezzo usa prompt e candidati più ragionamento una volta sola. La cache non si somma di nuovo al prompt.

La provenienza è null nei casi sintetici. Per raw storici contiene giro, tentativo, giroSha256, rawSha256 e
costoStoricoCHF (numero o null). È una dichiarazione di provenienza; la verifica privata controlla anche il
sigillo completo del giro originale. Il costo storico non entra nella cassa simulata.

Il file è limitato a 16 MiB prima della lettura completa. Restano attivi i limiti 0142 su richiesta, raw,
frammenti ed eventi. Nessun campo può caricare codice, endpoint o credenziali. I testi del payload non si riscrivono.
Si accettano soltanto file regolari: anche una pipe locale viene rifiutata senza attendere dati, sia per il caso sia per lo stato.
I tre checkpoint ammessi sono quelli del contratto 0142: Gemma 4 31B, Mistral Small 4 119B e Qwen 3.5 397B.

## Dati salvati e condizioni di utilizzo

La cartella contiene caso.json, richiesta-nativa.json, iniziato.json, http.json, cassa.json, adapter.json,
esito.json, sigillo.json e raw/risposta.bin con raw/risposta.chunks.ndjson, secondo le fasi effettivamente raggiunte.
Un errore produce anche errore.json con un codice diagnostico, se il disco accetta la scrittura e il blocco è ancora nostro.
Il messaggio originale dell'errore non viene salvato. Se l'archivio richiesto non esiste, la CLI dice «Archivio assente».
Per esempio una guardia chiusa prima del trasporto non crea iniziato.json o i raw.

Il record di inizio precede il trasporto finto; ogni frammento viene copiato e salvato prima della consegna
all'Adapter. Prima del sigillo si rileggono i byte e l'indice dei frammenti e li si confronta con l'Adapter.
L'esito 0142 rimane integrale in risultato0142. Il file esito.json è un candidato: dichiara sempre «incompleto» e
esitoApplicabile null, anche se contiene una richiesta di applicazione. Solo il ritorno riuscito o leggiStato,
dopo aver verificato sigillo e assenza del blocco, presentano l'esito concluso e l'eventuale validazione applicabile.
Non interpretare il file candidato come risultato definitivo. I vecchi archivi v1 restano leggibili con i loro sigilli.
Gli errori della cassa vengono registrati dal consumatore anche se il core li trasforma in un esito tecnico:
impediscono il sigillo. La contabilità non rende completa una risposta o un archivio.

Un guasto può lasciare file parziali: non c'è una transazione atomica fra tutti i file, né la promessa di salvare
un errore quando il disco non accetta più scritture. Un tentativo già contato dal core può rimanere incerto
anche se il trasporto finto sottostante non è stato raggiunto. I due contatori sono distinti; nessuno conta rete reale.
Le risposte tardive non possono scrivere dopo il ritorno del consumatore.
La chiusura sincronizza i dati e verifica ancora la validità prima di rilasciare il blocco. Il rilascio è il punto
conclusivo: non segue alcuna operazione di lettura o scrittura. Un annullamento successivo non riapre un archivio
già chiuso. Il rilascio non richiede un'ulteriore sincronizzazione: dopo un crash il blocco potrebbe ricomparire,
lasciando un archivio dichiarato incompleto per prudenza. Una chiusura fallita non deve risultare applicabile alla rilettura.

## Recupero dell'archivio storico

Origine: `OFFLINE/runner-stream-schema-20261105/archivio.mjs`, consegna del 5/11/2026,
SHA256 `df83d324341d00b2d72f4f78886c62b765f1cfa5c50c45dae97db7e2d9879ef0`.
OFFLINE è il workspace privato degli esperimenti; non è una dipendenza per l'uso o per la suite pubblicabile.
Il runner P10 è stato usato come riferimento per l'ordine dei salvataggi; non viene importato.

| Parte recuperata | Differenza dello 0145 |
|---|---|
| Scritture complete, fsync, creazione esclusiva dei file | Conservate, compresa la prova con scritture brevi. |
| Controllo dei percorsi, dei link e del proprietario del lock | Conservato; la cartella finale deve essere nuova e il genitore già esistente. |
| Registrazione binaria e indice dei frammenti | Conservati; aggiunto confronto dei byte e dell'indice riletti dal disco. |
| Modalità reale/simulata | Rimane soltanto simulazione. Versione archivio-controllore-offline@1. |
| Lettura dell'archivio | Aggiunti inventario sigillato e leggiStato indipendente dalla cassa, sempre in sola lettura. |
| Chiusura | Sincronizzazione e ultima guardia prima del rilascio; nessuna operazione I/O dopo. Un crash può ripristinare il blocco. |
| Metodi di aggiornamento/lettura interni | Eliminati scrivi, leggi, esiste ed elenca, non usati dal consumatore. Rimane solo creazione esclusiva. |
| Rifiuto del rilancio | archivio-lock-esistente diventa archivio-uscita-esistente: viene rifiutata l'intera cartella preesistente. |
| Esito e diagnostica | Candidato distinto dal risultato verificato; salvataggio del solo codice d'errore quando possibile. |

Core, cassa, strategie, Adapter, parser, validatore e fixture 0142 sono importati senza modifiche.
Non esiste una copia del router nel nuovo strumento. Le dipendenze fidate per guasti, tempo e annullamento sono
argomenti dell'ingresso esportato eseguiCaso; la CLI non le accetta nel documento JSON.

## Prove

```sh
node --test tests/controllore-offline.test.js
node --test tests/controllore-offline-archivio.test.js
```

Le fixture pubbliche sono inventate. La prova privata T10 è separata: il banco richiede entrambe le variabili
MAPPAI_0145_INDICE_REPLAY e MAPPAI_0145_OUT, con indice sigillato e uscita nuova fuori dal repository.
Prima di creare l'uscita il banco rifiuta anche le directory dei giri originali, dell'indice e del rapporto storico,
compresi i loro discendenti e gli alias tramite collegamenti simbolici.
Senza le variabili non si dichiara verificata T10; con dati mancanti o impronte diverse la prova fallisce.
Non si importano runner pagati. I 12 raw passano dallo stesso ingresso della CLI e vengono confrontati integralmente
con il raccordo 0142, a parità di servizi simulati. I risultati ufficiali rimangono nelle directory originali.
I due lati di T10 condividono serviziSimulati: quel confronto non dimostra da solo la formula del costo.
La formula e il conteggio unico dei token di ragionamento sono verificati separatamente dagli attesi di T02/T03.

La consegna dello 0145 comprende anche prove su copie alterate intenzionalmente, regressioni 0141/0142,
suite generale, stile e controllo del perimetro. Il riferimento operativo è il packet 0145.

Il banco dell'archivio recupera le 23 prove di OFFLINE/runner-stream-schema-20261105/test-archivio.mjs,
SHA256 d5c60fb3011a3af9ee4b981c95486995cf498894c0b457589b15935a12b2b6e2. H01–H23 seguono lo stesso ordine:

| Prove | Recupero e adattamento |
|---|---|
| H01 | Esclusività conservata; modalità reale e riapertura ora rifiutate. |
| H02 | Permessi conservati; il genitore deve già esistere. |
| H03–H04 | Creazione e nomi sicuri; aggiornamento, elenco e lettura rimossi dall'API, senza reintrodurli per i test. |
| H05–H07 | Link rifiutati; una cartella preesistente si ferma prima dell'accesso al lock. |
| H08–H12 | Byte, indice, Unicode, frammenti vuoti e limiti conservati. |
| H13–H17 | Chiusura, proprietà del lock, sostituzione dei raw e serializzazione conservate; usa crea al posto di scrivi. |
| H18 | Guasto prima di pubblicare un nuovo file; quello già salvato resta intatto. Nessun aggiornamento in posto. |
| H19–H22 | Guasti, scritture brevi e configurazioni invalide conservati; fallimento del lock dopo la prima sincronizzazione del genitore. |
| H23 | JSON corrotto verificato tramite leggiStato, senza correggerlo; inclusa compatibilità con gli archivi v1 sigillati. |

Le prove aggiuntive coprono SIGINT/SIGTERM della CLI durante un giro, guasto della cassa dopo errore del trasporto,
frammenti vuoti, massimo simulato zero, indice riordinato o duplicato e mtime del genitore durante la lettura dello stato.
Il trasporto finto cede il controllo fra i frammenti per consentire alla CLI di ricevere i segnali di arresto.
I tempi lunghi reali di 180/90 secondi sono verificati con l'orologio finto, non attendendone la scadenza reale.
Questa consegna è verificata su macOS: portabilità di O_NOFOLLOW, sincronizzazione delle directory e segnali su altri
sistemi non dimostrata. Le prove che cambiano i permessi della cassa sono escluse su Windows o se eseguite come root.
