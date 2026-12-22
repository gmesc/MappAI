/* Azioni PDF condivise dalle toolbar, dalle console e dal portale LIVE. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./mappai-files-core'));
    else root.MappAINomePdf = factory(root);
}(typeof window !== 'undefined' ? window : globalThis, function (root, files) {
    'use strict';

    function limita(testo, byte) {
        const encoder = new TextEncoder();
        let risultato = '';
        for (const carattere of testo) {
            const n = encoder.encode(carattere).length;
            if (n > byte) break;
            byte -= n;
            risultato += carattere;
        }
        return risultato.trimEnd();
    }

    function componi(proposto, personale) {
        const core = files || root.MappAIFilesCore;
        const pulisci = s => core.safeName(String(s || '').trim().replace(/(?:\.pdf)+$/i, ''), '').replace(/^\.+\s*/, '');
        const aggiunta = limita(pulisci(personale), 120);
        const coda = aggiunta ? ' - ' + aggiunta : '';
        const proposta = pulisci(proposto) || 'MappAI';
        const sicuro = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(proposta) ? '_' + proposta : proposta;
        const base = limita(sicuro, 251 - new TextEncoder().encode(coda).length);
        return base + coda + '.pdf';
    }

    const t = (key, italiano) => typeof root.t === 'function' ? root.t(key, italiano) : italiano;

    async function scegliParte(proposto) {
        const titolo = t('ui_salva_pdf', 'Salva PDF');
        const campo = t('pdf_nome_personale', 'Nome personale (facoltativo)');
        const motore = root.MappAIModal;
        if (!motore || !motore.open) {
            const valore = root.prompt(titolo + '\n' + componi(proposto) + '\n' + campo, '');
            return valore;
        }
        const r = await motore.open({
            titolo: titolo, icona: 'save', taglia: 's',
            sezioni: [{campi: [{id: 'nomePersonale', tipo: 'testo', etichetta: campo, valore: ''}]}],
            azioni: [
                {id: 'annulla', etichetta: t('mm_annulla', 'Annulla')},
                {id: 'salva', etichetta: t('mm_salva', 'Salva'), icona: 'save', ruolo: 'primario'}
            ],
            suApertura(box) {
                const input = box.querySelector('#mmf-nomePersonale');
                const nome = input.ownerDocument.createElement('output');
                nome.className = 'mm-hint de-nome-out';
                nome.dataset.nomePdf = '';
                nome.setAttribute('for', input.id);
                const aggiorna = () => { nome.textContent = componi(proposto, input.value); };
                input.addEventListener('input', aggiorna);
                aggiorna();
                (input.closest('.mm-campo-riga') || input.parentNode).append(nome);
            }
        });
        return r && r.azione === 'salva' ? String(r.valori.nomePersonale || '') : null;
    }

    async function scegli(proposto) {
        const parte = await scegliParte(proposto);
        return parte === null ? null : componi(proposto, parte);
    }

    function contenuto() {
        return '<span>PDF</span><svg class="mm-pdf-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    }

    let attivo;
    let sequenza = 0;
    const collegamenti = new WeakMap();

    function apri(trigger, azione) {
        const apertoQui = attivo?.trigger === trigger;
        attivo?.chiudi(false);
        if (apertoQui || trigger.disabled) return;
        const doc = trigger.ownerDocument, win = doc.defaultView;
        const menu = doc.createElement('div');
        menu.className = 'mm-pdf-menu';
        menu.id = 'mm-pdf-menu-' + ++sequenza;
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'PDF');
        menu.setAttribute('popover', 'manual');
        trigger.setAttribute('aria-expanded', 'true');
        trigger.setAttribute('aria-controls', menu.id);
        const eventi = new win.AbortController();

        function chiudi(ripristina) {
            eventi.abort();
            menu.remove();
            trigger.setAttribute('aria-expanded', 'false');
            trigger.removeAttribute('aria-controls');
            attivo = null;
            if (ripristina && trigger.isConnected) trigger.focus({preventScroll: true});
        }
        attivo = {trigger, chiudi};
        const opzioni = [
            ['salva', t('mm_salva', 'Salva'), t('pdf_personalizza_nome', 'Personalizza il nome')],
            ['scarica', t('pdf_scarica', 'Scarica'), root.electronAPI?.scaricaPdf
                ? t('pdf_download_diretto', 'Nella cartella Download con il nome proposto')
                : t('pdf_nome_proposto', 'Usa il nome proposto')]
        ];
        for (const [modo, testo, descrizione] of opzioni) {
            const voce = doc.createElement('button');
            const titolo = doc.createElement('span');
            const dettaglio = doc.createElement('small');
            voce.type = 'button';
            voce.setAttribute('role', 'menuitem');
            voce.tabIndex = -1;
            titolo.id = menu.id + '-' + modo;
            titolo.textContent = testo;
            dettaglio.id = titolo.id + '-dettaglio';
            dettaglio.textContent = descrizione;
            voce.setAttribute('aria-labelledby', titolo.id);
            voce.setAttribute('aria-describedby', dettaglio.id);
            voce.append(titolo, dettaglio);
            voce.addEventListener('click', event => {
                event.stopPropagation();
                chiudi(true);
                Promise.resolve().then(() => azione(modo)).catch(errore => {
                    const messaggio = errore?.message || t('de_pdf_ko', 'Impossibile creare il PDF.');
                    if (typeof root.showToast === 'function') root.showToast(messaggio, 'error');
                    else root.alert(messaggio);
                });
            });
            menu.append(voce);
        }
        (trigger.closest('dialog[open], .mm-box') || doc.body).append(menu);
        menu.showPopover?.({source: trigger});
        menu.firstElementChild.focus({preventScroll: true});
        menu.addEventListener('keydown', event => {
            const ultimo = menu.lastElementChild, primo = menu.firstElementChild;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); chiudi(true); }
            else if (event.key === 'Tab') chiudi(true);
            else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
                event.preventDefault(); event.stopPropagation();
                const prossimo = event.key === 'Home' ? primo : event.key === 'End' ? ultimo : doc.activeElement === primo ? ultimo : primo;
                prossimo.focus();
            }
        });
        const ascolta = {capture: true, signal: eventi.signal};
        doc.addEventListener('pointerdown', event => {
            if (!menu.contains(event.target) && !trigger.contains(event.target)) chiudi(false);
        }, ascolta);
        doc.addEventListener('focusin', event => {
            if (!menu.contains(event.target) && !trigger.contains(event.target)) chiudi(false);
        }, ascolta);
        // Un tocco nel foglio in iframe sposta il focus in un altro document.
        win.addEventListener('blur', () => chiudi(false), {signal: eventi.signal});
        win.addEventListener('resize', () => chiudi(true), ascolta);
        doc.addEventListener('scroll', event => { if (!menu.contains(event.target)) chiudi(true); }, ascolta);
    }

    function collega(trigger, azione, etichetta = trigger) {
        etichetta.innerHTML = contenuto();
        trigger.setAttribute('data-menu-pdf', '');
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        collegamenti.set(trigger, azione);
        trigger.removeEventListener('click', suClick);
        trigger.addEventListener('click', suClick);
        return trigger;
    }
    function suClick(event) {
        event.preventDefault();
        event.stopPropagation();
        apri(event.currentTarget, collegamenti.get(event.currentTarget));
    }
    if (root.document?.addEventListener) root.document.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const trigger = event.target.closest?.('[data-menu-pdf][aria-haspopup="menu"]');
        if (!trigger || trigger.disabled) return;
        event.preventDefault();
        trigger.click();
        if (event.key === 'ArrowUp') root.document.getElementById(trigger.getAttribute('aria-controls'))?.lastElementChild.focus();
    });

    async function scarica(nome, dati) {
        nome = componi(nome);
        let bytes;
        if (typeof dati === 'string') {
            bytes = Uint8Array.from(root.atob(dati.replace(/^data:application\/pdf(?:;[^,;]+)*;base64,/i, '')), c => c.charCodeAt(0));
        } else if (typeof dati?.arrayBuffer === 'function') bytes = new Uint8Array(await dati.arrayBuffer());
        else if (ArrayBuffer.isView(dati)) bytes = new Uint8Array(dati.buffer, dati.byteOffset, dati.byteLength);
        else bytes = new Uint8Array(dati);
        if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new Error(t('de_pdf_ko', 'Impossibile creare il PDF.'));
        if (root.electronAPI?.scaricaPdf) {
            const r = await root.electronAPI.scaricaPdf({nome, bytes});
            if (!r?.ok) throw new Error(r?.error || t('de_pdf_ko', 'Impossibile creare il PDF.'));
            return r;
        }
        const url = root.URL.createObjectURL(new root.Blob([bytes], {type:'application/pdf'}));
        const link = root.document.createElement('a');
        link.href = url;
        link.download = nome;
        root.document.body.append(link);
        link.click();
        link.remove();
        root.setTimeout(() => root.URL.revokeObjectURL(url), 60000);
        return {ok: true, nome};
    }
    async function scaricaDaVault(nome, {vaultPath, relPath}) {
        const api = root.electronAPI;
        if (api?.scaricaPdf) {
            const r = await api.scaricaPdf({nome: componi(nome), vaultPath, relPath});
            if (!r?.ok) throw new Error(r?.error || t('de_pdf_ko', 'Impossibile creare il PDF.'));
            return r;
        }
        const file = await api?.readVaultFile?.({vaultPath, relPath});
        if (!file?.ok) throw new Error(file?.error || t('de_pdf_ko', 'Impossibile creare il PDF.'));
        return scarica(nome, file.base64);
    }
    async function consegnaDocumento(modo, nome, pdf, record) {
        if (modo === 'salva' && record && root.MappAIStudyDocs?.save) {
            try {
                const id = root.MappAIStudyDocs.save({...record, title: nome.replace(/\.pdf$/i, ''), pdf: pdf.output('datauristring')});
                if (id) {
                    root.showToast?.(t('pdf_in_archivio', 'Versione salvata nei documenti di studio.'), 'success');
                    return {ok: true, nome, destinazione: 'archivio', id};
                }
            } catch (errore) {
                root.console?.warn('Archivio PDF:', errore);
            }
            const copia = await scarica(nome, pdf.output('blob'));
            root.showToast?.(t('pdf_archivio_copia', 'Archivio non disponibile. La copia è stata scaricata.'), 'warning');
            return copia;
        }
        return scarica(nome, pdf.output('blob'));
    }
    return {componi, scegli, scegliParte, contenuto, apri, collega, scarica, scaricaDaVault, consegnaDocumento};
}));
