// Eventi e confini dei chunk inventati per le prove: NON registrazioni SSE del provider.
import { creaContratto } from '../../../tools/prova-per-costruzione/adapters/contratto-giudice.mjs';

export const ORIGINE_STREAM = 'stream-sintetico-non-registrato-dal-provider';

export function payloadPer(contesto) {
    return {
        contents: [{ role: 'user', parts: [{ text: 'Fixture offline; non è un prompt di prodotto.' }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 512,
            responseMimeType: 'application/json', responseSchema: creaContratto(contesto).schema }
    };
}

export function involucroSintetico(modello, testo) {
    return { model: modello,
        choices: [{ index: 0, message: { role: 'assistant', content: testo,
            refusal: null, function_call: null,
            reasoning: 'Ragionamento sintetico separato dal testo finale: è una prova 🧪.' },
            finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } };
}

export function dividiByte(bytes, misure = [1, 2, 5, 17, 64, 127, 511]) {
    if (!(bytes instanceof Uint8Array) || !Array.isArray(misure) || !misure.length ||
        misure.some(n => !Number.isSafeInteger(n) || n < 1)) throw new TypeError('Frammentazione sintetica non valida');
    const pezzi = [];
    let posizione = 0, indice = 0;
    while (posizione < bytes.length) {
        const lunghezza = misure[indice++ % misure.length];
        pezzi.push(bytes.slice(posizione, posizione + lunghezza));
        posizione += lunghezza;
    }
    return pezzi;
}

/** Copia il contenuto HTTP in eventi inventati, senza pretendere di ricostruire lo stream originale. */
export function creaStreamSintetico(involucro, { terminatore = '\r\n', ampiezzaTesto = 31,
    misureByte, multilinea = false } = {}) {
    if (!['\n', '\r', '\r\n'].includes(terminatore) ||
        !Number.isSafeInteger(ampiezzaTesto) || ampiezzaTesto < 1) throw new TypeError('Opzioni SSE sintetiche non valide');
    const choice = involucro.choices[0], message = choice.message;
    const identita = { id: 'fixture-stream-sintetico', object: 'chat.completion.chunk', model: involucro.model };
    const eventi = [];
    const evento = dato => {
        const json = JSON.stringify(dato, null, multilinea ? 2 : undefined);
        eventi.push(json.split('\n').map(riga => 'data: ' + riga).join(terminatore) + terminatore + terminatore);
    };
    const deltaIniziale = {};
    for (const campo of ['role', 'refusal', 'function_call', 'tool_calls', 'reasoning', 'audio', 'annotations'])
        if (Object.hasOwn(message, campo)) deltaIniziale[campo] = message[campo];
    evento({ ...identita, choices: [{ index: choice.index, delta: deltaIniziale, finish_reason: null }] });
    // Array.from mantiene insieme i code point nel testo del JSON; dividiByte spezza invece
    // liberamente i byte UTF-8, incluso l'interno dei caratteri accentati e delle emoji.
    const caratteri = Array.from(message.content);
    for (let i = 0; i < caratteri.length; i += ampiezzaTesto)
        evento({ ...identita, choices: [{ index: choice.index,
            delta: { content: caratteri.slice(i, i + ampiezzaTesto).join('') }, finish_reason: null }] });
    evento({ ...identita, choices: [{ index: choice.index, delta: {}, finish_reason: choice.finish_reason }] });
    if (Object.hasOwn(involucro, 'usage')) evento({ ...identita, choices: [], usage: involucro.usage });
    eventi.push('data: [DONE]' + terminatore + terminatore);
    const raw = ': fixture SSE inventata' + terminatore + terminatore + eventi.join('');
    const bytes = new TextEncoder().encode(raw);
    return { origine: ORIGINE_STREAM, raw, bytes, pezzi: dividiByte(bytes, misureByte) };
}

export async function* corpoFinto(pezzi) {
    for (const pezzo of pezzi) yield pezzo.slice();
}
