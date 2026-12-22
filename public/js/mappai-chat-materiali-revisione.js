/* Archivio docente della chat. Identità dell'esercizio, versione del testo,
   provenienza della generazione e fonti del controllo hanno cicli distinti. */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root, require('./mappai-docedit-core.js'), require('./mappai-material-review.js'));
    } else root.MappAIChatMaterialiRevisione = factory(root, root.MappAIDocEdit, root.MappAIMaterialReview);
}(typeof window !== 'undefined' ? window : globalThis, function (env, editor, g2) {
    'use strict';
    const MODEL = 'google/gemma-4-31B-it';
    const activeRuns = new Set();
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const copy = x => x === undefined ? null : JSON.parse(JSON.stringify(x));
    const tr = (key, fallback) => env.t ? env.t(key, fallback) : fallback;
    const string = x => typeof x === 'string' ? x : '';
    const keyOf = ref => JSON.stringify([ref.vaultPath, ref.projectId, ref.documentId]);
    const stale = () => new Error(tr('chm_review_stale', 'Il materiale è cambiato. Riapri la scheda per controllare la versione attuale.'));
    const guard = opts => { if (opts?.assertCurrent?.() === false) throw stale(); };

    function sectionEntries(doc) {
        if (doc.type !== 'summary') return doc.items.map(it => ({ it }));
        const entries = [];
        let headings = [];
        for (const it of doc.items) {
            if (/^h[2-4]$/.test(it.tag)) headings.push(it);
            else {
                entries.push({ it, headings });
                headings = [];
            }
        }
        if (headings.length) entries.push({ it: headings.at(-1), headings, orphan: true });
        return entries;
    }
    const identity = it => it.chatItemId || it.id;
    function materialOf(type, it, headings, orphan) {
        const id = it.chatItemId || it.id;
        if (!id || typeof id !== 'string') throw stale();
        if (type === 'summary') return { id, kind: 'synthesis', text: orphan ? '' : string(it.text),
            ...(headings?.length ? { sectionHeading: headings.map(h => string(h.text)).join('\n') } : {}) };
        if (type === 'open') {
            const n = editor.normOpenItem(it);
            const m = { id, kind: 'open', question: n.question, guide: n.guide };
            if (n.lines != null) m.lines = n.lines;
            const criteria = it.criteria ?? it.criteri;
            if (criteria != null) m.criteria = copy(criteria);
            if (it.angle) m.angle = it.angle;
            return m;
        }
        const n = editor.normItem(it);
        if (type === 'flashcards') return { id, kind: 'flashcard', question: n.question,
            answer: n.answer, explanation: n.explanation };
        if (type !== 'tf' && type !== 'mc') throw stale();
        const m = { id, kind: 'mc', question: n.question, options: n.options,
            correctIndex: Object.hasOwn(it, 'correctIndex') ? it.correctIndex : n.correctIndex, explanation: n.explanation };
        if (it.angle) m.angle = it.angle;
        return m;
    }
    function structural(type, title, material, qr) {
        const result = g2.validate([material], { chatMaterials: true });
        function add(field, problem) {
            result.ok = false;
            result.issues.push({ id: material.id + '-' + field, target: { kind: 'item', id: material.id, field },
                type: 'structure', problem, hasProposal: false, evidence: [] });
        }
        if (type === 'summary' && !string(title).trim()) add('title', tr('chm_review_no_title', 'Inserisci un titolo per la sintesi.'));
        if ((type === 'mc' && (material.options.length > 4 || qr && material.options.length !== 4)) ||
            (type === 'tf' && material.options.length !== 2))
            add('options', tr('chm_review_option_count', 'Il numero di alternative non corrisponde al formato.'));
        return result;
    }
    // L'ID identifica uno snapshot immutabile. Due allegati omonimi rimangono
    // distinti anche se hanno lo stesso contenuto e nessun ID esterno.
    function register(registry, list) {
        if (!Array.isArray(list)) throw new Error(tr('chm_review_bad_source', 'Inserisci una fonte con testo leggibile.'));
        const used = new Set(), ids = [];
        for (const input of list) {
            const text = string(input?.text), title = string(input?.title || input?.name);
            if (!text.trim()) throw new Error(tr('chm_review_bad_source', 'Inserisci una fonte con testo leggibile.'));
            const page = Number.isInteger(input.page) && input.page > 0 ? input.page : null;
            const key = string(input.docId || input.sourceKey || input.id);
            const latest = key && registry.findLast(s => s.key === key && (s.page || null) === page);
            // Il ripristino di un testo storico è una nuova revisione del file:
            // soltanto lo snapshot corrente può essere riutilizzato per identità.
            const matches = s => s.text === text && s.title === title;
            let source = key ? (latest && matches(latest) ? latest : null)
                : registry.find(s => !s.key && !used.has(s.id) && (s.page || null) === page && matches(s));
            if (!source) {
                const revision = latest ? latest.revision + 1 : 1;
                const id = 'src-chat-' + (registry.length + 1);
                source = { id, revision, docId: key || id, key, title, text, ...(page ? { page } : {}) };
                registry.push(source);
            }
            if (!used.has(source.id)) { used.add(source.id); ids.push(source.id); }
        }
        return ids;
    }
    function reset(row, sourceIds) {
        return { ...row, sourceIds, version: row.version + 1, status: 'unchecked',
            issues: [], coverage: null, reason: '', pendingRun: null, lastRun: null };
    }
    function decision(row, choice, issue, after) {
        const field = issue?.target.field || '$item', before = field === '$item' ? row.material : row.material[field];
        return { origin: 'teacher', choice, issueId: issue?.id || 'reviewed-' + row.id + '-' + row.version,
            version: row.version, sourceIds: row.sourceIds.slice(), at: new Date().toISOString(),
            target: { kind: 'item', id: row.id, field }, before: copy(before), after: copy(after),
            evidence: copy(issue?.evidence || []) };
    }
    function sync(previous, doc) {
        if (previous && (previous.projectId !== doc.projectId || previous.documentId !== doc.documentId)) throw stale();
        const registry = (previous?.sources || []).slice(), supplied = doc.sources !== undefined;
        const originalIds = supplied ? register(registry, doc.sources) : previous?.generationSourceIds || [];
        const byId = new Map((previous?.items || []).map(r => [r.id, r]));
        const seen = new Set();
        for (const it of doc.items) {
            const id = identity(it);
            if (typeof id !== 'string' || !id || seen.has(id)) throw stale();
            seen.add(id);
        }
        const items = sectionEntries(doc).map(({ it, headings, orphan }) => {
            const material = materialOf(doc.type, it, headings, orphan), id = material.id;
            const blockIds = headings && [...headings.map(identity), ...(orphan ? [] : [id])];
            const old = byId.get(id);
            let sourceIds = old?.sourceIds || originalIds;
            if (supplied && old && !same(originalIds, previous.generationSourceIds))
                sourceIds = [...new Set([...old.sourceIds.filter(s => !previous.generationSourceIds.includes(s)), ...originalIds])];
            const structure = structural(doc.type, doc.title, material, doc.qr);
            if (orphan) {
                const issue = structure.issues.find(i => i.target.field === 'text');
                if (issue) issue.problem = tr('chm_review_section_body', 'Dopo il sottotitolo manca il testo della sezione.');
            }
            if (old && same(material, old.material) && same(sourceIds, old.sourceIds) && same(structure, old.structure) &&
                same(old.blockIds, blockIds)) return old;
            const decisions = (old?.decisions || []).slice();
            if (old) for (const issue of old.issues) {
                const f = issue.target.field;
                const after = f === '$item' ? material : material[f];
                if (f !== '$item' && !same(old.material[f], after) &&
                    !decisions.some(d => d.version === old.version && d.issueId === issue.id && d.choice === 'accept'))
                    decisions.push(decision(old, 'manual', issue, after));
            }
            return reset({ id, material, ...(blockIds ? { blockIds } : {}), version: old?.version || 0, structure, decisions }, sourceIds);
        });
        const activeIds = new Set(items.map(row => row.id));
        const archivedDecisions = (previous?.archivedDecisions || []).concat(
            [...byId.values()].filter(row => !activeIds.has(row.id)).flatMap(row => row.decisions));
        return { projectId: doc.projectId, documentId: doc.documentId, title: doc.title, type: doc.type,
            origin: previous?.origin || (supplied ? (originalIds.length ? 'sources' : 'none') : 'unknown'),
            initialReviewRequested: previous?.initialReviewRequested === true,
            generationSourceIds: originalIds, sources: registry, items, archivedDecisions, runs: previous?.runs || [] };
    }
    function recordDecision(state, itemId, action) {
        const row = state.items.find(r => r.id === itemId);
        if (!row || row.version !== action.version || !['accept', 'keep', 'reviewed'].includes(action.choice)) throw stale();
        const issue = row.issues.find(i => i.id === action.issueId);
        if (action.choice !== 'reviewed' && !issue || action.choice === 'accept' && !issue?.hasProposal) throw stale();
        const f = issue?.target.field || '$item', before = f === '$item' ? row.material : row.material[f];
        if (issue && !same(before, issue.before)) throw stale();
        if (row.decisions.some(d => d.version === row.version && d.issueId === (issue?.id || 'reviewed-' + row.id + '-' + row.version) &&
            d.choice === action.choice)) return state;
        const entry = decision(row, action.choice, issue, action.choice === 'accept' ? issue.after : before);
        const interrupted = row.pendingRun && action.choice !== 'reviewed'
            ? { pendingRun: null, status: row.coverage?.checked ? 'checked' : 'unchecked' } : {};
        return { ...state, items: state.items.map(r => r === row ? { ...r, ...interrupted, decisions: [...r.decisions, entry] } : r) };
    }
    function applyToDocument(state, itemId, issueId, version, doc) {
        const next = recordDecision(state, itemId, { choice: 'accept', issueId, version });
        const row = next.items.find(r => r.id === itemId), issue = row.issues.find(i => i.id === issueId);
        const index = doc.items.findIndex(i => i.chatItemId === itemId);
        const entry = sectionEntries(doc).find(({ it }) => identity(it) === itemId);
        if (index < 0 || !entry || !same(materialOf(doc.type, entry.it, entry.headings, entry.orphan), row.material) ||
            doc.type !== state.type || entry.orphan) throw stale();
        const items = doc.items.slice(), item = items[index], field = issue.target.field;
        if (field === '$item' && issue.after === null) {
            if (items.length === 1) throw new Error(tr('chm_review_last_item', 'Il documento deve contenere almeno un elemento.'));
            items.splice(index, 1);
        } else {
            const m = { ...row.material, [field]: copy(issue.after) };
            let updated;
            if (doc.type === 'summary') updated = { ...item, text: m.text };
            else if (doc.type === 'open') {
                updated = { ...item, [field]: copy(issue.after) };
                if (field === 'criteria' && Object.hasOwn(item, 'criteri')) updated.criteri = copy(issue.after);
            } else {
                const flash = doc.type === 'flashcards', shape = editor.shapeOfItems([item]);
                const fields = { question: m.question, answer: m.answer, options: m.options,
                    correctIndex: m.correctIndex, explanation: m.explanation };
                updated = { ...item, ...editor.denormItem(fields, flash ? 'flashcards' : 'quiz', shape) };
                // Anche i set già normalizzati possono arrivare dall'editor.
                for (const name of ['question', 'answer', 'correctIndex', 'options']) {
                    if (Object.hasOwn(item, name) && Object.hasOwn(m, name)) updated[name] = copy(m[name]);
                }
            }
            if (!same(materialOf(doc.type, updated, entry.headings), m) || !structural(doc.type, doc.title, m, doc.qr).ok) throw stale();
            items[index] = updated;
        }
        return { state: next, document: { ...doc, items } };
    }
    function setup() {
        const state = typeof appState !== 'undefined' ? appState : (env.appState || {});
        const profile = env.MappAIModelli?.acceso() ? env.MappAIModelli.profiloSetup() : null;
        if ((profile?.provider || state.aiProvider) !== 'infomaniak')
            throw new Error(tr('chm_review_provider', 'Per controllare la fonte con Gemma, seleziona Infomaniak nel Setup AI.'));
        if (profile && profile.modelli?.giudice !== MODEL)
            throw new Error(tr('chm_review_model_setup', 'Assegna Gemma 4 31B alla fase Giudice nel Setup AI.'));
        const key = env.getProviderKey?.('infomaniak');
        if (!string(key).trim()) throw new Error(tr('chm_review_no_key', 'Manca la chiave Infomaniak nel Setup AI.'));
        const productId = string(env.document?.getElementById('infomaniak-product-id')?.value ||
            state.infomaniakProductId || env.localStorage?.getItem('infomaniak_product_id')).trim();
        if (!productId) throw new Error(tr('chm_review_no_product', 'Manca il Product ID di Infomaniak nel Setup AI.'));
        if (typeof env.fetchModelAPI !== 'function' || !env.InfomaniakBridge?.translatePayload)
            throw new Error(tr('chm_review_no_gateway', 'Il collegamento al giudice Infomaniak non è disponibile.'));
        return { key, productId };
    }
    function announce(ref) {
        if (typeof env.CustomEvent === 'function') env.dispatchEvent?.(new env.CustomEvent('mappai-chat-review-changed', { detail: ref }));
    }
    function change(ref, fn, opts) {
        return env.MappAIChatMaterialiVault.updateReview(ref, current => {
            guard(opts);
            if (!current || current.projectId !== ref.projectId || current.documentId !== ref.documentId) throw stale();
            return fn(current);
        });
    }
    const uid = () => env.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    function reasonOf(error) {
        return error?.message || tr('chm_review_service_error', 'Il controllo non è riuscito. Puoi riprovare.');
    }
    function serviceError(error) {
        // L'IPC può perdere lo status e conservare nel messaggio l'intero
        // corpo HTTP. Persistiamo solo la categoria ed eventualmente il codice.
        const message = string(error?.message);
        const code = Number(error?.status || /(?:Infomaniak Error \(|HTTP\s+|status code\s+)([45]\d{2})/i.exec(message)?.[1]);
        let text = tr('chm_review_service_error', 'Il controllo non è riuscito. Puoi riprovare.');
        if (code === 401 || code === 403) text = tr('chm_review_denied', 'Infomaniak ha rifiutato l’accesso. Verifica le credenziali nel Setup AI.');
        else if (code === 429) text = tr('chm_review_rate', 'Infomaniak ha raggiunto il limite di richieste. Riprova fra poco.');
        else if (/timeout|timed? ?out|stream fermo|nessun dato|tempo.*scadut|silenzio/i.test(message))
            text = tr('chm_review_timeout', 'Infomaniak non ha risposto entro il tempo disponibile.');
        else if (/ENOTFOUND|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ECONNRESET|network error/i.test(message))
            text = tr('chm_review_network', 'Non è stato possibile raggiungere Infomaniak.');
        return new Error(text + (Number.isInteger(code) && code >= 400 && code <= 599 ? ' (HTTP ' + code + ')' : ''));
    }
    async function judge(ref, group, sources, title, runId, opts) {
        const started = Date.now(), calls = [];
        const context = { provider: 'infomaniak', model: MODEL, phase: 'giudice', runId,
            vaultPath: ref.vaultPath, projectId: ref.projectId, project: title || ref.projectId };
        let report, reason = '', invalidReceipt = false;
        const fits = p => JSON.stringify(env.InfomaniakBridge.translatePayload(copy(p), MODEL)).length <= 60000;
        try {
            guard(opts);
            setup();
            const giro = { fase: () => ({ provider: context.provider, model: MODEL, phase: 'giudice' }),
                async chat(phase, payload) {
                    guard(opts);
                    if (phase !== 'giudice') throw stale();
                    const { key, productId } = setup();
                    if (!fits(payload)) throw new Error(tr('chm_review_too_large', 'La richiesta supera il limite operativo di 60.000 caratteri.'));
                    const call = { phase, requestedModel: MODEL, actualModel: null, durationMs: null, usage: null, status: 'error' };
                    calls.push(call);
                    const time = Date.now();
                    let response;
                    try {
                        try { response = await env.fetchModelAPI(payload, key, { ...context, productId }); }
                        catch (error) { throw serviceError(error); }
                        const receipt = response?._mappaiAI, u = response?.usageMetadata;
                        call.actualModel = typeof receipt?.actualModel === 'string' ? receipt.actualModel : null;
                        if (u) call.usage = Object.fromEntries(['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount', 'thoughtsTokenCount']
                            .filter(k => Number.isFinite(u[k]) && u[k] >= 0).map(k => [k, u[k]]));
                        if (call.actualModel !== MODEL || receipt?.provider !== 'infomaniak' || receipt.phase !== phase ||
                            receipt.requestedModel !== MODEL || receipt.runId !== runId || receipt.projectId !== ref.projectId ||
                            receipt.vaultPath !== ref.vaultPath) {
                            invalidReceipt = true;
                            throw new Error(tr('chm_review_wrong_receipt', 'La risposta non conferma Gemma e il progetto richiesto.'));
                        }
                        guard(opts); call.status = 'returned';
                        return response;
                    } finally { call.durationMs = Date.now() - time; }
                } };
            const material = { material: 'Fonti originali allegate al materiale chat.',
                sourcesArr: sources.map(({ id, title, text, page }) => ({ id, docId: id, title, text, ...(page ? { page } : {}) })) };
            const decisions = group.flatMap(r => r.decisions.filter(d =>
                same(d.sourceIds, r.sourceIds) && (d.version === r.version || d.choice === 'accept' || d.choice === 'manual') &&
                (d.choice !== 'reviewed' && same(d.after, d.target.field === '$item' ? r.material : r.material[d.target.field]))));
            report = await g2.check(group.map(r => r.material), { chatMaterials: true, chatDecisions: decisions,
                material, giro, fitsRequest: fits, assertCurrent: () => guard(opts) });
            if (invalidReceipt) {
                report = null; reason = tr('chm_review_wrong_receipt', 'La risposta non conferma Gemma e il progetto richiesto.');
            }
        } catch (error) { reason = reasonOf(error); }
        return { report, reason, run: { id: runId, itemIds: group.map(r => r.id), sourceIds: group[0].sourceIds,
            versions: Object.fromEntries(group.map(r => [r.id, r.version])), requestedModel: MODEL,
            startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, calls } };
    }
    function resultFor(row, result) {
        const { report, reason, run } = result, c = report?.coverage;
        const checked = c?.checkedIds.includes(row.id) === true;
        const issues = (report?.issues || []).filter(i => i.target?.id === row.id && i.type !== 'structure')
            .map(i => i.citationAdditions?.length ? { ...i, hasProposal: false, after: null } : i);
        return { ...row, pendingRun: null, lastRun: run.id, status: checked ? 'checked' : 'incomplete',
            // Le sezioni di testo della chat non hanno il registro dei richiami
            // stampabili della mappa. La prova rimane consultabile nel Banco.
            issues,
            reason: checked ? '' : reason || c?.skipped.find(s => s.id === row.id)?.reason || report?.reason ||
                tr('chm_review_no_result', 'Il giudice non ha completato il controllo.'),
            coverage: c ? { checked, claims: c.claims.filter(s => s.itemId === row.id),
                mcOptions: c.mcOptions.find(s => s.id === row.id) || null } : null };
    }
    function isRunning(ref, runId) { return activeRuns.has(keyOf(ref) + runId); }
    async function check(ref, itemId, opts) {
        guard(opts);
        let jobs = [];
        try {
            const snapshot = await change(ref, state => {
                const groups = new Map();
                if (itemId && !state.items.some(r => r.id === itemId)) throw stale();
                const items = state.items.map(r => {
                    if ((itemId ? itemId !== r.id : r.status !== 'unchecked') || !r.structure.ok || !r.sourceIds.length ||
                        (r.pendingRun && isRunning(ref, r.pendingRun))) return r;
                    if (opts?.version !== undefined && r.version !== opts.version) throw stale();
                    const k = JSON.stringify(r.sourceIds);
                    if (!groups.has(k)) {
                        const id = uid(); activeRuns.add(keyOf(ref) + id);
                        const job = { id, rows: [], sourceIds: r.sourceIds };
                        groups.set(k, job); jobs.push(job);
                    }
                    const job = groups.get(k); job.rows.push(r);
                    return { ...r, status: 'pending', pendingRun: job.id, reason: '' };
                });
                return jobs.length ? { ...state, items } : state;
            }, opts);
            if (!jobs.length) return snapshot;
            announce(ref);
            for (const job of jobs) {
                const sources = snapshot.sources.filter(s => job.sourceIds.includes(s.id));
                const result = await judge(ref, job.rows, sources, snapshot.title, job.id, opts);
                // Una risposta che arriva a progetto chiuso è scartata; la scheda
                // lasciata in sospeso torna ricontrollabile anche dopo un riavvio.
                guard(opts);
                await change(ref, state => ({ ...state, runs: [...state.runs, result.run],
                    items: state.items.map(row => row.pendingRun === job.id ? resultFor(row, result) : row) }), opts);
                announce(ref);
            }
            return await env.MappAIChatMaterialiVault.readReview(ref);
        } finally { jobs.forEach(job => activeRuns.delete(keyOf(ref) + job.id)); announce(ref); }
    }
    async function attach(ref, itemId, list, opts) {
        let added = false;
        const state = await change(ref, current => {
            const target = current.items.find(row => row.id === itemId);
            if (!target || (opts?.version !== undefined && target.version !== opts.version)) throw stale();
            if (!list?.length) throw new Error(tr('chm_review_bad_source', 'Inserisci una fonte con testo leggibile.'));
            const sources = current.sources.slice(), supplied = register(sources, list);
            const items = current.items.map(row => {
                const ids = row.sourceIds.map(id => {
                    const prev = sources.find(s => s.id === id);
                    if (!prev?.key) return id;
                    // Una nuova versione identificata esplicitamente invalida
                    // tutti i risultati che usavano la stessa pagina.
                    return supplied.find(sid => sources.some(s => s.id === sid && s.key === prev.key &&
                        s.page === prev.page && s.revision > prev.revision)) || id;
                });
                const unique = [...new Set(row === target ? [...ids, ...supplied] : ids)];
                if (same(unique, row.sourceIds)) return row;
                if (row === target) added = true;
                return reset(row, unique);
            });
            return { ...current, items, sources };
        }, opts);
        if (!added) return state;
        announce(ref);
        const version = state.items.find(r => r.id === itemId).version;
        return check(ref, itemId, { ...opts, version });
    }
    async function decide(ref, itemId, action, opts) {
        if (action.choice === 'accept') throw new Error(tr('chm_review_save_first', 'Applica la proposta al documento prima di registrarla.'));
        const result = await change(ref, state => recordDecision(state, itemId, action), opts);
        announce(ref); return result;
    }
    return { sync, applyToDocument, recordDecision, start: (ref, opts) => check(ref, null, opts),
        retry: (ref, itemId, opts) => check(ref, itemId, opts), attach, decide, isRunning };
}));
