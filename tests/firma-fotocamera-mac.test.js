'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const plist = require('plist');
const { mac } = require('../package.json').build;

test('Mac · la fotocamera dei cartoncini ha una descrizione e supporta Continuity', () => {
    assert.match(mac.extendInfo.NSCameraUsageDescription, /fotocamera.*cartoncini/i);
    assert.equal(mac.extendInfo.NSCameraUseContinuityCameraDeviceType, true);
    assert.notEqual(mac.hardenedRuntime, false);
});

test('Mac · app e helper aggiungono al profilo Electron solo il permesso fotocamera', () => {
    const leggi = file => plist.parse(fs.readFileSync(file, 'utf8'));
    const base = leggi(require.resolve('app-builder-lib/templates/entitlements.mac.plist'));
    const attesi = { ...base, 'com.apple.security.device.camera': true };
    for (const chiave of ['entitlements', 'entitlementsInherit']) {
        assert.equal(mac[chiave], 'build/entitlements.mac.plist', chiave);
        const effettivi = leggi(path.join(__dirname, '..', mac[chiave]));
        assert.deepEqual(effettivi, attesi, chiave);
        assert.ok(!effettivi['com.apple.security.device.audio-input']);
    }
});
