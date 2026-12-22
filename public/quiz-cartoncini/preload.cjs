'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('scannerQuiz', {
    paletteSalva: colori => ipcRenderer.invoke('cartoncini-palette-scanner', colori),
    paletteCambia: ricevi => ipcRenderer.on('cartoncini-palette', (_e, colori) => ricevi(colori)),
    apriClasse: () => ipcRenderer.invoke('cartoncini-apri-classe'),
    aggiornaVista: vista => ipcRenderer.send('cartoncini-regia-scanner', vista),
    retiHotspot: () => ipcRenderer.invoke('cartoncini-hotspot-reti'),
    salvaDispositivi: scelta => ipcRenderer.invoke('cartoncini-dispositivi', scelta),
    apriTelefono: () => ipcRenderer.invoke('cartoncini-telefono-apri'),
    offertaTelefono: ricevi => ipcRenderer.on('cartoncini-telefono-offerta', (_e, offerta) => ricevi(offerta)),
    rispostaTelefono: (id, sdp) => ipcRenderer.send('cartoncini-telefono-risposta', id, sdp),
    fermaTelefono: () => ipcRenderer.send('cartoncini-telefono-fine'),
    alQuiz: ricevi => ipcRenderer.on('scanner-quiz', (_evento, quiz) => ricevi(quiz)),
    salva: stato => ipcRenderer.sendSync('cartoncini-salva', stato),
    nuova: () => ipcRenderer.invoke('cartoncini-nuova'),
    importa: dati => ipcRenderer.invoke('cartoncini-importa', dati),
    riapri: id => ipcRenderer.invoke('cartoncini-riapri', id)
});
