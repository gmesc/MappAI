/* Consegne del docente, riutilizzabili anche in un altro progetto. */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.MappAIChatMaterialiRichieste = factory();
}(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';
    const storageKey = 'mappai_chat_richieste_v1';
    const formats = ['mc', 'tf', 'flashcards', 'open', 'summary'];
    const topic = '{argomento}';
    const presets = [
        { id: 'summary', name: 'Sintesi breve', type: 'summary', template: 'Scrivi una sintesi breve su {argomento} in tre paragrafi.',
            en: ['Short summary', 'Write a short summary on {argomento} in three paragraphs.'] },
        { id: 'angles', name: 'Domande aperte per angolo', type: 'open', template: 'Su {argomento}, prepara sei domande aperte: due di causa, due di confronto e due di applicazione.',
            en: ['Open questions by angle', 'On {argomento}, prepare six open questions: two cause, two comparison and two application.'] },
        { id: 'qr', name: 'Quiz con cartoncini QR', type: 'mc', qr: true,
            template: 'Prepara un quiz su {argomento}. Per ogni domanda scrivi quattro alternative distinte, elencate A, B, C e D, con una sola risposta corretta. Conserva la soluzione per il docente.',
            en: ['Quiz with QR cards', 'Prepare a quiz on {argomento}. Give four distinct options A, B, C and D for each question, with one correct answer. Keep the solution for the teacher.'] }
    ];
    function quick(language) {
        return presets.map(({ en, ...preset }) => /^en/i.test(language) ? { ...preset, name: en[0], template: en[1] } : { ...preset });
    }
    function topicTemplate(draft, subject) {
        const old = subject?.trim();
        if (!old) return null;
        const literal = old.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        const whole = new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])' + literal + '(?![\\p{L}\\p{M}\\p{N}_])', 'gu');
        const template = draft.replace(whole, () => topic);
        return template !== draft ? template : null;
    }
    function prepare({ name, draft, subject, type, plan = {} }) {
        if (!name?.trim() || !formats.includes(type)) throw new Error('Indica un nome e un formato per la richiesta.');
        let template = draft?.trim() || '';
        if (!template.includes(topic)) {
            template = topicTemplate(template, subject);
            if (!template) throw new Error('Indica le parole esatte da sostituire come argomento.');
        }
        return { name: name.trim(), type, template, count: plan.count || null, angles: { ...plan.angles }, qr: !!plan.qr };
    }
    function list(storage) {
        const raw = storage.getItem(storageKey);
        if (!raw) return [];
        const entries = JSON.parse(raw);
        if (!Array.isArray(entries)) throw new Error('Le richieste salvate non sono leggibili.');
        return entries.filter(item => typeof item?.name === 'string' && typeof item.template === 'string' &&
            item.template.includes(topic) && formats.includes(item.type));
    }
    function save(storage, record) {
        const entries = list(storage);
        const index = entries.findIndex(entry => entry.name === record.name);
        if (index >= 0) entries[index] = record;
        else entries.push(record);
        storage.setItem(storageKey, JSON.stringify(entries));
        return record;
    }
    function fill(record, subject) {
        return record.template.split(topic).join(subject?.trim() || topic);
    }
    const commands = { summary: 'sintesi', angles: 'angoli', qr: 'cartoncini' };
    function library(storage, kind, language) {
        const en = /^en/i.test(language);
        const personal = kind === 'personal';
        const key = personal ? storageKey : 'mappai_chat_preset_v1_' + (en ? 'en' : 'it');
        const revision = storage.getItem(key);
        const records = personal ? list(storage) : revision === null || revision === undefined
            ? quick(language).map(p => ({ ...p, command: en ? p.id : commands[p.id] }))
            : JSON.parse(revision);
        if (!Array.isArray(records)) throw new Error('Archivio dei prompt illeggibile.');
        function commit(entries) {
            if (storage.getItem(key) !== revision) throw new Error(en ? 'Prompts changed. Reopen the window.' : 'I prompt sono cambiati. Riapri la finestra.');
            const names = new Set(), shortcuts = new Set();
            for (const r of entries) {
                const name = r.name.trim().toLowerCase();
                if (!name || names.has(name)) throw new Error(en ? 'Each prompt needs a unique name.' : 'Ogni prompt deve avere un nome diverso.');
                if (!formats.includes(r.type) || !r.template.includes(topic)) throw new Error(en ? 'Include {argomento} in each prompt.' : 'Inserisci {argomento} nel testo di ogni prompt.');
                if (!personal && (!/^[a-z0-9][a-z0-9-]*$/.test(r.command) || shortcuts.has(r.command))) {
                    throw new Error(en ? 'Use a unique slash command with letters, numbers or hyphens.' : 'Usa un comando univoco con lettere minuscole, numeri o trattini.');
                }
                names.add(name); shortcuts.add(r.command);
            }
            storage.setItem(key, JSON.stringify(entries));
        }
        return { records, commit };
    }
    return Object.freeze({ quick, prepare, list, save, fill, topic, topicTemplate, library, formats });
}));
