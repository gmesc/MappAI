/* Finestra condivisa dal compositore e dall'anteprima di progetto. */
(function (w) {
    'use strict';
    function manage({ kind, language, storage, draft, onSave }) {
        const api = w.MappAIChatMaterialiRichieste;
        const library = api.library(storage, kind, language);
        const rows = library.records.map(r => ({ ...r }));
        const personal = kind === 'personal';
        const tr = (it, en) => /^en/i.test(language) ? en : it;
        const node = (tag, text, cls) => {
            const el = document.createElement(tag);
            if (cls) el.className = cls;
            if (text) el.textContent = text;
            return el;
        };
        const action = (label, text, fn) => {
            const b = node('button', text);
            b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
            b.addEventListener('click', fn);
            return b;
        };
        const dialog = node('dialog', '', 'chp-dialog');
        const title = personal ? tr('Gestisci i miei prompt', 'Manage my prompts') : tr('Gestisci preset', 'Manage presets');
        dialog.setAttribute('aria-label', title);
        const header = node('header'), body = node('div', '', 'chp-body'), nav = node('nav');
        const editor = node('section', '', 'chp-editor'), items = node('div', '', 'chp-items');
        const error = node('p', '', 'chp-error');
        error.setAttribute('role', 'alert');
        const close = () => dialog.close();
        dialog.addEventListener('close', () => dialog.remove());
        const ok = action(tr('Salva modifiche', 'Save changes'), '✓', () => {
            try {
                library.commit(rows);
                close(); onSave?.();
            } catch (e) { error.textContent = e.message; }
        });
        ok.className = 'chp-ok';
        header.append(node('h2', title), action(tr('Annulla', 'Cancel'), '×', close), ok);
        for (const [b, glyph] of [[header.querySelector('button'), 'X'], [ok, 'Check']]) {
            if (w.lucide?.[glyph]) b.replaceChildren(w.lucide.createElement(w.lucide[glyph], { width: 20, height: 20, 'aria-hidden': 'true' }));
        }
        let index = 0;
        const newName = base => {
            let name = base, i = 2;
            while (rows.some(r => r.name === name)) name = base + ' ' + i++;
            return name;
        };
        const newCommand = base => {
            let cmd = base, i = 2;
            while (rows.some(r => r.command === cmd)) cmd = base + '-' + i++;
            return cmd;
        };
        function add(record) {
            rows.push(record); index = rows.length - 1;
            draw(); editor.querySelector('input')?.focus();
        }
        const defaultName = tr('Nuovo prompt', 'New prompt');
        nav.append(action(defaultName, tr('+ Nuovo prompt', '+ New prompt'), () => add({
            name: newName(defaultName), command: personal ? undefined : newCommand('prompt'),
            template: api.topic, type: 'open'
        })), items);
        function selectRow(i) {
            index = i;
            draw();
            (items.querySelector('[aria-current]') || nav.querySelector('button'))?.focus();
        }
        function list() {
            items.replaceChildren(...rows.map((r, i) => {
                const b = action(r.name || defaultName, r.name || defaultName, () => selectRow(i));
                if (i === index) b.setAttribute('aria-current', 'true');
                if (!personal) b.append(node('small', '/' + r.command));
                return b;
            }));
        }
        function field(label, control) {
            const wrap = node('label');
            wrap.append(node('span', label), control); return wrap;
        }
        function draw() {
            error.textContent = ''; list(); editor.replaceChildren();
            const r = rows[index];
            if (!r) { editor.append(node('p', tr('Nessun prompt salvato.', 'No saved prompts.'))); return; }
            const name = node('input'), type = node('select'), text = node('textarea');
            name.value = r.name; text.value = r.template; text.rows = 5;
            const types = { mc: tr('Scelta multipla', 'Multiple choice'), tf: tr('Vero/Falso', 'True/False'),
                open: tr('Domande aperte', 'Open questions'), flashcards: 'Flashcard', summary: tr('Sintesi', 'Summary') };
            for (const key of api.formats) { const o = node('option', types[key]); o.value = key; type.append(o); }
            type.value = r.type;
            name.addEventListener('input', () => { r.name = name.value; list(); });
            type.addEventListener('change', () => { r.type = type.value; if (r.type !== 'mc') r.qr = false; });
            text.addEventListener('input', () => { r.template = text.value; });
            editor.append(field(tr('Nome', 'Name'), name), field(tr('Formato', 'Format'), type));
            if (!personal) {
                const cmd = node('input'); cmd.value = r.command;
                cmd.addEventListener('input', () => { r.command = cmd.value.trim().replace(/^\//, ''); list(); });
                editor.append(field(tr('Comando /', 'Slash command'), cmd));
            }
            editor.append(field(tr('Testo del prompt', 'Prompt text'), text));
            if (r === draftRow && !text.value.includes(api.topic)) {
                const sub = node('input');
                const replace = () => {
                    const template = api.topicTemplate(text.value, sub.value);
                    if (!template) { error.textContent = tr('Scrivi le parole esatte da sostituire.', 'Enter the exact words to replace.'); return; }
                    r.template = text.value = template; draw(); editor.querySelector('textarea')?.focus();
                };
                editor.append(field(tr('Argomento da sostituire', 'Topic to replace'), sub),
                    action(tr('Sostituisci', 'Replace'), tr('Sostituisci', 'Replace'), replace));
            }
            editor.append(node('small', tr('Usa {argomento} nel punto da completare in chat.', 'Use {argomento} where the topic belongs.')));
            const tools = node('div', '', 'chp-tools');
            tools.append(action(tr('Clona prompt', 'Clone prompt'), tr('Clona', 'Clone'), () => add({
                ...r, id: undefined, name: newName(r.name + tr(' · copia', ' · copy')),
                command: personal ? undefined : newCommand(r.command + '-2')
            })), action(tr('Elimina prompt', 'Delete prompt'), tr('Elimina', 'Delete'), () => {
                rows.splice(index, 1); selectRow(Math.max(0, index - 1));
            }));
            editor.append(tools);
        }
        const draftRow = draft && { ...draft, name: newName(defaultName) };
        if (draftRow) { rows.push(draftRow); index = rows.length - 1; }
        body.append(nav, editor); dialog.append(header, body, error);
        document.body.append(dialog); draw(); dialog.showModal();
        return dialog;
    }
    w.MappAIChatPromptUI = { manage };
})(window);
