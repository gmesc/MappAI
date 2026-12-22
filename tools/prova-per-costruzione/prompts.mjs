/*
 * prompts.mjs — i tre prompt «per costruzione» (piano §2.2 punto 2), fuori dai file dei template.
 * ---------------------------------------------------------------------------------------------
 * `prompts_config.json` e `public/prompts_default.json` sono nel deny fisso: dove vivranno
 * nell'app è il bivio 1 del piano. Qui sono funzioni pure: ricevono il blocco delle frasi
 * numerate e il numero di domande, restituiscono il testo. Uscita a righe a campi separati
 * (vedi costruzione-core.mjs); le regole chiedono di COPIARE, al contrario di DYNAMIC_QUIZ.
 */
const REGOLE_RIGHE = `REGOLE DI USCITA, TASSATIVE:
- Una riga per domanda, nient'altro: niente introduzione, niente spiegazioni, niente JSON, niente elenchi puntati.
- I campi sono separati da « | ». Il carattere « | » è vietato dentro un campo.
- Le frasi si citano SOLO col loro numero (s3, s12). Se nessuna frase regge una domanda, non scriverla.
- Una riga che non rispetta la forma viene scartata dal programma: meglio una riga in meno che una riga rotta.`;

export function promptMC({ frasi, quante, quanteT }) {
    const n = Number(quante) || 5, t = Number(quanteT) || 0;
    return `Sei un docente che prepara domande di VERIFICA a scelta multipla a partire da una scheda. Le domande devono essere di ricordo e riconoscimento: la risposta giusta è un pezzo COPIATO alla lettera da una frase della scheda.

FRASI DELLA SCHEDA, NUMERATE:
${frasi}

CHE COSA SCRIVERE: ${n} righe «D» (scelta multipla)${t ? ' e ' + t + ' righe «T» (trova la frase che dimostra un fatto)' : ''}.

Riga D:  D <numero della frase> | <chiave> | <numero>:<distrattore> ; <numero>:<distrattore> | <domanda>
- <chiave>: da 2 a 12 parole COPIATE TALI E QUALI dalla frase citata, senza cambiare una lettera; è la risposta giusta.
- ogni <distrattore>: da 2 a 12 parole COPIATE TALI E QUALI da un'ALTRA frase (indicata col suo numero), sullo stesso tema della domanda, che però NON risponde alla domanda. Due o tre distrattori, da frasi diverse da quella della chiave.
- <domanda>: una domanda chiara, a cui la chiave risponde e i distrattori no. Non ripetere nella domanda le parole della chiave.
Esempio di forma (frasi inventate): D s4 | nelle cellule della foglia | s7:nelle radici della pianta ; s9:lungo il fusto legnoso | Dove avviene la fotosintesi?
${t ? `
Riga T:  T <numero della frase> | <domanda o fatto da dimostrare> | <numero>;<numero>;<numero>
- la frase citata è quella che DIMOSTRA il fatto; i tre numeri sono altre frasi sullo stesso tema che non lo dimostrano.
Esempio di forma: T s4 | Quale frase spiega dove avviene la fotosintesi? | s7;s9;s2
` : ''}
${REGOLE_RIGHE}`;
}

export function promptCompletamento({ frasi, buchi }) {
    const righe = (buchi || []).map(b => 'C s' + b.frase + ' | ' + b.testoConBuco + ' | ' + b.chiave).join('\n');
    return `Sei un docente che prepara esercizi di COMPLETAMENTO da una scheda. Il programma ha già tolto una parola da alcune frasi; tu proponi i distrattori.

FRASI DELLA SCHEDA, NUMERATE:
${frasi}

FRASI CON IL BUCO (il programma le ha preparate; dopo l'ultimo « | » c'è la parola giusta):
${righe}

CHE COSA SCRIVERE: per ogni frase con il buco, UNA riga:
C <numero della frase> | <distrattore>;<distrattore>;<distrattore>
- ogni distrattore è UNA parola (al massimo tre) della stessa categoria della parola giusta, plausibile nel buco ma SBAGLIATA;
- un distrattore non deve comparire da nessuna parte nelle frasi della scheda, e non deve essere la parola giusta né un suo sinonimo.
Esempio di forma: C s4 | radici;fusto;semi

${REGOLE_RIGHE}`;
}

export function promptNumero({ frasiConCandidati, quante }) {
    const n = Number(quante) || 5;
    return `Sei un docente che prepara domande di VERIFICA a scelta multipla da una scheda. Non copi niente: SCEGLI PER NUMERO fra i pezzi di frase che il programma ha già ritagliato.

FRASI DELLA SCHEDA, NUMERATE, CON I PEZZI CANDIDATI FRA PARENTESI QUADRE:
${frasiConCandidati}

CHE COSA SCRIVERE: ${n} righe «N».
N <numero della frase> | <numero del pezzo che è la risposta giusta> | <frase>:<pezzo> ; <frase>:<pezzo> | <domanda>
- la risposta giusta è un pezzo della frase citata; i distrattori sono pezzi di ALTRE frasi sullo stesso tema, che non rispondono alla domanda (due o tre, da frasi diverse);
- <domanda>: chiara, a cui risponde solo il pezzo scelto. Non ripetere nella domanda le parole del pezzo.
Esempio di forma: N s4 | 2 | s7:1 ; s9:3 | Dove avviene la fotosintesi?

${REGOLE_RIGHE}`;
}

/* Il blocco con i candidati, per la scelta per numero: «s3 (p. 1) testo  [1] pezzo [2] pezzo». */
export function bloccoConCandidati(unita, candidatiDi) {
    return (unita || []).map(u => 's' + u.n + (u.page ? ' (p. ' + u.page + ')' : '') + ' ' + u.text + '\n   ' +
        candidatiDi(u.text).map((c, i) => '[' + (i + 1) + '] ' + c).join('  ')).join('\n');
}
