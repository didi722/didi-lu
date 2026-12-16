'use strict';
// Vendere un cosmetico a metà prezzo: la Function, il tasto nello Shop e le regole del database.
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/cosmetici.js');
const N = require('../docs/negozio.js');

const leggi = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

test('la Function vendiCosmetico c\'è e passa dal negozio del server', () => {
    assert.match(leggi('functions', 'index.js'), /exports\.vendiCosmetico = negozio\('vendi'\);/);
    assert.equal(leggi('docs', 'cosmetici.js'), leggi('functions', 'cosmetici.js'));
});

test('Shop: il tasto "Sell" compare solo sulle voci comprate (non su quelle in uso da prima, non su quelle da comprare), con la metà del prezzo', () => {
    const stato = (posseduti, info = {}, pagina = {}) => ({ saldo: 1000, posseduti, info, pagina, anteprime: {}, stagioni: {}, occupato: false });
    const voce = (id, s) => { const c = C.perId(id); return N.voceHtml(c, s, { wallet: { posseduti: s.posseduti }, info: s.info, pagina: s.pagina }); };
    const comprata = voce('palco-farfalle', stato({ 'palco-farfalle': 1 }));
    assert.match(comprata, /data-ng="vendi" data-id="palco-farfalle"[^>]*>Sell · 350 🪙</);
    assert.match(comprata, /data-ng="equipa"/, 'resta anche Put on');
    assert.doesNotMatch(voce('palco-farfalle', stato({})), /data-ng="vendi"/, 'da comprare');
    assert.doesNotMatch(voce('aura-ghiaccio', stato({}, { aura: 'aura-ghiaccio' })), /data-ng="vendi"/, 'in uso da prima del negozio: non pagata');
    assert.match(voce('sfondo-favo', stato({ 'sfondo-favo': 1 })), /Sell · 125 🪙/);
    assert.match(voce('entrata-glitch', stato({ 'entrata-glitch': 1 })), /Sell · 400 🪙/);
});

test('Shop: toccando "Sell" si apre la conferma, che chiama vendiCosmetico', () => {
    const js = leggi('docs', 'shop.js');
    assert.match(js, /if \(ng === 'vendi'\) return chiediVendita\(C\.perId\(b\.dataset\.id\)\);/);
    assert.match(js, /N\.chiama\(window, 'vendiCosmetico', \{ id: c\.id \}\)/);
    assert.match(js, /That is half of the \$\{c\.prezzo\} 🪙 it costs\./);
    assert.match(js, /You are wearing it now: it will be taken off\./);
});

test('regole del database: ogni motivo a pagamento dello sfondo del catalogo è tra quelli protetti (senza, chiunque se lo scriverebbe)', () => {
    const regole = leggi('REGOLE-DATABASE.md');
    for (const c of C.CATALOGO.filter(x => x.tipo === 'sfondo')) assert.ok(regole.includes(`newData.val() != '${c.motivo}'`), `${c.id}: il motivo "${c.motivo}" non è nelle regole`);
});
