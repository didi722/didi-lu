'use strict';
// I sei cosmetici a tema insetti: sfondo Favo, nome Guscio, palchi Lucciole e Farfalle, cornice Ragnatela, entrata Sciame.
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/cosmetici.js');
const P = require('../docs/pagina-pubblica.js');
const EP = require('../docs/effetti-palco.js');

const docs = nome => fs.readFileSync(path.join(__dirname, '..', 'docs', nome), 'utf8');

const NUOVI = [
    ['sfondo-favo', 'sfondo', 250], ['nome-guscio', 'nome', 400], ['palco-lucciole', 'palco', 500],
    ['palco-farfalle', 'palco', 700], ['card-ragnatela', 'card', 500], ['entrata-sciame', 'entrata', 600]
];

test('i sei cosmetici a tema insetti sono in catalogo (sito e server identici) con tipo e prezzo', () => {
    for (const [id, tipo, prezzo] of NUOVI) {
        const c = C.perId(id);
        assert.ok(c, id);
        assert.equal(c.tipo, tipo, id);
        assert.equal(c.prezzo, prezzo, id);
        assert.ok(c.descr && c.nome, id);
    }
    assert.equal(docs('cosmetici.js'), fs.readFileSync(path.join(__dirname, '..', 'functions', 'cosmetici.js'), 'utf8'), 'functions/cosmetici.js è la copia di docs/cosmetici.js');
});

test('sfondo Favo: il motivo esiste nella pagina pubblica e disegna esagoni che si ripetono senza giunture', () => {
    assert.equal(P.MOTIVI.favo, 'Honeycomb');
    assert.equal(C.perId('sfondo-favo').motivo, 'favo');
    const sf = P.sfondoCss({ motivo: 'favo', colore: '#a7c957', forza: 2 }, '#31c489');
    assert.match(decodeURIComponent(sf.immagine), /<svg[^>]*viewBox='0 0 28 48\.5'/);
    assert.equal(sf.dimensione, '56px 97px');
    assert.equal(sf.periodo, 56);
});

test('nome Guscio: ha il suo sfumato iridescente nel foglio dei nomi', () => {
    const css = docs('effetti-pagina.css');
    assert.match(css, /\[data-effetto-nome="nome-guscio"\]\[data-testo\]::after \{ animation: ef-scorri/);
    assert.match(css, /\[data-effetto-nome="nome-guscio"\]\[data-testo\] \{\s*--ef-sfumato: linear-gradient\(90deg, #0a7a3f/);
});

test('palchi Lucciole e Farfalle: i granelli restano limitati e il lavoro per fotogramma non cresce', () => {
    for (const id of ['palco-lucciole', 'palco-farfalle']) {
        const chiamate = { n: 0 };
        const ctx = new Proxy({}, { get: (_, nome) => (nome === 'createRadialGradient' || nome === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => { chiamate.n++; }), set: () => true });
        const eff = EP.EFFETTI[id]({ w: 600, h: 400, u: 4, tela: () => ({}) });
        const giro = n => { chiamate.n = 0; for (let i = 0; i < n; i++) eff.frame(ctx, 0.016, i * 0.016); return chiamate.n / n; };
        const prima = giro(300);
        const dopo = giro(3000);
        assert.ok(prima > 0 && dopo < prima * 2, `${id}: ${dopo} chiamate per fotogramma contro ${prima}`);
    }
});
