'use strict';
// Il banco usa la stessa finestra e gli stessi permessi del comando di INSEGNA.
const { app } = require('electron');
const path = require('node:path');
const { apriScanner } = require('../../public/quiz-cartoncini/finestra.cjs');

app.setName('MappAI Scanner');
const provaContinuity = app.commandLine.hasSwitch('prova-continuity');
const provaWifi = app.commandLine.hasSwitch('prova-wifi');
const provaBrowser = app.commandLine.hasSwitch('prova-browser');
const coppiaDiProva = provaContinuity || provaWifi || provaBrowser;
if (!app.commandLine.hasSwitch('user-data-dir')) {
    const profilo = provaWifi ? 'MappAI Cartoncini Wi-Fi' : provaContinuity ? 'MappAI Cartoncini 12 e 17' : 'MappAI Scanner Cartoncini';
    app.setPath('userData', path.join(app.getPath('appData'), provaBrowser ? 'MappAI Cartoncini Browser' : profilo));
}
app.whenReady().then(() => {
    const { Registro } = require('../../public/quiz-cartoncini/registro.cjs');
    const registro = new Registro(path.join(app.getPath('userData'), 'Cartoncini'));
    const ultima = registro.elenco()[0];
    const raccolta = ultima ? registro.leggi(ultima.id) : registro.crea({
        classeId: 'banco', classe: 'Classe di prova', materia: 'Prova', progetto: 'Scanner Mac',
        titolo: coppiaDiProva ? 'Sondaggio · Cartoncini 12 e 17' : 'Sondaggio di prova',
        allievi: coppiaDiProva ? ['Allievo 12', 'Allievo 17'] : [], domande: [{ testo: 'Quali attività scegli per ripassare?',
            opzioni: ['Leggere', 'Fare esercizi', 'Disegnare una mappa', 'Studiare in coppia'] }]
    }, coppiaDiProva ? [12, 17] : []);
    return apriScanner(registro, raccolta, { banco: true, provaBrowser });
}).catch(e => { console.error(e.message); app.exit(1); });
app.on('window-all-closed', () => app.quit());
