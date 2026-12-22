/*
 * unita.mjs — le frasi numerate dell'unità di lavoro (piano §0, §2.2 punto 1).
 * -------------------------------------------------------------------------
 * NESSUNA terza segmentazione: le unità sono quelle della base delle evidenze dell'ADR 0002
 * (decisione E): i record di `MappAILocalSearchCore.snapshot`, spezzati in frasi da `lexical`
 * (soglie minSentenceWords 1, maxSentenceChars 500000) e raccolti da `costruisciPacchetto`
 * di `mappai-evidence-core.js`, con l'id `ev-<16 hex>-<n>` di `idUnita`. I core veri dell'app
 * si caricano con `require` (sono UMD). Il numero `s<n>` è un alias per il prompt.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'js');
export const LS = require(path.join(JS, 'mappai-local-search-core.js'));
export const EC = require(path.join(JS, 'mappai-evidence-core.js'));
export const A = require(path.join(JS, 'mappai-anchor-core.js'));
export const RC = require(path.join(JS, 'mappai-review-core.js'));
export const PC = require(path.join(JS, 'mappai-pipeline-core.js'));

/* Le soglie con cui `lexical` spezza (mappai-local-search-core.js:85): la base conta così. */
export const SOGLIE_BASE = Object.freeze({ minSentenceWords: 1, maxSentenceChars: 500000 });
/* Il massimo di `lexical` è 20 (mappai-local-search-core.js:87, `cercaBM25` con `max: 20`): un ramo non
   supera mai 20 unità; per alzarlo serve un `max` passante in evidence-core, fuori perimetro. L'unità
   «intera» (una fonte senza mappa) non ha tetto. */
export const TETTO = Object.freeze({ unita: 20, caratteri: 12000 });

/* Lo stesso hash di `idUnita` (mappai-evidence-core.js:86-89): dipende SOLO da fonte, pagina e
   testo. È una COPIA (evidence-core non lo esporta, `:441`): il test «gli id coincidono con quelli
   del pacchetto» la tiene allineata; nel packet della via B si esporta da evidence-core e si richiama. */
export function idUnita(sourceId, page, text) {
    const h = RC.revision({ items: [{ id: 'ev', value: [sourceId, page, text] }] }, []);
    return 'ev-' + String(h).slice(3);
}

/* Una fonte: { sourceId, title, pages: [{ n, text }] }. I record sono quelli della base. */
export function recordsDaFonte(fonte) {
    const f = fonte || {};
    const sorgente = { sourceId: f.sourceId || 'fonte', title: f.title || 'Documento', pages: (f.pages || []).map(p => ({ n: Number(p.n || 0), text: String(p.text || '') })) };
    return LS.snapshot({ sources: [sorgente] }).records.filter(r => r.origin === 'original');
}

/* Tutte le frasi della fonte (l'unità di lavoro di un progetto senza mappa, come la Volpe):
   le stesse frasi e gli stessi id del pacchetto, senza passare da una query. */
export function unitaIntere(fonte) {
    const records = recordsDaFonte(fonte);
    const frasi = A.frasiDaPagine(records.map((r, i) => ({ n: i + 1, text: r.text })), SOGLIE_BASE);
    return frasi.map(f => {
        const r = records[f.page - 1];
        const text = String(f.text).trim();
        return { id: idUnita(r.sourceId, r.page, text), text, page: r.page, sourceId: r.sourceId, title: r.title };
    });
}

/* Le unità di un ramo: il pacchetto della base con la query del ramo (etichette) e il tetto
   proprio della via B (40 unità, 12.000 caratteri). */
export function unitaPerQuery(fonte, query, tetto) {
    const records = recordsDaFonte(fonte);
    const p = EC.costruisciPacchetto({ records, query: String(query || ''), tetto: Object.assign({}, TETTO, tetto || {}) });
    return p.unita.map(u => ({ id: u.id, text: u.text, page: u.page, sourceId: u.sourceId, title: u.title, genere: u.genere, punteggio: u.punteggio }));
}

/* Il numero è l'alias per il prompt: s1 … sN nell'ordine dato. */
export function numera(unita) {
    return (unita || []).map((u, i) => Object.assign({}, u, { n: i + 1 }));
}
export const perNumero = (unita, n) => (unita || []).find(u => u.n === Number(n)) || null;

/* Il blocco che il modello legge: una riga per frase, «s3 (p. 2) testo». Pagina 0 = fonte senza pagine. */
export function blocco(unita) {
    return (unita || []).map(u => 's' + u.n + (u.page ? ' (p. ' + u.page + ')' : '') + ' ' + u.text).join('\n');
}
