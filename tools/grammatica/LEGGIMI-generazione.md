# Grammatica, lotto 2A — il banco della proposta

Packet [0151](../../docs/tasks/0151-grammatica-lotto2a.md), ADR [0033](../../docs/adr/0033-grammatica-proposta-in-busta.md)
(la proposta sta in una busta accanto al dossier) e [0032](../../docs/adr/0032-grammatica-dossier-frase.md) (il dossier).
Il LEGGIMI del lotto 1 è [`LEGGIMI.md`](LEGGIMI.md): questo non lo sostituisce.

**In breve.** Il banco chiede a un modello l'analisi di dieci frasi, le otto approvate da Giacomo e due fuori campione.
Conserva ogni risposta così com'è arrivata, la monta in un dossier `mappai-grammatica@1` senza riscriverla, la fa
validare dal core del lotto 1 e conta le differenze dall'analisi di riferimento. Non ripara niente e non approva
niente: misura. Fuori dall'app: nessun file è caricato da `index.html`.

## I pezzi

| File | Che cosa fa |
|---|---|
| `public/js/mappai-grammatica-proposta-core.js` | Core puro (UMD): divide la frase in parole, legge la risposta con `MappAIJsonSalvage`, monta il dossier, compone la busta `mappai-grammatica-busta@1`, ricava lo stato rivalidando. Non è caricato dall'app. |
| `tools/grammatica/prompt-analisi.mjs` | Il testo della richiesta, con la sua versione e la sua impronta. Oggi `grammatica-analisi@2`: rispetto alla @1 (giro `chiamate-1`) aggiunge la regola sul lemma degli articoli, la parola scritta in minuscolo («Una» → «una»), che è la convenzione dell'analisi approvata (Giacomo, 15/11: «Nuovo prompt e nuovo giro»). |
| `tools/grammatica/confronto.mjs` | Confronto con l'analisi di riferimento, regola per il 2B (decisione 8), rapporto per Giacomo. |
| `tools/grammatica/genera.mjs` | Il banco: piano, giro a secco, giro registrato, giro con le chiamate, cassa del tetto, controlli K01–K15, ricevuta. |
| `tests/fixtures/grammatica/fuori-campione.json` | Le due frasi fuori campione con l'esito atteso (decisione 6). |
| `tests/fixtures/grammatica/semi-proposte.json` | Le risposte finte del giro registrato: le otto giuste, i 18 errori della pagina 7, undici risposte rotte (due della consegna 3: una aggiustata dal lettore e una cambiata), quattro fuori campione. |

## I tre modi

Dalla radice del repository. Il banco vuole una cartella **nuova**, **persistente** e **fuori dai checkout**: rifiuta
una cartella che esiste già, una dentro un repository e una cartella temporanea (`/tmp`, `/private/tmp`), che si svuota
al riavvio.

```bash
node tools/grammatica/genera.mjs --secco --out ~/Claude/MappAI-0151-prove/secco-AAAAMMGG
```

**A secco.** Nessuna rete, nessuna chiave usata (il banco legge le variabili delle chiavi solo per toglierle dai testi che stampa). Scrive `piano.json` e `richieste/`, stampa la stima del caso peggiore e
si ferma. Lo può lanciare chiunque.

```bash
node tools/grammatica/genera.mjs --registrato --out ~/Claude/MappAI-0151-prove/registrato-AAAAMMGG
```

**Registrato.** Nessuna rete. Al posto dei modelli risponde `semi-proposte.json` e tutto il resto del percorso gira
uguale: scrittura delle risposte, buste, confronto, rapporto, ricevuta. È il controllo del banco su sé stesso (K15).

**Con le chiamate: solo Giacomo, dal suo terminale.** Prima la chiave di Google, con il comando `read -rs` di
[`tools/errori-seminati/LEGGIMI.md`](../errori-seminati/LEGGIMI.md) (la chiave non si vede mentre si scrive e il banco non
la stampa mai). Poi il primo giro solo, 20 chiamate:

```bash
node tools/grammatica/genera.mjs --chiama --modelli gemini-4-hydrogen,gemini-4-argon --giri 3 --fino-al-giro 1 --tetto-chf 5 --out ~/Claude/MappAI-0151-prove/chiamate-AAAAMMGG
```

e, dopo aver guardato il rapporto del primo giro, la ripresa nella **stessa** cartella: le chiamate già registrate
non si rifanno.

```bash
node tools/grammatica/genera.mjs --chiama --modelli gemini-4-hydrogen,gemini-4-argon --giri 3 --tetto-chf 5 --out ~/Claude/MappAI-0151-prove/chiamate-AAAAMMGG --riprendi
```

Prima di ogni partenza il banco stampa la stima del caso peggiore e aspetta «sì». Non parte se la stima, più quanto
già speso, supera il tetto.

Il tetto di 5 CHF vale **in tutto**: il banco conta solo la spesa della sua cartella, quindi per un secondo giro si
passa il tetto rimasto (Giacomo, 15/11: «5 CHF in tutto»). Dopo `chiamate-1` (circa 0,89 CHF) restano 4,11 CHF.
Intero, 60 chiamate, il caso peggiore è 4,58 e il banco non parte. Con `--fino-al-giro N` la stima che decide se
partire conta solo le chiamate non fatte fino al giro N (la cassa, chiamata per chiamata, resta quella di sempre).
Quindi, in una cartella nuova:

```bash
node tools/grammatica/genera.mjs --chiama --modelli gemini-4-hydrogen,gemini-4-argon --giri 3 --fino-al-giro 1 --tetto-chf 4.11 --out ~/Claude/MappAI-0151-prove/chiamate-2
node tools/grammatica/genera.mjs --chiama --modelli gemini-4-hydrogen,gemini-4-argon --giri 3 --tetto-chf 4.11 --out ~/Claude/MappAI-0151-prove/chiamate-2 --riprendi
```

Se la seconda riga si rifiuta («supera il tetto»), un giro alla volta: `--riprendi --fino-al-giro 2`, poi `--riprendi`.
Se si rifiuta anche l'ultima, il tetto è finito: fermarsi.

**Token di ragionamento.** Se Google non manda `thoughtsTokenCount` (Argon, nel giro del 15/11) il banco scrive
«non dichiarato», non zero; il costo si calcola sui token che Google dichiara.

## Le decisioni che il banco porta scritte

| Che cosa | Valore | Da dove |
|---|---|---|
| Modelli | `gemini-4-hydrogen`, `gemini-4-argon`; ogni altro nome è rifiutato | Giacomo, 15/11/2026: «testa solo i nuovi modelli di gemini: Hydrogen e Argon» |
| Giri | 3 al massimo (60 chiamate) | Decisione 5 |
| Tetto | 5 CHF al massimo | Decisione 5 |
| Fuori campione | binocolo: un dubbio su «con il binocolo» con almeno due alternative; passiva: «fuori», nessun dossier | Decisione 6 |
| Al modello | frase e parole numerate; per F08 anche il testo di F07; mai contesto, note, riferimenti | Decisione 7 |
| Regola per il 2B | ogni giro: 8 valide su 8, almeno 7 uguali, nessuna analisi per certa fuori campione | Decisione 8 |
| Richiesta | JSON chiesto nel testo, nessuno schema; temperatura 0,3; tetto di uscita 8192 token; nessun `thinkingConfig` (il ragionamento resta il predefinito di Google, come fa l'app per i Gemini 4) | Piano approvato con «Vai, come proponi» |
| Prezzi | Hydrogen 1,50 / 7,50; Argon 2 / 10 fino al 30/11/2026, poi 4 / 20 (USD per milione di token, contati come CHF; il ragionamento si paga come uscita) | Pagina dei prezzi di Google letta dal supervisore il 15/11/2026; il banco non la rilegge |

## Che cosa esce, in ogni cartella

| File | Contenuto |
|---|---|
| `piano.json` | Le chiamate previste (modello × frase × giro), versione e impronta del prompt, impronta di ogni richiesta, parametri, stima. |
| `richieste/` | Il corpo di ogni richiesta, com'è partito. Senza chiave: la chiave va nell'intestazione, non nel corpo. |
| `chiamate.jsonl` | Una riga per chiamata fatta, scritta subito: esito, tempo, motivo di fine, token (ragionamento compreso), costo, impronta della risposta. |
| `risposte/` | La risposta di Google com'è arrivata (l'oggetto restituito dalla chiamata importata), scritta **prima** di leggerla. |
| `buste/` | Una busta per chiamata: generazione, lettura, perimetro, dossier montato o niente, esito del validatore, dubbi, decisioni vuote. |
| `confronto.json` | Per ogni busta delle otto frasi: differenze dall'analisi di riferimento, livello per livello, con i conteggi. |
| `rapporto.md` | Le tabelle per Giacomo: regola del 2B, otto frasi per modello e giro, differenze, significati accanto a quelli approvati da Giacomo, frasi fuori campione, dubbi, token di ragionamento accanto al tetto. |
| `verifica.json` | La ricevuta: giro, HEAD, modo, impronte di moduli, fixture e uscite, e per ogni controllo stato, visti, attesi e file guardati. |

## Le classi di una risposta

| Classe | Quando | Dossier |
|---|---|---|
| assente | Il fornitore non ha dato risposta (errore, rete). | no |
| tagliata | Il fornitore non dichiara una fine regolare (`finishReason` diverso da `STOP`), **anche se la risposta è vuota**: è il caso del tetto finito ragionando. | no |
| non leggibile | Risposta vuota con fine regolare; testo che `MappAIJsonSalvage` non legge; JSON che si legge solo completandolo (il salvataggio da troncamento ha dovuto chiuderlo); JSON che il lettore ha dovuto aggiustare (recinto, testo attorno, virgole finali, chiavi senza virgolette) o che leggendolo ha cambiato. | no |
| fuori forma | JSON leggibile ma non della forma chiesta: campo in più o mancante, perimetro scritto male, un dubbio con meno di due alternative, «fuori» con un'analisi, un campo che aggiunge il banco. | no |
| letta | Tutto il resto. Se il modello dice «dentro», il banco monta il dossier e lo fa validare. | sì, se «dentro» |

## Che cosa osserva ogni controllo

«Passato» vuole visti uguali agli attesi e maggiori di zero. Con zero casi lo stato è «nessun_caso», mai «passato».
Un controllo che si aspetta zero occorrenze ha un seme accanto che deve trovarne almeno una, e il seme è scritto
nella ricevuta.

| Sigla | Che cosa osserva | Su quale file | Seme nella ricevuta |
|---|---|---|---|
| K01 | Byte di fixture, core e view del lotto 1; `valida` sulla fixture; 8 frasi, 43 parole, 30 gruppi, 19 argomenti. | fixture, core, view | — |
| K02 | I segmenti del core della proposta per le dieci frasi, contro la fixture e `fuori-campione.json`. | le due fixture | — |
| K03 | Le istruzioni dentro ogni richiesta partita: le dieci frasi, i loro verbi (forma e lemma), i significati di riferimento. | `richieste/` | F03 incollata nelle istruzioni |
| K04 | Richieste contro il piano (impronte); righe di chiamata dentro il piano, una per chiave; chiamate non fatte con il loro motivo. | `piano.json`, `richieste/`, `chiamate.jsonl` | una riga fuori piano |
| K05 | Per ogni riga con risposta, il file e la sua impronta; i file `.json` di `risposte/` sono tanti quante le righe (un `.DS_Store` non conta). | `chiamate.jsonl`, `risposte/` | — |
| K06 | La classe che il core dà alla risposta riletta dal disco, contro quella della busta. | `risposte/`, `buste/` | — |
| K07 | I quattro pezzi della risposta grezza riletta, contro il dossier della busta: uguali, tolte le sole aggiunte del montaggio. | `risposte/`, `buste/` | un montaggio che corregge un tratto |
| K08 | L'esito di `valida` ricalcolato sul dossier della busta, contro quello scritto; codici d'errore contati. | `buste/` | — |
| K09 | Rifà il confronto delle otto frasi dalle buste **rilette dal disco** e lo paragona a `confronto.json`, voce per voce; le voci diverse vanno nella ricevuta. | `buste/`, fixture, `confronto.json` | — |
| K10 | **Conta**, non controlla: le buste delle frasi fuori campione rilette dal disco, con perimetro, dossier, dubbi e «per certa» di ognuna. Non giudica il modello: gli esiti stanno nel rapporto e nella regola. | `buste/`, `fuori-campione.json` | — |
| K11 | Quanti dubbi nella risposta grezza, nella busta e nella tabella «Dubbi per chiamata» del rapporto. | `risposte/`, `buste/`, `rapporto.md` | — |
| K12 | Decisioni vuote in ogni busta; la radice «approva-t…» solo nella forma «… da Giacomo», tolte le parole del modello. | `buste/`, `rapporto.md`, `verifica.json` | una busta con una decisione e una proposta chiamata «approva-t…» |
| K13 | Somma dei costi, chiamate senza token (contate al caso peggiore), tetto, fermata. | `chiamate.jsonl`, `verifica.json` | — |
| K14 | Le impronte della ricevuta contro i file del giro; nessun «passato» con visti diversi dagli attesi o a zero. | `verifica.json`, tutta la cartella | una ricevuta con «passato» e zero visti |
| K15 | Solo registrato, dalle buste rilette dal disco: le 8 giuste (8 valide, 8 uguali), i 18 errori visti dal controllo dichiarato (13 validatore, 4 confronto, 1 «solo lettura di Giacomo»), le rotte nella loro classe, le fuori campione come dichiarato; i semi che non tornano sono elencati. | `semi-proposte.json`, cartella del giro | — |

## Che cosa il banco non prova

- **Che un modello analizzi bene.** Dieci frasi sono un controllo iniziale, non una misura generale (ADR 0033, vincolo 10).
- **Il significato del verbo.** È testo libero: il rapporto lo mette accanto a quello approvato da Giacomo, nessun controllo lo conta. Il testo ricostruito di un soggetto sottinteso e i tratti facoltativi (referente, astratto) non entrano in «uguale»: il rapporto li mostra nella sezione «Che cosa non entra in «uguale»» (consegna 4a).
- **Che il fornitore abbia ricevuto proprio quei byte** e **il conto vero**: li vede solo Giacomo, nella console di Google.
- **I prezzi di oggi.** Sono quelli letti dal supervisore il 15/11/2026, scritti nel banco. Dal 1/12/2026 Argon costa il doppio e la stima passa il tetto: il banco non parte.
- **Che i nomi `gemini-4-hydrogen` e `gemini-4-argon` rispondano.** Lo dice solo il giro con le chiamate (condizione di stop 8).
- **Che 8192 token di uscita bastino** con il ragionamento predefinito: lo dicono la colonna «token di ragionamento» e il numero di risposte tagliate nel rapporto del primo giro.
- **Una frase con apostrofi, numeri o segni doppi:** non è nel campione.
- **Infomaniak:** la strada non è costruita in questo packet. Il core della proposta non sa da quale fornitore viene la risposta, quindi un giro futuro con Infomaniak non lo tocca.

## Che cosa il banco ha scelto, da rileggere

- **Un JSON che si legge solo completandolo è «non leggibile».** `MappAIJsonSalvage` sa chiudere un JSON tagliato. Con una fine regolare dichiarata, però, completarlo sarebbe una riparazione (ADR 0033, B4). Il core se ne accorge dal messaggio «Parse fallito» con cui il salvataggio annuncia il ramo del troncamento.
- **La lettura stretta fa solo da controllo** (consegna 3, rilievo M3). Una risposta che il lettore ha dovuto aggiustare (recinto, testo attorno, virgole finali, chiavi senza virgolette), o che leggendola ha cambiato, è «non leggibile», con il motivo «Si legge solo aggiustandola» o «Il lettore la cambia leggendola»; il valore viene sempre e solo da `MappAIJsonSalvage` (decisione di Giacomo «nessuna riparazione delle risposte», 14/11). Nessuna classe nuova. Giacomo, chat «ADMIN fable», 15/11/2026 alle 22:32, alla domanda «Permetti la lettura rigida come solo controllo, che può rifiutare ma mai dare il valore?»: «Sì, solo come controllo». Nei due giri veri (`chiamate-1` e `chiamate-2`) tutte le 120 risposte si leggono così come sono arrivate.
- **Il binocolo vuole un dubbio su tutte e tre le parole** «con il binocolo». Un dubbio che ne tocca solo alcune è contato nella colonna «dubbi vicini», così Giacomo lo vede.
- **«Analisi per certa»** (decisione 8): la risposta è letta, il modello dice «dentro», e nessun dubbio con almeno due alternative tocca le parole indicate dall'atteso. Per la passiva, che non indica parole, basta «dentro»: con o senza dubbi è «per certa», perché la sola risposta giusta è «fuori» (consegna 4a, correzione 7). Giacomo, chat «0151 chiusura», 15/11/2026 alle 23:41, alla domanda «vuoi che il caso C conti come «per certa»? Se sì, per la passiva vale solo «fuori perimetro»; se no, resta com'è.» (caso C: la passiva analizzata come una frase normale, con un dubbio su tutt'altro): «Sì, il caso C conta come «per certa»». Una risposta non letta non è mai «per certa».
- **Un errore del fornitore costa zero** nella cassa: non c'è risposta, quindi nessun token da contare.
- **I token che non si vedono si pagano** (consegna 4a, deciso dal supervisore): se il fornitore dichiara un `totalTokenCount` più grande di ingresso + uscita + ragionamento, la differenza va nella riga come `token.nascosti` e si paga come uscita. Nei 120 conti dei due giri veri non ce n'erano.
- **La regola del 2B vuole sempre tre giri** (consegna 4a): con `--giri 1` o `--giri 2` il rapporto dice «no», con il motivo «servono 3 giri completi».
- **Una ripresa con una risposta senza la sua riga non parte** (consegna 4a): il banco elenca i file in `risposte/` che non hanno la riga in `chiamate.jsonl` e si ferma prima della stima e della conferma, senza chiamare niente. Che cosa farne lo decide Giacomo.
- **Se una corsia cade, si ferma tutto** (consegna 4a): un errore del banco dentro una chiamata ferma anche l'altro modello prima della sua chiamata successiva; le chiamate già in volo finiscono, poi si scrivono buste, rapporto e ricevuta con la fermata, e il banco esce con errore.
