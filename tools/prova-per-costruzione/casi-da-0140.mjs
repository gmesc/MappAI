#!/usr/bin/env node
/*
 * casi-da-0140.mjs — da una copia dello 0140 a un caso per genera.mjs (SOLO LETTURA delle copie).
 * ---------------------------------------------------------------------------------------------
 *   node tools/prova-per-costruzione/casi-da-0140.mjs --volpe <bozza.json> --out casi/volpe.json
 *   node tools/prova-per-costruzione/casi-da-0140.mjs --svizzera <pipeline.json> [--rami rami.json] --out casi/svizzera.json
 *
 * La Volpe (percorso di lettura) ha le pagine in `bozza.source.provenance.pages` e nessun ramo:
 * unità di lavoro «intera». La Svizzera ha le pagine in `manifest.review.sources[0].pages`; i rami
 * (i nodi di livello 1) si passano con --rami: [{ "label": "…", "query": "…" }], perché la forma
 * della mappa nelle copie non è stata letta da qui (piano §1.3). Mai `sourceEntries` (doppia le frasi).
 * Il testo delle copie non va in git: `casi/` sta in local-ai-data/.
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = (argv, k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const pagine = p => (p || []).map((x, i) => ({ n: Number(x.n || x.page || i + 1), text: String(x.text || x.content || '') })).filter(x => x.text.trim());

export function casoVolpe(bozza) {
    const b = bozza.bozza || bozza;
    const prov = b.source && b.source.provenance;
    if (!prov || !Array.isArray(prov.pages)) throw new Error('bozza senza source.provenance.pages');
    return { sourceId: b.source.sourceId || prov.sourceId || prov.pdfHash || 'volpe', title: prov.name || prov.title || b.source.title || 'La Volpe', pages: pagine(prov.pages), unita: 'intera' };
}
export function casoSvizzera(pipeline, rami) {
    const m = pipeline.manifest || pipeline;
    const s = m.review && Array.isArray(m.review.sources) && m.review.sources[0];
    if (!s || !Array.isArray(s.pages)) throw new Error('pipeline senza review.sources[0].pages');
    return { sourceId: s.sourceId || s.pdfHash || 'svizzera', title: s.nome || s.title || 'La Svizzera', pages: pagine(s.pages),
        unita: rami && rami.length ? { rami: rami.map(r => ({ label: r.label, query: r.query || r.label })) } : 'intera' };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
    const argv = process.argv.slice(2), out = arg(argv, '--out');
    if (!out) { console.error('serve --out'); process.exit(1); }
    const leggi = f => JSON.parse(fs.readFileSync(f, 'utf8'));
    const caso = arg(argv, '--volpe') ? casoVolpe(leggi(arg(argv, '--volpe')))
        : casoSvizzera(leggi(arg(argv, '--svizzera')), arg(argv, '--rami') ? leggi(arg(argv, '--rami')) : null);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(caso, null, 2));
    console.log('scritto ' + out + ': ' + caso.pages.length + ' pagine, ' + caso.pages.reduce((n, p) => n + p.text.length, 0) + ' caratteri, unità ' + (caso.unita === 'intera' ? 'intera' : caso.unita.rami.length + ' rami'));
}
