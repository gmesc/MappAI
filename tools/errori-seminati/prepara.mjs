#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   I DUE CASI DELLA PROVA a errori messi apposta (packet 0140, 01/11/26).

   Dalle COPIE dei progetti in local-ai-data/errori-seminati/progetti/ (fatte
   con `cp -c`: il «MappAI - file» vero si legge soltanto) scrive, per ognuno,
   casi/<progetto>.json: le attività come le passa l'app al giudice, il
   manifesto che serve al contesto, il modello della fase «giudice» salvato
   nel progetto. Poi fa un giro a secco con un finto che approva tutto e
   stampa quante chiamate fa un giro e quanto pesa ogni richiesta.

   Uso: node tools/errori-seminati/prepara.mjs [--volpe-44]
     --volpe-44  la Volpe con le 44 attività del giro del 10/10 (in
                 `review.final.previous`), invece delle 27 approvate di oggi.

   La revisione si copia senza `final`: al primo controllo, nell'app, `final`
   non ha ancora un esito, e il giudice ne legge solo le decisioni approvate.
   ═══════════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { DATI, REPO, controlla, cortese, riferimento } from './giudice.mjs';

const C = createRequire(import.meta.url)(join(REPO, 'public/js/mappai-percorso-lettura-core.js'));
const json = f => JSON.parse(readFileSync(f, 'utf8'));
const conta = items => items.reduce((o, i) => (o[i.kind] = (o[i.kind] || 0) + 1, o), {});
const esci = m => { console.error('✗ ' + m); process.exit(1); };

function manifestoSnello(m) {
    const review = { ...m.review };
    delete review.final;
    return { config: { modelli: m.config.modelli }, review };
}

function volpe(quarantaquattro) {
    const dir = join(DATI, 'progetti', 'volpe'), m = json(join(dir, 'pipeline.json'));
    const bozza = json(join(dir, m.reading.sourcePath));
    const oggi = C.activitiesReviewDb(bozza).items;
    // le 27 di oggi sono quelle che il docente ha approvato: devono coincidere con `final.items`
    if (JSON.stringify(oggi) !== JSON.stringify(m.review.final.items)) esci('Volpe: le attività della bozza non coincidono con quelle approvate.');
    const prima = m.review.final.previous && m.review.final.previous.items;
    if (quarantaquattro && !(prima && prima.length === 44)) esci('Volpe: non trovo le 44 attività del 10/10 in review.final.previous.');
    return { progetto: 'volpe', flusso: 'percorso', modello: m.config.modelli.modelli.giudice,
        insieme: quarantaquattro ? '44 attività del giro del 10/10 (review.final.previous)' : '27 attività approvate dal docente (bozza di oggi)',
        items: quarantaquattro ? prima : oggi, manifest: manifestoSnello(m), bozza };
}

function svizzera() {
    const m = json(join(DATI, 'progetti', 'svizzera', 'pipeline.json'));
    if (m.review.final.stage !== 'done') esci('Svizzera: i materiali non risultano approvati.');
    return { progetto: 'svizzera', flusso: 'differenziazione', modello: m.config.modelli.modelli.giudice,
        insieme: m.review.final.items.length + ' attività approvate dal docente (review.final.items)',
        items: m.review.final.items, manifest: manifestoSnello(m) };
}

mkdirSync(join(DATI, 'casi'), { recursive: true });
for (const caso of [volpe(process.argv.includes('--volpe-44')), svizzera()]) {
    riferimento(caso);                                   // lancia se il contesto non si costruisce come nell'app
    writeFileSync(join(DATI, 'casi', caso.progetto + '.json'), JSON.stringify(caso));
    const { report, chiamate } = await controlla(caso, caso.items, { chat: cortese() });
    const pesi = chiamate.map(c => JSON.stringify(c.richiesta).length);
    console.log(caso.progetto + ': ' + caso.insieme + ' · ' + JSON.stringify(conta(caso.items)) + ' · giudice ' + caso.modello);
    console.log('  a secco: ' + chiamate.length + ' lotti (' + chiamate.map(c => c.ids.length).join('+') + '), richieste da ' +
        pesi.map(p => Math.round(p / 1000) + 'k').join(' / ') + ' caratteri, tetto ' + chiamate[0].tetto + ' token; controllate ' +
        report.coverage.checkedIds.length + '/' + caso.items.length + ' (' + report.checkStatus + ')');
}
