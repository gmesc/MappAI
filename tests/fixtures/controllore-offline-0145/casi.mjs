// Dati inventati e dipendenze di prova. Nessuna logica del consumatore o fonte privata.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { creaFixture, MODELLI } from '../router-adapter-0142/casi.mjs';
import { payloadPer, involucroSintetico, creaStreamSintetico } from '../router-adapter-0142/stream.mjs';
import { PROFILO_RIGOROSO } from '../../../tools/prova-per-costruzione/adapters/metadati-infomaniak.mjs';
export { MODELLI };
export const sha = x => createHash('sha256').update(x).digest('hex');
export function creaCaso(modello = MODELLI[0], indice = 0, cambia = () => {}, cambiaRaw = x => x) {
    const f = creaFixture()[indice], contesto = { modello, ...f.contesto }, payload = payloadPer(contesto);
    payload.systemInstruction = { parts: [{ text: 'Sistema: uno.' }, { text: ' Due.' }] };
    payload.contents = [{ role: 'user', parts: [{ text: 'Richiesta: uno.' }, { text: ' Due.' }] },
        { role: 'model', parts: [{ text: 'Risposta precedente.' }] }, { role: 'user', parts: [{ text: 'Verifica.' }] }];
    const body = involucroSintetico(modello, f.testo); cambia(body);
    const stream = creaStreamSintetico(body, { misureByte: [4096], ampiezzaTesto: 101 });
    const raw = cambiaRaw(stream.raw), chunks = raw === stream.raw ? stream.pezzi : [Buffer.from(raw)];
    const identita = { provider: 'infomaniak', model: modello, fase: 'giudice' };
    return { versione: 'caso-controllore-offline@1', id: 'sintetico', origine: 'sintetica', identita,
        richiesta: { ...identita, payload, opzioniPonte: {}, dati: null }, contesto, profilo: PROFILO_RIGOROSO,
        risposta: { status: 200, chunks: chunks.map(b => Buffer.from(b).toString('base64')), provenienza: null },
        simulazione: { tettoCHF: 2, massimoCHF: 1, prezzoInputCHFPerMilione: 1, prezzoOutputCHFPerMilione: 2,
            listino: { valuta: 'CHF', versione: 'test-0145@1', data: '2026-11-09',
                convenzione: 'SIMULAZIONE: prezzi inventati; nessuna tariffa o spesa reale' } } };
}
export const anomalie = [
    ['usage assente', b => { delete b.usage; }, x => x, 'completo', true],
    ['usage incoerente', b => { b.usage.total_tokens = 99; }, x => x, 'completo', true],
    ['length', b => { b.choices[0].finish_reason = 'length'; }, x => x, 'non_disponibile', false],
    ['finish assente', b => { delete b.choices[0].finish_reason; }, x => x, 'non_disponibile', true],
    ['rifiuto', b => { b.choices[0].message.refusal = 'Rifiuto sintetico.'; }, x => x, 'non_disponibile', false],
    ['refusal non osservato', b => { delete b.choices[0].message.refusal; }, x => x, 'non_disponibile', false],
    ['DONE assente', () => {}, x => x.replace('data: [DONE]\r\n\r\n', ''), 'non_disponibile', true],
    ['EOF dopo evento incompleto', () => {}, x => x.slice(0, -2), 'non_disponibile', true],
    ['evento estraneo dopo DONE', () => {}, x => x + 'data: {}\n\n', 'non_disponibile', true]
];
export function fotografia(dir) {
    return Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map(e => {
        const file = path.join(e.parentPath, e.name), st = fs.lstatSync(file);
        return [path.relative(dir, file), { mtime: st.mtimeMs, sha: e.isFile() ? sha(fs.readFileSync(file)) : null }];
    }));
}
// Guasti sul disco dichiarati nei test; i file della cassa continuano a usare il modulo 0141 vero.
export function discoFinto(fallisci = () => false, { brevi = false } = {}) {
    const fds = new Map(), eventi = [];
    return new Proxy(fs, { get(target, key) {
        if (typeof target[key] !== 'function') return target[key];
        return (...args) => {
            const file = key === 'writeSync' || key === 'fsyncSync' ? fds.get(args[0])
                : key === 'linkSync' || key === 'renameSync' ? args[1] : args[0];
            const evento = { operazione: key, file: typeof file === 'string' ? file : null };
            eventi.push(evento);
            if (fallisci(evento, eventi)) throw Object.assign(new Error('Guasto sintetico'), { code: 'EIO' });
            if (brevi && key === 'writeSync') args[3] = Math.min(args[3], 7);
            const risultato = target[key](...args);
            if (key === 'openSync') fds.set(risultato, args[0]);
            if (key === 'closeSync') fds.delete(args[0]);
            return risultato;
        };
    } });
}
