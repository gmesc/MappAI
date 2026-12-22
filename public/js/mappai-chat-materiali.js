/* Chat docente di CREA. La conversazione possiede la destinazione anche prima
   che esista una cartella. Il vault aperto sul canvas può essere di un'altra classe. */
(function (w) {
    'use strict';
    let host = null, view = null, lastProject = 0;
    let archivePromptOpen = false;
    const archiveKey = 'mappai_crea_conversazioni_v1';
    const working = new Map();
    const drafts = new Map();
    let session = newSession();
    const narrow = w.matchMedia?.('(max-width: 920px)');
    narrow?.addEventListener?.('change', () => view?.setArchiveOpen(!narrow.matches));

    function newSession() {
        lastProject = Math.max(Date.now(), lastProject + 1);
        return { projectId: 'proj_' + lastProject, vaultPath: '', title: '', target: '',
            turns: [], files: [], usedFiles: [], sequence: 0, busy: false, draft: '', count: null, qr: false, status: '', error: false };
    }

    function contextChanged() {
        const ctx = w.MappAICostruisci?.contestoChatMateriali?.();
        const key = ctx?.classId && ctx.discipline ? targetKey(ctx) : '';
        selectSession(working.get(key) || newSession(), key);
        refreshProjects();
    }

    function readArchive() {
        const records = JSON.parse(localStorage.getItem(archiveKey) || '[]');
        if (!Array.isArray(records)) throw new Error('Archivio delle conversazioni non leggibile.');
        return records;
    }

    function conversationTitle(owner) {
        return owner.name?.trim() || owner.title || t('chm_new_conversation', 'Nuova conversazione');
    }

    function hasContent(owner) {
        return Boolean(owner.turns.length || owner.draft.trim() || owner.name?.trim() || owner.files.length || owner.vaultPath);
    }

    function selectSession(owner, target, remember = true) {
        if (remember && session.target) {
            working.set(session.target, session);
            if (hasContent(session)) drafts.set(session.projectId, session);
        }
        session = owner;
        session.target = target;
        if (target) working.set(target, owner);
        const format = document.getElementById('mn-chat-formato');
        if (format && session.format) format.value = session.format;
        render();
    }

    function sameChat(a, b) {
        return a?.projectId === b.projectId && a.target === b.target;
    }

    // Riapertura e rinomina aggiornano solo la copia già autorizzata.
    // Mai sostituirla con i turni o gli allegati di una bozza più recente.
    function updateStored(owner, change) {
        const records = readArchive();
        const i = records.findIndex(r => sameChat(r, owner));
        if (i < 0) return false;
        if (change) change(records[i]);
        else records.splice(i, 1);
        localStorage.setItem(archiveKey, JSON.stringify(records));
        return true;
    }

    function saveConversation(owner, archived) {
        const { files, usedFiles, busy, status, error, ...record } = owner;
        record.name = owner.name?.trim() || owner.title;
        record.archived = archived;
        record.archivedSources = owner.turns.findLast(turn => turn.context)?.context.sources || owner.archivedSources || [];
        const records = readArchive().filter(row => !sameChat(row, owner));
        localStorage.setItem(archiveKey, JSON.stringify([record, ...records]));
    }

    function dismiss(owner) {
        drafts.delete(owner.projectId);
        if (owner === session) selectSession(newSession(), owner.target, false);
        else renderArchive();
        view.archiveNew.focus();
    }

    function archiveError(error) {
        const message = t('chm_store_error', 'Impossibile aggiornare le conversazioni su questo dispositivo.') +
            ' ' + (error.message || '');
        notify(session, message, true);
        if (view && narrow?.matches) {
            view.archiveAlert.textContent = message;
            view.archiveAlert.hidden = false;
        }
    }

    function showConversation(owner, archived) {
        if (session.busy || owner.target !== session.target || archivePromptOpen) return;
        try {
            if (archived && !updateStored(owner, row => { row.archived = false; })) return renderArchive();
            if (owner !== session) {
                const restored = { ...owner, archived: false, files: [], usedFiles: [], busy: false, status: '', error: false };
                selectSession(drafts.get(owner.projectId) || restored, owner.target);
            }
            if (narrow?.matches) view.setArchiveOpen(false);
            view.title.focus();
        } catch (error) { archiveError(error); }
    }

    async function archiveConversation(openAfter, owner = session) {
        if (session.busy || owner.busy || archivePromptOpen || owner.target !== session.target) return;
        if (!w.MappAIModal?.open && openAfter) return openAfter();
        const current = session;
        archivePromptOpen = true;
        try {
            const result = await w.MappAIModal.open({
                titolo: openAfter ? t('chm_archive_before', 'Salvare la chat prima di ELABORA?') : t('chm_archive', 'Archivia conversazione'),
                taglia: 'm',
                sezioni: [{ id: 'chat-archivio', testo: (openAfter ? '' : t('chm_archive_help',
                    'Puoi riaprire «{name}» da Archiviate nella stessa classe e materia.', { name: conversationTitle(owner) }) + ' ') +
                    t('chm_archive_notice', 'La conversazione e il testo delle fonti già usate restano in questo profilo MappAI. I file allegati restano nelle posizioni originali.') }],
                azioni: [
                    openAfter ? { id: 'continua', etichetta: t('chm_continue', 'Prosegui senza salvare') }
                        : { id: 'no', etichetta: t('mm_annulla', 'Annulla') },
                    { id: 'salva', etichetta: openAfter ? t('chm_save_and_open', 'Salva e apri ELABORA') : t('chm_move_archive', 'Archivia'), ruolo: 'primario' }
                ]
            });
            if (!result || session !== current || session.busy || owner.busy) return;
            if (result.azione === 'salva') {
                currentContext(current);
                saveConversation(owner, !openAfter);
                if (!openAfter) {
                    dismiss(owner);
                    notify(session, t('chm_archived', 'Conversazione archiviata.'));
                } else renderArchive();
            }
            if (openAfter && ['salva', 'continua'].includes(result.azione)) await openAfter();
        } catch (error) { archiveError(error); }
        finally { archivePromptOpen = false; }
    }

    async function deleteConversation(owner) {
        if (session.busy || owner.busy || archivePromptOpen) return;
        const current = session;
        archivePromptOpen = true;
        try {
            const result = await w.MappAIModal.open({
                titolo: t('chm_delete_chat', 'Elimina conversazione'), taglia: 's',
                sezioni: [{ id: 'chat-archivio', testo: t('chm_delete_notice',
                    'Eliminare «{name}»? Perderai i messaggi e le bozze. I materiali già salvati nel progetto resteranno in ELABORA.',
                    { name: conversationTitle(owner) }) }],
                azioni: [
                    { id: 'no', etichetta: t('mm_annulla', 'Annulla') },
                    { id: 'elimina', etichetta: t('chm_delete', 'Elimina'), ruolo: 'distruttivo' }
                ]
            });
            if (result?.azione !== 'elimina' || session !== current || session.busy || owner.busy) return;
            currentContext(current);
            updateStored(owner, null);
            dismiss(owner);
            notify(session, t('chm_deleted', 'Conversazione eliminata.'));
        } catch (error) { archiveError(error); }
        finally { archivePromptOpen = false; }
    }

    // L'identità è quella del progetto, anche se due titoli coincidono.
    function setProject(owner, name, path) {
        owner.name = owner.title = name;
        owner.vaultPath = path;
        for (const turn of owner.turns) {
            if (turn.saved) turn.saved.vaultPath = path;
        }
    }

    function linkProject(owner, name, path) {
        setProject(owner, name, path);
        try {
            updateStored(owner, row => setProject(row, name, path));
            return true;
        } catch (error) { archiveError(error); return false; }
    }

    let inventoryVersion = 0;
    async function refreshProjects() {
        if (!w.electronAPI?.getAllVaults) return;
        const version = ++inventoryVersion;
        try {
            const inMemory = new Set([session, ...working.values(), ...drafts.values()]);
            if (![...inMemory, ...readArchive()].some(r => r?.vaultPath)) return;
            const inventory = await w.electronAPI.getAllVaults();
            if (!Array.isArray(inventory) || version !== inventoryVersion) return;
            const records = readArchive();
            let changed = false;
            for (const row of [...inMemory, ...records]) {
                if (!row?.vaultPath) continue;
                const matches = inventory.filter(p => p.projectId === row.projectId);
                if (matches.length !== 1) continue;
                const v = matches[0], p = v.progetto;
                if (!v.fullPath || v.extractionMode !== 'materiali-chat') continue;
                if (p && (p.tipo !== 'classe' || JSON.stringify([p.destinatario, p.materia]) !== row.target)) continue;
                const name = p?.titolo || (v.fullPath === row.vaultPath ? row.title : v.folderName);
                if (!name || (name === row.name && name === row.title && v.fullPath === row.vaultPath)) continue;
                setProject(row, name, v.fullPath);
                if (!inMemory.has(row)) changed = true;
            }
            if (changed) localStorage.setItem(archiveKey, JSON.stringify(records));
            if (view) renderArchive();
        } catch (error) { archiveError(error); }
    }

    w.MappAIVaults?.quando?.(({ motivi }) => {
        if (motivi?.some(m => m.motivo === 'cartella-rinominata')) refreshProjects();
    });

    async function renameConversation(owner) {
        if (session.busy || owner.busy || archivePromptOpen || owner.target !== session.target) return;
        archivePromptOpen = true;
        try {
            if (owner.vaultPath) {
                const result = await w.MappAIRinomina.apri({
                    vaultPath: owner.vaultPath, nome: owner.title, titolo: owner.title,
                    projectId: owner.projectId, idRiga: owner.projectId
                });
                if (!result?.success || !result.fullPath || result.projectId !== owner.projectId) return;
                ++inventoryVersion;
                linkProject(owner, result.progetto?.titolo || result.folderName, result.fullPath);
            } else {
                const name = (await w.MappAIModal.chiedi({
                    titolo: t('chm_rename_chat', 'Rinomina conversazione'),
                    etichetta: t('chm_conversation_title', 'Nome progetto'), valore: owner.name,
                    conferma: t('chm_rename', 'Rinomina')
                }))?.trim();
                if (!name || owner.busy || owner.target !== session.target) return;
                updateStored(owner, row => { row.name = name; });
                owner.name = name;
            }
            renderArchive();
        } catch (error) { archiveError(error); }
        finally { archivePromptOpen = false; }
    }

    function targetKey(context) {
        return JSON.stringify([context.classId, context.discipline]);
    }

    function getContext() {
        const context = w.MappAICostruisci.contestoChatMateriali();
        if (!context?.classId || !context.discipline) throw new Error('Scegli la classe e la materia in CREA.');
        if (!context.type) throw new Error('Scegli il tipo di materiale in CREA.');
        return context;
    }

    function currentContext(owner) {
        if (owner !== session || targetKey(getContext()) !== owner.target) {
            throw new Error('Il destinatario è cambiato. Riapri la richiesta per continuare.');
        }
        return true;
    }

    function startSession(context) {
        const key = targetKey(context);
        if (session.target && session.target !== key) selectSession(working.get(key) || newSession(), key);
        session.target = key;
        return session;
    }

    function notify(owner, message, error = false) {
        owner.status = message;
        owner.error = error;
        if (owner === session) render();
    }

    function addTurn(owner, role, text) {
        const turn = { id: 'turn_' + (++owner.sequence), role, text };
        owner.turns.push(turn);
        return turn;
    }

    function field(id) {
        return document.getElementById(id)?.value?.trim() || '';
    }

    function callModel(payload, owner, context, turnId) {
        const state = typeof appState !== 'undefined' ? appState : {};
        const models = w.MappAIModelli;
        const phase = models?.acceso() ? w.MappAIModelliCore.fase(models.profiloSetup(), 'materiali') : null;
        const provider = phase?.provider || state.aiProvider || 'google';
        const model = phase?.model || field('model-select') ||
            localStorage.getItem(provider === 'infomaniak' ? 'infomaniak_selected_model' : 'gemini_selected_model');
        if (!model) throw new Error('Scegli il modello nel Setup AI.');
        const key = w.getProviderKey(provider);
        if (!key) throw new Error('Inserisci la chiave del modello nel Setup AI.');
        const productId = provider === 'infomaniak' ? field('infomaniak-product-id') ||
            state.infomaniakProductId || localStorage.getItem('infomaniak_product_id') : '';
        if (provider === 'infomaniak' && !productId) throw new Error('Inserisci il Product ID di Infomaniak nel Setup AI.');
        return w.fetchModelAPI(payload, key, {
            provider, model, productId, phase: 'materiali', projectId: owner.projectId,
            project: owner.title || context.discipline, vaultPath: owner.vaultPath,
            runId: owner.projectId + '-' + turnId
        });
    }

    function content(response) {
        const candidate = response?.candidates?.[0];
        const text = (candidate?.content?.parts || []).filter(part => !part.thought && typeof part.text === 'string')
            .map(part => part.text).join('').trim();
        if (!text) throw new Error('Il modello ha restituito una risposta vuota. Puoi riprovare la richiesta.');
        return text;
    }

    async function writeMaterial(owner, turn) {
        currentContext(owner);
        // Generate, save di una risposta parziale e retry usano lo stesso id.
        const material = turn.material;
        const projectTitle = owner.name?.trim() || owner.title || material.title;
        const stored = await w.MappAIChatMaterialiVault.save({
            projectId: owner.projectId, title: projectTitle,
            context: turn.context, language: turn.context.language, vaultPath: owner.vaultPath,
            document: { id: turn.documentId, title: material.title, type: material.type,
                ...(material.type === 'summary' ? { blocks: material.blocks } : { items: material.items }),
                ...(turn.constraints?.qr ? { qr: true } : {}) },
            assertCurrent: () => currentContext(owner)
        });
        currentContext(owner);
        if (!stored?.vaultPath || !stored.documentId) throw new Error('Il documento non risulta salvato nel progetto.');
        turn.saved = stored;
        if (!owner.vaultPath && !linkProject(owner, projectTitle, stored.vaultPath)) return turn;
        const classe = w.MappAIAccesso?.nomeClasse?.(turn.context.className) ?? turn.context.className;
        notify(owner, t('chm_saved_in', 'Salvato in ELABORA › {target} › {project}.', {
            target: classe + ' › ' + turn.context.discipline, project: projectTitle
        }));
        return turn;
    }

    function saveError(error) {
        const message = error?.message || '';
        if (/classe|destinatario|destinazione|anno-non-valido|reading_vault_stale/i.test(message)) {
            return t('chm_save_target', 'Materiale creato ma non salvato. Verifica classe e materia nelle briciole, poi premi «Riprova salvataggio».');
        }
        if (!message || /remote method|ipc|reading_vault_|^Error:/i.test(message) || /^E[A-Z]{3,}\b/.test(message)) {
            return t('chm_save_failed', 'Materiale creato ma non salvato. Verifica la cartella del progetto, poi premi «Riprova salvataggio».');
        }
        return message;
    }

    async function save(id) {
        const owner = session, turn = owner.turns.find(item => item.id === id);
        if (!turn?.material || owner.busy) return null;
        if (turn.saved) return turn;
        owner.busy = true;
        turn.error = '';
        notify(owner, t('chm_saving', 'Salvo il materiale…'));
        try { return await writeMaterial(owner, turn); }
        catch (error) {
            turn.error = saveError(error);
            notify(owner, turn.error, true);
            return null;
        }
        finally { owner.busy = false; if (owner === session) render(); }
    }

    async function open(id, bancoChat = false) {
        const owner = session, turn = owner.turns.find(item => item.id === id);
        if (!turn?.saved || owner.busy) return null;
        owner.busy = true;
        render();
        try {
            currentContext(owner);
            const opened = await w.MappAIChatMaterialiVault.open({ ...turn.saved, type: turn.material.type, bancoChat });
            if (opened === false) return null;
            return turn;
        } catch (error) { notify(owner, error.message || 'Impossibile aprire il documento.', true); return null; }
        finally { owner.busy = false; if (owner === session) render(); }
    }

    function instructionPlan(text, type, owner, previousCount) {
        return w.MappAIChatMaterialiCore.plan(text, previousCount, type, w.QUIZ_ANGLES, owner.qr);
    }

    function didacticRules(type, angles) {
        const builder = { mc: w.quizAngleBlock, open: w.openQuestionsAngleBlock, flashcards: w.flashcardAngleBlock }[type];
        if (!builder) return '';
        const keys = Object.keys(angles);
        return keys.length > 1
            ? keys.map(key => 'Per il gruppo «' + key + '» soltanto: ' + builder(key)).join('\n')
            : builder(keys[0] || 'auto');
    }

    async function request(explain, instruction, selectedId) {
        if (session.busy || w.mappaiOccupato?.()) return null;
        let owner = session, selected;
        try {
            const initial = getContext();
            owner = startSession(initial);
            selected = selectedId && owner.turns.find(turn => turn.role === 'model' && turn.id === selectedId);
            if (selectedId && !selected) throw new Error('La risposta scelta non appartiene a questa conversazione.');
            let input = (instruction ?? owner.draft).trim();
            if (!input && !selected) throw new Error('Scrivi una richiesta o scegli una risposta della chat.');
            const previousId = selected?.conversions?.[initial.type];
            if (previousId && !input) {
                const result = owner.turns.find(turn => turn.documentId === previousId);
                if (result) return result;
            }
            owner.busy = true;
            if (selected) selected.error = '';
            notify(owner, explain ? t('chm_answering', 'Il modello sta rispondendo…') : t('chm_preparing', 'Preparo il materiale…'));
            const submittedFiles = owner.usedFiles.concat(owner.files);
            const localSummary = !explain && selected && !selected.material && initial.type === 'summary' && !input;
            const preserveSources = selected && !owner.files.length;
            const context = localSummary || preserveSources ? { ...initial, sources: selected.context.sources } : w.MappAICostruisci.preparaContestoChatMateriali
                ? await w.MappAICostruisci.preparaContestoChatMateriali(submittedFiles) : initial;
            if (!localSummary && !preserveSources && owner.archivedSources?.length) {
                const sources = [...owner.archivedSources, ...(context.sources || [])];
                context.sources = [...new Map(sources.map(source => [source.sourceKey || JSON.stringify([source.title, source.text]), source])).values()];
            }
            currentContext(owner);
            if (targetKey(context) !== owner.target || context.type !== initial.type) {
                throw new Error('La selezione è cambiata. Riprova con le scelte attuali.');
            }
            const core = w.MappAIChatMaterialiCore;
            const draftInput = input;
            if (input.includes('{argomento}')) {
                if (!context.sources?.length) throw new Error(t('chm_missing_topic', 'Scrivi un argomento oppure allega una fonte.'));
                input = input.split('{argomento}').join(t('chm_attached_content', 'il contenuto delle fonti allegate'));
            }
            const constraints = instructionPlan(input, context.type, owner, selected?.material?.requested ?? owner.count);
            if (context.type === 'mc' && selected?.constraints?.qr) constraints.qr = true;
            if (!explain && constraints.mismatch) throw new Error(t('chm_angle_mismatch', 'La somma delle domande per angolo deve coincidere con il totale.'));
            const count = constraints.count;
            const signature = JSON.stringify([context.type, context.language, context.sources]);
            if (selected?.material && !input && selected.signature === signature) {
                if (selected.saved || selected.material.partial) {
                    notify(owner, selected.saved ? 'Questo materiale è già salvato. Puoi modificarlo in ELABORA.' :
                        'Puoi salvare gli elementi disponibili nella risposta selezionata.');
                    return selected;
                }
                return await writeMaterial(owner, selected);
            }
            // Il riuso e il salvataggio locale non richiedono il provider.
            // Se manca l'accesso non aggiungere un turno fittizio alla chat.
            if (!localSummary && w.verificaAccessoAI && !w.verificaAccessoAI()) {
                notify(owner, '');
                return null;
            }
            const history = owner.turns.filter(turn => !turn.failed).map(({role, text}) => ({role, text}));
            const prompt = input || 'Prepara il materiale dalla risposta scelta.';
            const user = addTurn(owner, 'user', prompt);
            // Il comando di conversione entra nel contesto del modello. Nel dialogo
            // del docente compaiono solo le parole che ha effettivamente scritto.
            user.hidden = !input;
            render();
            let raw, truncated;
            try {
                if (localSummary) {
                    raw = selected.text;
                    truncated = selected.truncated;
                } else {
                    const payload = core.payload({ context, instruction: prompt, constraints,
                        didactics: didacticRules(context.type, constraints.angles), selectedText: selected ? selected.text : '', history, count, explain });
                    const response = await callModel(payload, owner, context, user.id);
                    raw = content(response);
                    truncated = response?._mappaiTruncated || /^(max_tokens|length)$/i.test(response?.candidates?.[0]?.finishReason || '');
                }
                currentContext(owner);
            } catch (error) { user.failed = true; throw error; }
            let material = null;
            if (!explain) {
                try { material = localSummary ? core.markdownSummary(raw, selected.constraints) : core.parse(raw, context.type, count, context.language, constraints); }
                catch (error) { user.failed = true; throw error; }
            } else if (/^\s*(?:```(?:json)?\s*)?\{/i.test(raw)) {
                // Una spiegazione può già contenere il documento richiesto.
                try { material = core.parse(raw, context.type, count, context.language, constraints); } catch (_) { /* testo della chat */ }
            }
            const reply = addTurn(owner, 'model', raw);
            reply.truncated = !!truncated;
            reply.constraints = constraints;
            reply.context = { classId: context.classId, className: context.className, discipline: context.discipline,
                language: context.language, sources: (context.sources || []).map(source => ({ ...source })) };
            if (explain && !material) reply.proposalRequested = asksForProposal(input);
            if (owner.files.length && !localSummary) {
                owner.usedFiles = submittedFiles;
                owner.files = [];
            }
            if (owner.draft.trim() === draftInput) { owner.draft = ''; owner.qr = false; }
            if (material) {
                if (truncated) material.partial = true;
                Object.assign(reply, { material, signature,
                    documentId: 'set_' + owner.projectId.slice(5) + '_' + owner.sequence });
                if (selected) {
                    selected.conversions ??= {};
                    if (!input || !selected.conversions[context.type]) selected.conversions[context.type] = reply.documentId;
                }
                if (material.type !== 'summary') owner.count = count ?? material.items.length;
                if (!explain && !material.partial) {
                    try { await writeMaterial(owner, reply); }
                    catch (error) {
                        reply.error = saveError(error);
                        notify(owner, reply.error, true);
                    }
                } else notify(owner, material.partial ? t('chm_partial', 'La risposta è incompleta. Premi «Salva» per tenere gli elementi ricevuti o ripeti la richiesta.') : '');
            } else notify(owner, '');
            return reply;
        } catch (error) {
            const message = error.message || 'Richiesta non riuscita.';
            if (selected) selected.error = message;
            notify(owner, message, true);
            return null;
        }
        finally { owner.busy = false; if (owner === session) render(); }
    }

    function t(key, fallback, values) {
        const label = w.t ? w.t(key, fallback) : fallback;
        return values ? label.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match) : label;
    }

    function element(tag, text, className, translationKey) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        if (translationKey) el.setAttribute('data-i18n', translationKey);
        return el;
    }

    function formatLabel(type) {
        switch (type) {
            case 'mc': return t('chm_fmt_mc', 'Scelta multipla');
            case 'tf': return t('chm_fmt_tf', 'Vero/Falso');
            case 'open': return t('chm_fmt_open', 'Domande aperte');
            case 'flashcards': return t('chm_fmt_flashcards', 'Flashcard');
            case 'summary': return t('chm_fmt_summary', 'Sintesi');
            default: return '';
        }
    }

    function countLabel(material) {
        if (material.type === 'summary') return t('chm_summary_counts', '{words} parole · {paragraphs} paragrafi', material);
        const n = material.items.length;
        if (material.requested != null && (material.partial || material.requested !== n)) {
            return t('chm_count_requested', '{n} su {total} richiesti', { n, total: material.requested });
        }
        return n === 1 ? t('chm_single_item', '1 elemento') : t('chm_item_count', '{n} elementi', { n });
    }

    function icon(name) {
        const lucide = w.lucide;
        return lucide?.[name] && lucide.createElement(lucide[name], {
            width: 16, height: 16, 'aria-hidden': 'true', focusable: 'false'
        });
    }

    function button(action, label, className, fn, iconName, translationKey) {
        const el = element('button', '', className);
        el.type = 'button';
        el.dataset.action = action;
        const glyph = iconName && icon(iconName);
        if (glyph) el.append(glyph);
        el.append(translationKey ? element('span', label, '', translationKey) : label);
        el.addEventListener('click', event => {
            event.preventDefault();
            if (el.getAttribute('aria-disabled') !== 'true') fn();
        });
        return el;
    }

    // Una spiegazione può contenere sia Markdown sia esempi di codice HTML.
    // Solo i delimitatori tipografici creano nodi; i testi rimangono nodi testo.
    function inlineText(parent, text) {
        const marks = /\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|\x60([^\x60\n]+)\x60/g;
        let start = 0;
        for (const match of text.matchAll(marks)) {
            parent.append(text.slice(start, match.index));
            const tag = match[4] ? 'code' : match[3] ? 'em' : 'strong';
            parent.append(element(tag, match[1] || match[2] || match[3] || match[4]));
            start = match.index + match[0].length;
        }
        parent.append(text.slice(start));
    }

    function explanation(text, studyOptions = false) {
        const body = element('div', '', 'chat-materiali-testo');
        let block = null;
        for (const raw of text.split(/\r?\n/)) {
            const line = raw.trim();
            if (!line) { block = null; continue; }
            if (/^([-*_])(?:\s*\1){2,}$/.test(line)) {
                body.append(element('hr')); block = null; continue;
            }
            const heading = /^#{1,6}\s+(.+)/.exec(line);
            if (heading) {
                const title = element('h4');
                inlineText(title, heading[1]);
                body.append(title); block = null; continue;
            }
            const option = studyOptions && /^([a-h])[.)]\s+(.+)/i.exec(line);
            const bullet = /^(?:([-*+•])|(\d+)[.)])\s+(.+)/.exec(line);
            const tag = option ? 'ol' : bullet ? (bullet[1] ? 'ul' : 'ol') : 'p';
            const listType = option && (option[1] === option[1].toUpperCase() ? 'A' : 'a');
            if (!block || block.localName !== tag || (tag === 'ol' && (block.getAttribute('type') || null) !== (listType || null))) {
                block = element(tag);
                if (option) {
                    block.setAttribute('type', listType);
                    block.start = option[1].toUpperCase().charCodeAt(0) - 64;
                } else if (bullet?.[2]) block.start = Number(bullet[2]);
                body.append(block);
            } else if (tag === 'p') block.append(element('br'));
            if (bullet || option) {
                const li = element('li');
                inlineText(li, option ? option[2] : bullet[3]);
                block.append(li);
            } else inlineText(block, line);
        }
        return body;
    }

    function asksForProposal(input) {
        const format = /\b(?:flash\s*cards?|scelta multipla|multiple[- ]choice|mcq?|vero\s*[/—-]\s*falso|v\s*\/\s*f|true\s*(?:\/|or)\s*false|domand[ae]|open[- ]ended|questions?|quiz|sintesi|riassunt[oi]|summar(?:y|ies))\b/i;
        return /\b(?:riassumi\w*|sintetizza\w*|summari[sz]e)\b/i.test(input) ||
            format.test(input) && (/^\s*(?:\d+\s+)?(?:flash\s*card|quiz|domand|sintesi|riassunt|summary|mcq)/i.test(input) ||
                /\b(?:crea\w*|prepar\w*|genera\w*|propon\w*|scriv\w*|fammi|farmi|fai|fare|vorrei|voglio|make|prepare|generate|write|give|draft|create|need)\b/i.test(input));
    }

    const divider = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
    const namedItem = /^(?:flash\s*card|scheda|domanda(?: aperta)?|question|quesito|affermazione|statement|vero\s*\/\s*falso|v\s*\/\s*f|true\s*\/\s*false|mcq?|q)\s*(?:n[°.º]?\s*)?#?\s*\d+\b/i;
    const frontLabel = /^(?:[-*+•]\s+)?(?:fronte|front|domanda|question)\s*:/i;
    const summaryLabel = /^(?:sintesi|riassunto|summary)\s*(?:$|:)/i;
    const fieldLabel = /^(?:[-*+•]\s+)?(\*\*|__)?(fronte|retro|front|back|domanda|question|risposta(?: corretta| attesa)?|soluzione|answer|correct answer|traccia(?: di correzione)?|spiegazione)\s*(?:\1:\s*|:\1\s*|:\s*)(.*)$/i;
    const labelOf = line => line.trim().replace(/^#{1,6}\s+/, '').replace(/\*\*|__/g, '');

    // Si separano solo blocchi già presenti nella risposta. Il turno conserva
    // il testo originale per la cronologia, il modello e la conversione.
    function proposalCard(lines) {
        const tile = element('section', '', 'chat-materiali-scheda');
        let section = tile, pending = [];
        function flush() {
            const text = pending.join('\n').trim();
            if (text) section.append(explanation(text, true));
            pending = [];
        }
        for (const line of lines) {
            const label = labelOf(line);
            const field = fieldLabel.exec(line.trim());
            if (field) {
                flush();
                section = element('div', '', /^(?:fronte|front|domanda|question)$/i.test(field[2]) ? '' : 'chat-materiali-risposta');
                section.append(element('strong', field[2], 'chat-materiali-etichetta'));
                pending.push(field[3]);
                tile.append(section);
            } else if (namedItem.test(label)) {
                flush();
                tile.append(element('strong', label, 'chat-materiali-indice'));
            } else if (line === lines[0] && /^\d+[.)]\s+/.test(label)) {
                const question = element('p', '', 'chat-materiali-domanda');
                inlineText(question, line.trim());
                tile.append(question);
            } else pending.push(line);
        }
        flush();
        return tile;
    }

    // Le righe di una tabella Markdown hanno tutte le stesse etichette, nella
    // prima riga. Portarle dentro ogni scheda rende leggibili anche le tabelle larghe.
    function proposalTable(lines, requested) {
        const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(s => s.trim().replace(/\\\|/g, '|'));
        const rule = lines.findIndex((line, i) => i > 0 && lines[i - 1].includes('|') && line.includes('|') &&
            cells(line).every(cell => /^:?-{3,}:?$/.test(cell)));
        if (rule < 0) return null;
        const headers = cells(lines[rule - 1]);
        if (!requested && !headers.some(h => frontLabel.test(labelOf(h) + ':'))) return null;
        const box = element('div', '', 'chat-materiali-proposta');
        if (rule > 1) box.append(explanation(lines.slice(0, rule - 1).join('\n')));
        let end = rule + 1;
        while (end < lines.length && lines[end].includes('|')) {
            const values = cells(lines[end++]);
            if (values.length !== headers.length) return null;
            const tile = element('section', '', 'chat-materiali-scheda');
            headers.forEach((header, i) => {
                const field = element('div', '', i ? 'chat-materiali-risposta' : '');
                const label = element('strong', '', 'chat-materiali-etichetta');
                inlineText(label, header);
                field.append(label, explanation(values[i].replace(/<br\s*\/?\s*>/gi, '\n'), true));
                tile.append(field);
            });
            box.append(tile);
        }
        if (end === rule + 1) return null;
        if (end < lines.length) box.append(explanation(lines.slice(end).join('\n')));
        return box;
    }

    function replyBody(turn) {
        const lines = turn.text.split(/\r?\n/);
        const table = proposalTable(lines, turn.proposalRequested);
        if (table) return table;
        const labels = lines.map(labelOf);
        const marker = [namedItem, frontLabel, summaryLabel].find(pattern => labels.some(label => pattern.test(label)));
        if (!marker && !turn.proposalRequested) return explanation(turn.text);
        const start = marker || /^\d+[.)]\s+/;
        const box = element('div', '', 'chat-materiali-proposta');
        const starts = [];
        const indent = line => line.length - line.trimStart().length;
        let listIndent;
        labels.forEach((label, i) => {
            if (!start.test(label)) return;
            listIndent ??= indent(lines[i]);
            if (marker || indent(lines[i]) <= listIndent) starts.push(i);
        });
        if (!starts.length) starts.push(0);
        if (starts[0] > 0) box.append(explanation(lines.slice(0, starts[0]).filter(line => !divider.test(line)).join('\n')));
        for (let i = 0; i < starts.length; i++) {
            const block = lines.slice(starts[i], starts[i + 1]);
            const end = i === starts.length - 1 ? block.findIndex(line => divider.test(line)) : -1;
            box.append(proposalCard((end < 0 ? block : block.slice(0, end)).filter(line => !divider.test(line))));
            if (end >= 0 && block.slice(end + 1).some(line => line.trim())) box.append(explanation(block.slice(end + 1).join('\n')));
        }
        return box;
    }

    function answer(key, label, text) {
        const body = element('div', '', 'chat-materiali-risposta');
        body.append(element('strong', t(key, label), 'chat-materiali-etichetta', key), element('p', text));
        return body;
    }

    function card(type, item, index) {
        const row = element('li', '', 'chat-materiali-scheda');
        row.dataset.type = type;
        const n = index + 1;
        const label = type === 'flashcards' ? t('chm_card_number', 'Flashcard {n}', { n }) :
            type === 'tf' ? t('chm_statement_number', 'Affermazione {n}', { n }) :
                t('chm_question_number', 'Domanda {n}', { n });
        row.append(element('span', item.angle ? label + ' · ' + (w.quizAngleLabel?.(item.angle) || item.angle) : label, 'chat-materiali-indice'));
        if (type === 'flashcards') row.append(element('strong', t('chm_front', 'Fronte'), 'chat-materiali-etichetta', 'chm_front'));
        row.append(element('p', item.front || item.question || item.q, 'chat-materiali-domanda'));
        if (type === 'mc') {
            const options = element('ol', '', 'chat-materiali-opzioni');
            options.type = 'A';
            for (const option of item.options) {
                const li = element('li', option);
                if (option === item.correct) li.append(' ', element('span', t('chm_correct', 'Corretta'), 'chat-materiali-corretta', 'chm_correct'));
                options.append(li);
            }
            row.append(options);
        } else if (type === 'tf') row.append(answer('chm_solution', 'Soluzione', item.correct));
        else if (type === 'open') row.append(answer('chm_guide', 'Traccia per il docente', item.guide));
        else row.append(answer('chm_back', 'Retro', item.back));
        if (item.explanation) row.append(answer('chm_explanation', 'Spiegazione', item.explanation));
        return row;
    }

    function preview(turn, actions) {
        const material = turn.material;
        const box = element('div', '', 'chat-materiali-documento');
        const head = element('header', '', 'chat-materiali-testata');
        const title = element('h3', material.title);
        title.id = 'chat-materiali-titolo-' + turn.id;
        head.append(element('span', formatLabel(material.type), 'chat-materiali-formato', 'chm_fmt_' + material.type), title,
            element('span', countLabel(material), 'chat-materiali-conteggio'), actions);
        box.append(head);
        if (material.sourceNote) box.append(element('p', material.sourceNote));
        if (material.type === 'summary') {
            if (material.wordTarget && (material.words < material.wordTarget[0] || material.words > material.wordTarget[1])) {
                box.append(element('p', t('chm_word_target', 'Parole richieste: {target}.', { target: material.wordTarget.join('–') })));
            }
            if (material.paragraphTarget && material.paragraphs !== material.paragraphTarget) {
                box.append(element('p', t('chm_paragraph_target', 'Paragrafi richiesti: {target}.', { target: material.paragraphTarget })));
            }
            let list;
            for (const block of material.blocks) {
                if (block.tag === 'li') {
                    if (!list) { list = element('ul'); box.append(list); }
                    list.append(element('li', block.text));
                } else {
                    list = null;
                    box.append(element(block.tag, block.text));
                }
            }
            return box;
        }
        if (material.missingAngles?.length) box.append(element('p', t('chm_missing_angles', 'Angoli da completare: {angles}.',
            { angles: material.missingAngles.map(key => w.quizAngleLabel?.(key) || key).join(', ') })));
        if (material.invalidQrItems?.length) box.append(element('p', t('chm_invalid_qr', 'Cartoncini da correggere: {items}. Ogni domanda richiede quattro alternative distinte e una soluzione valida.',
            { items: material.invalidQrItems.join(', ') })));
        if (material.received > material.items.length) {
            box.append(element('p', t('chm_usable_count', 'Elementi ricevuti: {total}. Elementi utilizzati: {n}.',
                { total: material.received, n: material.items.length })));
        }
        const list = element('ol', '', 'chat-materiali-schede');
        list.id = 'chat-materiali-schede-' + turn.id;
        const total = material.items.length;
        const first = 3;
        material.items.slice(0, first).forEach((item, i) => list.append(card(material.type, item, i)));
        if (total > first) {
            const show = t('chm_show_all', 'Mostra tutte e {n}', { n: total });
            const hide = t('chm_show_less', 'Mostra le prime tre');
            const toggle = button('expand', show, 'chat-materiali-mostra', () => {
                const expand = toggle.getAttribute('aria-expanded') !== 'true';
                if (expand && list.children.length === first) {
                    material.items.slice(first).forEach((item, i) => list.append(card(material.type, item, first + i)));
                }
                for (const child of Array.from(list.children).slice(first)) child.hidden = !expand;
                toggle.textContent = expand ? hide : show;
                toggle.setAttribute('aria-expanded', String(expand));
            });
            toggle.setAttribute('aria-controls', list.id);
            toggle.setAttribute('aria-expanded', 'false');
            box.append(toggle);
        }
        box.append(list);
        return box;
    }

    function createTurn(turn) {
        const row = element('article', '', 'chat-materiali-turno');
        row.id = 'chat-materiali-turno-' + turn.id;
        row.dataset.turn = turn.id;
        row.dataset.role = turn.role;
        row.tabIndex = -1;
        const user = turn.role === 'user';
        const author = element('span', '', 'chat-materiali-autore');
        const mark = !user && icon('MessageCircle');
        if (mark) author.append(mark);
        author.append(user ? element('span', t('chm_you', 'Tu'), '', 'chm_you')
            : element('span', t('chm_assistant', 'Assistente'), '', 'chm_assistant'));
        row.append(author);
        const actions = element('div', '', 'chat-materiali-azioni');
        if (turn.material) row.append(preview(turn, actions));
        else if (user) row.append(element('p', turn.text, 'chat-materiali-testo'));
        else row.append(replyBody(turn), actions);
        const error = element('p', '', 'chat-materiali-errore');
        error.hidden = true;
        row.append(error);
        return { row, actions, error };
    }

    function resultLink(target, label, translationKey) {
        const link = element('a', '', 'chat-materiali-convertita');
        link.append(element('span', label, '', translationKey));
        link.dataset.action = 'jump';
        link.setAttribute('href', '#chat-materiali-turno-' + target.id);
        link.setAttribute('aria-describedby', 'chat-materiali-titolo-' + target.id);
        link.addEventListener('click', event => {
            event.preventDefault();
            const row = view.rows.get(target)?.row;
            if (row) {
                row.focus({ preventScroll: true });
                view.list.scrollTop += row.getBoundingClientRect().top - view.list.getBoundingClientRect().top;
            }
        });
        return link;
    }

    function updateTurn(turn, entry, type) {
        if (entry.error.textContent !== (turn.error || '')) entry.error.textContent = turn.error || '';
        entry.error.hidden = !turn.error;
        if (turn.role !== 'model') return;
        const convertedId = !turn.material && turn.conversions?.[type];
        const target = convertedId && session.turns.find(item => item.documentId === convertedId);
        let name, label, handler, glyph, key;
        if (turn.saved) {
            name = 'open'; label = t('chm_open_editor', 'Apri EDITOR'); handler = () => archiveConversation(() => open(turn.id)); glyph = 'PenLine';
            key = 'chm_open_editor';
        } else if (turn.material) {
            name = 'save'; label = turn.error ? t('chm_retry_save', 'Riprova salvataggio') :
                t('chm_save_count', 'Salva {items}', { items: countLabel(turn.material) });
            handler = () => save(turn.id);
            if (turn.error) key = 'chm_retry_save';
        } else if (target) {
            name = 'created'; label = target.saved ? t('chm_created', 'Materiale creato') :
                t('chm_available', 'Materiale da salvare');
            key = target.saved ? 'chm_created' : 'chm_available';
        } else {
            name = 'convert';
            if (Object.keys(turn.conversions || {}).length && type) {
                label = t('chm_convert_format', 'Crea materiale in formato {format}', { format: formatLabel(type) });
            } else {
                label = t('chm_convert', 'Crea materiale da questa risposta');
                key = 'chm_convert';
            }
            handler = () => submit(false, turn.id);
        }
        if (entry.actionName !== name || entry.actionLabel !== label || entry.linkedTurn !== target) {
            const focused = entry.actions.contains(document.activeElement);
            const classes = { open: 'chat-materiali-apri', save: 'chat-materiali-salva', convert: 'chat-materiali-converti' };
            const action = target ? resultLink(target, label, key) : button(name, label, classes[name], handler, glyph, key);
            entry.actions.replaceChildren(action);
            if (turn.saved) {
                const sourced = turn.context.sources.length > 0;
                entry.actions.append(element('span', sourced ? t('chm_with_source', 'Controllo con fonte') :
                    t('chm_without_source', 'Generato senza fonte')));
                entry.actions.append(button('review', t('chm_open_review', 'Apri revisione'), 'chat-materiali-apri',
                    () => open(turn.id, true), null, 'chm_open_review'));
            }
            entry.actionName = name; entry.actionLabel = label; entry.linkedTurn = target;
            if (focused) action.focus({ preventScroll: true });
        }
        if (handler) entry.actions.firstElementChild.setAttribute('aria-disabled', String(session.busy));
    }

    function composerState() {
        const ctx = w.MappAICostruisci?.contestoChatMateriali?.();
        if (ctx?.type) {
            if (session.format && session.format !== ctx.type) session.qr = false;
            session.format = ctx.type;
            session.formatTarget = targetKey(ctx);
        }
        const missing = !(ctx?.classId && ctx.discipline && ctx.type);
        const blocked = session.busy || missing || !session.draft.trim();
        const plan = instructionPlan(session.draft, ctx?.type, session, session.count);
        const distribution = Object.entries(plan.angles).map(([key, value]) => (value ? value + ' ' : '') + (w.quizAngleLabel?.(key) || key));
        const recap = distribution.length ? (plan.count ? t('chm_total_questions', '{n} in totale', { n: plan.count }) + ' · ' : '') + distribution.join(', ') : '';
        view.plan.textContent = plan.mismatch ? recap + ' · ' + t('chm_angle_mismatch', 'La somma delle domande per angolo deve coincidere con il totale.') : recap;
        view.plan.hidden = !recap;
        view.generate.setAttribute('aria-disabled', String(blocked || !!plan.mismatch));
        view.ask.setAttribute('aria-disabled', String(blocked));
        view.input.readOnly = session.busy;
        view.controls.setBusy(session.busy);
        const hint = !ctx?.classId ? t('chm_select_class', 'Scegli la classe nelle briciole di CREA.')
            : !ctx.discipline ? t('chm_select_subject', 'Scegli la materia nelle briciole di CREA.')
            : !ctx.type ? t('chm_select_format', 'Scegli il tipo di materiale accanto al pulsante +.')
            : !session.draft.trim() && !session.turns.length ? t('chm_first_step', 'Scrivi una richiesta, poi premi «Genera materiale».') : '';
        const message = missing ? hint : session.status || hint;
        if (view.status.textContent !== message) view.status.textContent = message;
        view.status.classList.toggle('errore', session.error);
        return ctx?.type;
    }

    function fileTile(file, className) {
        const format = file.name.split('.').pop().toLowerCase();
        const tile = element('li', '', className);
        tile.dataset.formato = format;
        const badge = element('span', '', 'chat-materiali-file-icona');
        const glyph = icon(format === 'pdf' ? 'FileType' : 'FileText');
        if (glyph) badge.append(glyph);
        badge.append(element('span', format.toUpperCase()));
        const name = element('span', file.name, 'chat-materiali-file-nome');
        tile.setAttribute('title', file.name);
        tile.append(badge, name);
        return tile;
    }

    function renderFiles() {
        if (view.renderedUsed !== session.usedFiles || view.renderedSources !== session.archivedSources) {
            const files = (session.archivedSources || []).filter(source => !session.usedFiles.some(file => file.name === source.title))
                .map(source => ({name: source.title})).concat(session.usedFiles);
            view.usedList.replaceChildren(...files.map(file => fileTile(file, 'chat-materiali-fonte-usata')));
            view.usedPanel.hidden = !files.length;
            view.renderedUsed = session.usedFiles;
            view.renderedSources = session.archivedSources;
        }
        const files = session.files;
        if (view.renderedFiles !== files) {
            view.attachments.replaceChildren();
            for (const file of files) {
                const tile = fileTile(file, 'chat-materiali-allegato');
                const remove = button('remove-file', '', 'chat-materiali-rimuovi', () => {
                    const index = session.files.indexOf(file);
                    if (index < 0) return;
                    session.files = session.files.filter(item => item !== file);
                    notify(session, '');
                    const buttons = view.attachments.querySelectorAll('button');
                    (buttons[index] || buttons[index - 1] || view.attach).focus();
                });
                const cross = element('span', '×');
                cross.setAttribute('aria-hidden', 'true');
                remove.append(cross, element('span', t('chm_remove_file', 'Rimuovi allegato'), 'sr-only', 'chm_remove_file'),
                    element('span', ' ' + file.name, 'sr-only'));
                tile.append(remove);
                view.attachments.append(tile);
            }
            view.attachments.hidden = !files.length;
            view.renderedFiles = files;
        }
        view.attach.setAttribute('aria-disabled', String(session.busy));
        for (const remove of view.attachments.querySelectorAll('button')) {
            remove.setAttribute('aria-disabled', String(session.busy));
        }
    }

    function render() {
        if (!view) return;
        // La griglia del select riserva anche l'ingombro dell'etichetta al passaggio del mouse.
        const formato = document.getElementById('mn-chat-formato');
        const voce = formato?.selectedOptions?.[0];
        if (voce && formato.dataset.misura !== voce.label) formato.dataset.misura = voce.label;
        if (view.input.value !== session.draft) view.input.value = session.draft;
        const type = composerState();
        renderArchive();
        renderFiles();
        if (view.owner !== session) {
            view.list.replaceChildren(); view.rows.clear(); view.owner = session;
            view.controls.reset();
        }
        const list = view.list;
        const atEnd = list.scrollHeight - list.clientHeight - list.scrollTop <= 24;
        const followingRequest = view.followFrom != null && Math.abs(list.scrollTop - view.followFrom) < 2;
        let added;
        for (const turn of session.turns) {
            if (turn.hidden) continue;
            let entry = view.rows.get(turn);
            if (!entry) {
                entry = createTurn(turn);
                list.append(entry.row);
                view.rows.set(turn, entry);
                added = entry.row;
            }
            updateTurn(turn, entry, type);
        }
        if (added && (atEnd || followingRequest)) {
            list.scrollTop += added.getBoundingClientRect().top - list.getBoundingClientRect().top;
            view.followFrom = list.scrollTop;
        }
        if (!session.busy) view.followFrom = null;
    }

    function openMenu(owner, archived, trigger, point) {
        if (session.busy || owner.busy || archivePromptOpen) return;
        view.closeMenu?.();
        const menu = element('div', '', 'mn-bric-menu chat-archivio-menu');
        // Su macOS contextmenu scatta alla pressione del tasto destro.
        // Il rilascio sulla riga chiuderebbe subito un popover automatico.
        menu.popover = 'manual';
        const events = new AbortController();
        const outside = e => { if (!menu.contains(e.target)) menu.hidePopover(); };
        for (const type of ['pointerdown', 'focusin']) {
            document.addEventListener(type, outside, { capture: true, signal: events.signal });
        }
        w.addEventListener('resize', () => menu.hidePopover(), { signal: events.signal });
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', conversationTitle(owner));
        const actions = [
            ['rename-conversation', t('chm_rename', 'Rinomina'), () => renameConversation(owner)],
            archived ? ['restore-conversation', t('chm_restore', 'Riapri'), () => showConversation(owner, true)]
                : ['archive-conversation', t('chm_move_archive', 'Archivia'), () => archiveConversation(null, owner)],
            ['delete-conversation', t('chm_delete', 'Elimina'), () => deleteConversation(owner)]
        ];
        const items = actions.map(([id, label, fn]) => {
            const item = button(id, label, 'mn-bric-menu__it', () => { close(); fn(); });
            item.tabIndex = -1;
            item.setAttribute('role', 'menuitem');
            return item;
        });
        function close() {
            menu.hidePopover();
            trigger.focus();
        }
        menu.addEventListener('beforetoggle', e => {
            if (e.newState !== 'closed') return;
            events.abort();
            trigger.setAttribute('aria-expanded', 'false');
            view.closeMenu = null;
            queueMicrotask(() => menu.remove());
        });
        menu.addEventListener('keydown', e => {
            const index = items.indexOf(document.activeElement);
            const keys = { ArrowDown: (index + 1) % items.length, ArrowUp: (index + items.length - 1) % items.length,
                Home: 0, End: items.length - 1 };
            if (e.key === 'Tab') { close(); return; }
            if (e.key !== 'Escape' && !Object.hasOwn(keys, e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') close();
            else items[keys[e.key]].focus();
        });
        menu.append(...items);
        document.body.append(menu);
        trigger.setAttribute('aria-expanded', 'true');
        view.closeMenu = () => menu.hidePopover();
        menu.showPopover();
        const rect = trigger.getBoundingClientRect();
        const x = point?.clientX || rect.left, y = point?.clientY || rect.bottom;
        menu.style.left = Math.max(8, Math.min(x, w.innerWidth - menu.offsetWidth - 8)) + 'px';
        menu.style.top = Math.max(8, Math.min(y, w.innerHeight - menu.offsetHeight - 8)) + 'px';
        items[0].focus();
    }

    function archiveRow(owner, archived) {
        const wrapper = element('div', '', 'chat-archivio-riga');
        const row = button('select-chat', '', 'chat-archivio-voce', () => showConversation(owner, archived), 'MessageSquare');
        const more = button('chat-actions', '', 'chat-archivio-icona', () => openMenu(owner, archived, more), 'Ellipsis');
        const name = element('span');
        const labelRow = () => {
            name.textContent = row.title = conversationTitle(owner);
            more.title = t('chm_actions', 'Azioni per {name}', { name: row.title });
            more.setAttribute('aria-label', more.title);
        };
        labelRow();
        if (owner === session) view.labelCurrent = labelRow;
        row.append(name);
        row.setAttribute('aria-current', String(owner === session));
        row.setAttribute('aria-keyshortcuts', 'Shift+F10');
        wrapper.dataset.projectId = owner.projectId;
        for (const control of [row, more]) {
            control.setAttribute('aria-disabled', String(session.busy || !!owner.busy));
            control.setAttribute('aria-haspopup', 'menu');
            control.setAttribute('aria-expanded', 'false');
            control.addEventListener('contextmenu', event => {
                event.preventDefault();
                event.stopPropagation();
                openMenu(owner, archived, control, event);
            });
            control.addEventListener('keydown', event => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault();
                event.stopPropagation();
                openMenu(owner, archived, control);
            });
        }
        wrapper.append(row, more);
        return wrapper;
    }

    function renderArchive() {
        const ctx = w.MappAICostruisci.contestoChatMateriali();
        const target = ctx.classId && ctx.discipline ? targetKey(ctx) : '';
        if (!session.target && target) session.target = target;
        const title = session.name || session.title || '';
        view.title.readOnly = session.busy || !!session.vaultPath;
        if ((view.owner !== session || view.title.readOnly || document.activeElement !== view.title) && view.title.value !== title) {
            view.title.value = title;
        }
        view.rename.setAttribute('aria-disabled', String(!target || session.busy));
        view.archiveNew.setAttribute('aria-disabled', String(!target || session.busy));
        view.archiveOpen.hidden = !session.turns.some(turn => turn.saved);
        view.archiveOpen.setAttribute('aria-disabled', String(session.busy));
        // La bozza in memoria sostituisce la copia salvata. I vecchi salvataggi
        // senza flag erano esplicitamente archiviati e rimangono raggiungibili.
        const active = new Map();
        if (target && session.target === target) active.set(session.projectId, session);
        for (const draft of drafts.values()) if (draft.target === target) active.set(draft.projectId, draft);
        const archived = [];
        try {
            for (const row of readArchive()) {
                if (row?.target !== target || active.has(row.projectId)) continue;
                if (row.archived === false) active.set(row.projectId, row);
                else archived.push(row);
            }
            view.archiveAlert.hidden = true;
        } catch {
            view.archiveAlert.hidden = false;
        }
        const summary = row => [row.projectId, conversationTitle(row), row.vaultPath, row.busy];
        const signature = JSON.stringify([target, session.projectId, Array.from(active.values(), summary), archived.map(summary)]);
        if (signature === view.archiveSignature) return;
        view.closeMenu?.();
        const focused = document.activeElement;
        const focusId = view.archiveList.contains(focused) && focused.closest?.('.chat-archivio-riga')?.dataset.projectId;
        view.labelCurrent = null;
        const expanded = view.archiveTarget === target && view.archiveList.querySelector('details')?.open;
        view.archiveTarget = target;
        view.archiveSignature = signature;
        const rows = Array.from(active.values(), row => archiveRow(row, false));
        if (archived.length) {
            const group = element('details', '', 'chat-archivio-gruppo');
            group.open = Boolean(expanded);
            group.append(element('summary', t('chm_archive_group', 'Archiviate ({n})', { n: archived.length })),
                ...archived.map(row => archiveRow(row, true)));
            rows.push(group);
        }
        view.archiveList.replaceChildren(...rows);
        if (focusId) {
            const row = Array.from(view.archiveList.querySelectorAll('.chat-archivio-riga')).find(el => el.dataset.projectId === focusId);
            row?.querySelector(focused.dataset.action === 'chat-actions' ? '[data-action="chat-actions"]' : '[data-action="select-chat"]')?.focus();
        }
    }

    function submit(explain, selectedId) {
        if (w.mappaiOccupato?.()) {
            notify(session, t('chm_wait', 'Attendi il termine della generazione in corso.'), true);
            return;
        }
        // Segui il risultato anche per una conversione avviata da un turno precedente.
        // Se nel frattempo il docente scorre la cronologia, conserva il suo punto di lettura.
        view.followFrom = view.list.scrollTop;
        request(explain, undefined, selectedId);
    }

    function requestControls(input) {
        const api = w.MappAIChatMaterialiRichieste;
        const box = element('div', '', 'chat-materiali-richieste');
        const extra = element('div', '', 'chp-extra');
        const menu = element('select'), subject = element('input');
        const label = element('label', t('chm_topic', 'Argomento'), 'chp-topic');
        const suggestions = element('div', '', 'chp-suggestions');
        const option = (name, value) => { const o = element('option', name); o.value = value; return o; };
        const lang = () => w.MappAICostruisci.contestoChatMateriali().language;
        const catalogs = {};
        let previous = '', skeleton = '', filled = '', matches = [], argument = '', active = 0;
        label.append(subject); label.hidden = true;
        suggestions.id = 'chp-suggestions'; suggestions.hidden = true;
        suggestions.setAttribute('role', 'listbox');
        suggestions.setAttribute('aria-label', t('chm_presets', 'Preset'));
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-controls', suggestions.id);
        extra.append(label, suggestions); box.append(menu);
        function hide() {
            suggestions.hidden = true; matches = [];
            input.removeAttribute?.('aria-activedescendant');
        }
        function apply(record, topic = '') {
            if (session.busy || !record) return;
            const format = document.getElementById('mn-chat-formato');
            if (format) format.value = record.type;
            session.format = record.type; session.qr = !!record.qr; session.count = record.count ?? null;
            skeleton = record.template; previous = subject.value = topic;
            filled = session.draft = api.fill(record, topic);
            label.hidden = !skeleton.includes(api.topic);
            session.status = ''; session.error = false;
            hide(); render();
            if (topic) input.focus(); else subject.focus();
        }
        function reload() {
            const title = t('chm_prompt_menu', 'Prompt');
            const head = option(title, ''); head.disabled = true; head.hidden = true;
            menu.setAttribute('aria-label', title);
            menu.replaceChildren(head);
            for (const [kind, label] of [['preset', t('chm_presets', 'Preset')], ['personal', t('chm_personal', 'I miei prompt')]]) {
                let rows = [];
                try { rows = api.library(w.localStorage, kind, lang()).records; }
                catch (e) { session.status = e.message; session.error = true; }
                catalogs[kind] = rows;
                const group = element('optgroup');
                group.setAttribute('label', label);
                rows.forEach((r, i) => group.append(option(kind === 'preset' ? '/' + r.command + ' · ' + r.name : r.name, kind + ':' + i)));
                if (kind === 'personal') group.append(option(t('chm_save_draft', 'Salva la richiesta corrente…'), 'personal:new'));
                group.append(option(t('chm_manage', 'Gestisci'), kind + ':manage'));
                menu.append(group);
            }
            menu.value = '';
        }
        menu.addEventListener('change', () => {
            const [kind, value] = menu.value.split(':');
            menu.value = '';
            if (!value || session.busy) return;
            if (value !== 'new' && value !== 'manage') { apply(catalogs[kind][Number(value)]); return; }
            try {
                let draft;
                if (value === 'new') {
                    if (!session.draft.trim()) throw new Error(t('chm_write_first', 'Scrivi prima la richiesta da salvare.'));
                    const ctx = w.MappAICostruisci.contestoChatMateriali();
                    const plan = instructionPlan(session.draft, ctx.type, session, session.count);
                    draft = { type: ctx.type, template: api.topicTemplate(session.draft, previous) || session.draft,
                        qr: !!plan.qr, count: plan.count, angles: plan.angles };
                }
                w.MappAIChatPromptUI.manage({ kind, storage: w.localStorage, language: lang(), draft, onSave: reload });
            } catch (e) { notify(session, e.message, true); }
        });
        subject.addEventListener('input', () => {
            if (session.busy) return;
            if (session.draft !== filled) {
                const edited = session.draft.includes(api.topic) ? session.draft : api.topicTemplate(session.draft, previous);
                if (!edited) return;
                skeleton = edited;
            }
            previous = subject.value.trim();
            filled = session.draft = api.fill({ template: skeleton }, previous); render();
        });
        function highlight() {
            Array.from(suggestions.children).forEach((b, i) => b.setAttribute('aria-selected', String(i === active)));
            input.setAttribute('aria-activedescendant', 'chp-match-' + active);
            suggestions.children[active]?.scrollIntoView?.({ block: 'nearest' });
        }
        function changed() {
            const token = /^\/([\w-]*)(?:\s+([^\n]*))?$/.exec(input.value);
            if (!token || session.busy) { hide(); return; }
            const query = token[1].toLowerCase();
            matches = catalogs.preset.filter(r => r.command.startsWith(query));
            argument = token[2]?.trim() || '';
            if (argument) matches = matches.filter(r => r.command === query);
            active = 0; suggestions.hidden = false;
            if (!matches.length) {
                input.removeAttribute?.('aria-activedescendant');
                suggestions.replaceChildren(element('span', t('chm_no_preset', 'Nessun preset corrispondente.')));
                return;
            }
            suggestions.replaceChildren(...matches.map((r, i) => {
                const b = button('slash-prompt', '/' + r.command + ' · ' + r.name, '', () => apply(r, argument));
                b.id = 'chp-match-' + i; b.tabIndex = -1; b.setAttribute('role', 'option');
                b.addEventListener('pointerdown', e => e.preventDefault()); return b;
            }));
            highlight();
        }
        input.addEventListener('blur', hide);
        function key(event) {
            if (suggestions.hidden || event.isComposing || event.keyCode === 229 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
            if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return false;
            event.preventDefault(); event.stopPropagation();
            if (event.key === 'Escape') hide();
            else if (!matches.length) return true;
            else if (event.key === 'Enter') apply(matches[active], argument);
            else { active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length; highlight(); }
            return true;
        }
        function reset() { reload(); hide(); previous = filled = skeleton = subject.value = ''; label.hidden = true; }
        function setBusy(busy) { menu.disabled = subject.disabled = busy; if (busy) hide(); }
        return { box, extra, reset, changed, key, setBusy };
    }

    function mount(container) {
        if (!container || (host === container && view && container.contains(view.list))) return;
        const current = w.MappAICostruisci.contestoChatMateriali();
        const format = document.getElementById('mn-chat-formato');
        if (format && session.format && session.formatTarget === targetKey(current)) format.value = session.format;
        host = container;
        const box = element('section', '', 'chat-materiali');
        const title = element('input', '', 'chat-archivio-nome');
        title.type = 'text';
        title.maxLength = 100;
        title.setAttribute('aria-label', t('chm_conversation_title', 'Nome progetto'));
        title.setAttribute('placeholder', t('chm_conversation_title', 'Nome progetto'));
        title.setAttribute('data-i18n-placeholder', 'chm_conversation_title');
        title.addEventListener('input', () => {
            if (title.readOnly) return;
            session.name = title.value;
            view.labelCurrent?.();
        });
        title.addEventListener('change', () => {
            if (title.readOnly || !session.target) return;
            try { updateStored(session, row => { row.name = title.value.trim(); }); }
            catch (error) { archiveError(error); }
        });
        title.addEventListener('blur', () => { title.value = session.name?.trim() || session.title || ''; });
        title.addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (session.vaultPath) renameConversation(session);
            else title.blur();
        });
        const archive = element('aside', '', 'chat-archivio');
        archive.id = 'chat-archivio-conversazioni';
        const archiveTitle = element('h3', t('chm_conversations', 'Conversazioni'));
        archiveTitle.id = 'chat-archivio-titolo';
        archive.setAttribute('aria-labelledby', archiveTitle.id);
        const toggle = button('toggle-chat-archive', '', 'chat-archivio-icona', () => setArchiveOpen(archive.hidden), 'ChevronLeft');
        toggle.dataset.uiItem = 'nav.chevron';
        toggle.setAttribute('aria-controls', archive.id);
        function setArchiveOpen(open) {
            archive.hidden = !open;
            dialogue.inert = Boolean(open && narrow?.matches);
            const label = open ? t('chm_close_archive', 'Chiudi archivio conversazioni') : t('chm_open_archive', 'Apri archivio conversazioni');
            toggle.setAttribute('aria-expanded', String(open));
            toggle.setAttribute('aria-label', label);
            toggle.title = label;
        }
        const toolbar = element('div', '', 'chat-archivio-barra');
        const rename = button('rename-chat', '', 'chat-archivio-icona', () => {
            if (session.vaultPath) return renameConversation(session);
            title.focus(); title.select();
        }, 'Pencil');
        rename.setAttribute('aria-label', t('chm_rename_chat', 'Rinomina conversazione'));
        rename.title = t('chm_rename_chat', 'Rinomina conversazione');
        const archiveOpen = button('open-last-chat-material', t('chm_open_elabora', 'Apri in ELABORA'), 'chat-archivio-elabora', () => {
            const turn = session.turns.findLast(item => item.saved);
            if (turn) return archiveConversation(() => open(turn.id));
        }, 'ArrowUpRight');
        toolbar.append(title, rename, archiveOpen);
        const archiveNew = button('new-chat', '', 'chat-archivio-icona', () => {
            if (!session.target) startSession(getContext());
            selectSession(newSession(), session.target);
            if (narrow?.matches) setArchiveOpen(false);
            title.focus(); title.select();
        }, 'Plus');
        archiveNew.setAttribute('aria-label', t('chm_new_conversation', 'Nuova conversazione'));
        archiveNew.title = t('chm_new_conversation', 'Nuova conversazione');
        const heading = element('div', '', 'chat-archivio-testata');
        heading.append(archiveTitle, archiveNew);
        const archiveList = element('div', '', 'chat-archivio-elenco');
        const archiveAlert = element('p', t('chm_store_error', 'Impossibile aggiornare le conversazioni su questo dispositivo.'));
        archiveAlert.setAttribute('role', 'alert');
        archive.append(heading, archiveList, archiveAlert);
        const conversation = element('div', '', 'chat-materiali-conversazione');
        const usedPanel = element('aside', '', 'chat-materiali-fonti-usate');
        const usedTitle = element('h3', t('chm_used_sources', 'Fonti usate'), 'chat-materiali-fonti-titolo', 'chm_used_sources');
        usedTitle.id = 'chat-materiali-fonti-titolo';
        usedPanel.setAttribute('aria-labelledby', usedTitle.id);
        const usedList = element('ul', '', 'chat-materiali-fonti-elenco');
        usedPanel.append(usedTitle, usedList);
        const list = element('div', '', 'chat-materiali-turni');
        list.setAttribute('role', 'log');
        list.setAttribute('aria-label', t('chm_conversation', 'Conversazione sui materiali'));
        const label = element('label', t('chm_request', 'Messaggio'), 'sr-only', 'chm_request');
        const input = element('textarea', '', 'chat-materiali-input');
        input.id = 'chat-materiali-richiesta';
        input.rows = 1;
        input.setAttribute('placeholder', t('chm_placeholder', 'Scrivi un messaggio…'));
        input.setAttribute('data-i18n-placeholder', 'chm_placeholder');
        label.htmlFor = input.id;
        const picker = element('input');
        picker.setAttribute('type', 'file');
        picker.setAttribute('accept', '.pdf,.docx');
        picker.setAttribute('multiple', '');
        picker.hidden = true;
        let pickerOwner;
        const attach = button('attach', '', 'chat-materiali-allega', () => {
            const ctx = w.MappAICostruisci.contestoChatMateriali();
            pickerOwner = ctx.classId && ctx.discipline ? startSession(ctx) : session;
            picker.click();
        });
        attach.setAttribute('title', t('chm_attach', 'Allega PDF o DOCX'));
        attach.setAttribute('data-i18n-title', 'chm_attach');
        const plus = icon('Plus') || element('span', '+');
        plus.setAttribute('aria-hidden', 'true');
        attach.append(plus, element('span', t('chm_attach', 'Allega PDF o DOCX'), 'sr-only', 'chm_attach'));
        picker.addEventListener('cancel', () => { pickerOwner = null; });
        picker.addEventListener('change', () => {
            const picked = Array.from(picker.files || []);
            picker.value = '';
            const owner = pickerOwner;
            pickerOwner = null;
            if ((owner && owner !== session) || !picker.isConnected || session.busy || !picked.length) return;
            const ctx = w.MappAICostruisci.contestoChatMateriali();
            if (session.target && targetKey(ctx) !== session.target) { contextChanged(); return; }
            if (ctx.classId && ctx.discipline) session.target = targetKey(ctx);
            const key = file => JSON.stringify([w.electronAPI?.getPathForFile?.(file) || file.name, file.size, file.lastModified]);
            const known = new Set(session.usedFiles.concat(session.files).map(key));
            const added = [], rejected = [];
            for (const file of picked) {
                if (!/\.(pdf|docx)$/i.test(file.name)) { rejected.push(file.name); continue; }
                const id = key(file);
                if (known.has(id)) continue;
                known.add(id);
                added.push(file);
            }
            session.files = session.files.concat(added);
            const message = rejected.length ? t('chm_files_only', 'Puoi allegare solo file PDF o DOCX.') + ' ' + rejected.join(', ') : '';
            notify(session, message, !!rejected.length);
        });
        const attachments = element('ul', '', 'chat-materiali-allegati');
        const ask = button('ask', '', 'chat-materiali-spiega', () => submit(true));
        const arrow = icon('Send') || element('span', '', 'chat-freccia');
        arrow.setAttribute('aria-hidden', 'true');
        ask.title = t('chm_ask', 'Rispondi in chat');
        ask.setAttribute('data-i18n-title', 'chm_ask');
        ask.append(arrow, element('span', ask.title, 'sr-only', 'chm_ask'));
        const generate = button('generate', t('chm_generate', 'Genera materiale'), 'chat-materiali-genera',
            () => submit(false), 'Package', 'chm_generate');
        generate.dataset.uiItem = 'crea.genera';
        const controls = requestControls(input);
        input.addEventListener('input', () => {
            session.draft = input.value;
            if (!session.busy) { session.status = ''; session.error = false; }
            composerState();
            controls.changed();
        });
        input.addEventListener('keydown', event => {
            if (controls.key(event)) return;
            if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
                event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            event.stopPropagation();
            generate.click();
        });
        const actions = element('div', '', 'chat-materiali-azioni');
        actions.append(attach, controls.box, ask, generate);
        const composer = element('div', '', 'chat-materiali-composer');
        const plan = element('p', '', 'chat-materiali-distribuzione');
        composer.append(attachments, label, input, controls.extra, plan, actions, picker);
        const status = element('p', '', 'chat-materiali-stato');
        status.setAttribute('role', 'status');
        const body = element('div', '', 'chat-archivio-corpo');
        const dialogue = element('div', '', 'chat-archivio-dialogo');
        conversation.append(usedPanel, list);
        dialogue.append(toolbar, conversation, composer, status);
        body.append(toggle, archive, dialogue);
        setArchiveOpen(!narrow?.matches);
        body.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !dialogue.inert || event.defaultPrevented) return;
            event.preventDefault();
            setArchiveOpen(false);
            toggle.focus();
        });
        box.append(body);
        host.replaceChildren(box);
        view = { list, input, ask, generate, attach, attachments, usedPanel, usedList, status, plan, controls, rows: new Map(),
            title, rename, archiveNew, archiveOpen, archiveList, archiveAlert, setArchiveOpen };
        render();
        refreshProjects();
    }

    w.MappAIChatMateriali = Object.freeze({ mount, refresh: render, contextChanged, generate: (input, id) => request(false, input, id),
        ask: input => request(true, input), save, open });
})(window);
