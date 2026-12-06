'use strict';
// La lista di chi guarda in diretta (docs/spettatori-live.js): le parti pure, e i punti d'aggancio nella pagina.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../docs/spettatori-live.js');

const leggi = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('chiave: s_<uid> con soli caratteri sicuri', () => {
    assert.equal(S.chiave('AbC123'), 's_AbC123');
    assert.equal(S.chiave('a/b.c$d'), 's_abcd');
    assert.equal(S.chiave(null), 's_');
});

test('voci: solo gli spettatori con un battito fresco, uno per giocatore, in ordine di arrivo; i giocatori (p1, p2) e i dati strani non contano', () => {
    const adesso = 1_000_000;
    const nodo = {
        p1: adesso - 1000, p2: adesso - 2000,                                   // i giocatori: non sono spettatori
        s_a: { t: adesso - 5000, id: 'Lukiani' },
        s_b: { t: adesso - 80000, id: 'ilaria' },
        s_vecchio: { t: adesso - 95000, id: 'zeno' },                           // niente battito da più di 90 s
        s_doppio: { t: adesso - 1000, id: ' lukiani ' },                        // lo stesso giocatore con un'altra scheda
        s_senzaId: { t: adesso - 1000 },
        s_numero: adesso - 1000,
        s_testo: { t: 'x', id: 'pippo' },
        altro: { t: adesso, id: 'ciao' }
    };
    assert.deepEqual(S.voci(nodo, adesso), [{ chiave: 's_b', id: 'ilaria' }, { chiave: 's_a', id: 'lukiani' }]);
    assert.deepEqual(S.voci(null, adesso), []);
    assert.deepEqual(S.voci('x', adesso), []);
});

test('htmlCerchio: il colore del giocatore e il suo avatar dentro il cerchio; il testo non esce dall\'HTML', () => {
    const h = S.htmlCerchio({ chiave: 's_a', id: 'didi' }, { nome: 'Didi', color: '#ff93c8', avatar: 'immagini/a.png' });
    assert.match(h, /class="sp-cerchio"/);
    assert.match(h, /--sp-colore:#ff93c8/);
    assert.match(h, /<img src="immagini\/a\.png"/);
    assert.match(h, /title="Didi"/);
    const brutto = S.htmlCerchio({ id: 'x' }, { nome: '<script>', color: 'red;background:url(x)', avatar: '"><b>' });
    assert.doesNotMatch(brutto, /<script>|<b>/);
    assert.doesNotMatch(brutto, /;background/);
    const vuoto = S.htmlCerchio({ id: 'senza' }, {});
    assert.doesNotMatch(vuoto, /<img/);
    assert.match(vuoto, /--sp-colore:#ffbd44/, 'senza colore, quello di riserva');
});

test('monta: segna la presenza di chi guarda, disegna la lista dai battiti, e si ferma', () => {
    const scritture = [];
    const ascoltatori = [];
    let adesso = 1_000_000;
    const ref = percorso => ({
        set: v => { scritture.push(['set', percorso, v]); return Promise.resolve(); },
        remove: () => { scritture.push(['remove', percorso]); return Promise.resolve(); },
        onDisconnect: () => ({ remove: () => scritture.push(['onDisconnect', percorso]) }),
        on: (e, f) => ascoltatori.push([percorso, f]),
        off: () => scritture.push(['off', percorso]),
        once: () => Promise.resolve({ val: () => ({ color: '#abc', avatar: 'a.png' }) })
    });
    const db = { ref };
    const timer = [];
    const win = {
        firebase: { database: { ServerValue: { TIMESTAMP: 'ORA' } } },
        setInterval: (f, ms) => { timer.push({ f, ms }); return timer.length; }, clearInterval() {},
        addEventListener() {}, removeEventListener() {}, document: { visibilityState: 'visible' }
    };
    const contenitore = { hidden: true, innerHTML: '' };
    const m = S.monta(win, { db, id: 'p1', io: { uid: 'U1', id: 'didi' }, contenitore });
    assert.deepEqual(scritture[0], ['onDisconnect', 'partite/p1/presenza/s_U1']);
    assert.deepEqual(scritture[1], ['set', 'partite/p1/presenza/s_U1', { t: 'ORA', id: 'didi' }]);
    assert.ok(timer.some(t => t.ms === 30000), 'un battito ogni 30 secondi');
    const [percorso, alCambio] = ascoltatori[0];
    assert.equal(percorso, 'partite/p1/presenza');
    const ora = Date.now();
    alCambio({ val: () => ({ p1: ora, s_U1: { t: ora, id: 'didi' }, s_U2: { t: ora, id: 'ilaria' } }) });
    assert.equal(contenitore.hidden, false);
    assert.match(contenitore.innerHTML, /Watching live · 2/);
    assert.equal((contenitore.innerHTML.match(/class="sp-cerchio"/g) || []).length, 2);
    alCambio({ val: () => null });
    assert.equal(contenitore.hidden, true);
    m.ferma();
    assert.ok(scritture.some(s => s[0] === 'remove' && s[1] === 'partite/p1/presenza/s_U1'), 'chi se ne va si toglie');
    // chi non è loggato guarda senza comparire
    const prima = scritture.length;
    S.monta(win, { db, id: 'p1', io: null, contenitore });
    assert.ok(!scritture.slice(prima).some(s => s[0] === 'set'));
    // senza i pezzi non fa niente
    assert.doesNotThrow(() => S.monta(null, {}).ferma());
});

test('battle.html e battle-ui agganciano la lista (sotto lo schermo, accanto alle reazioni), con lo stile del tema', () => {
    const html = leggi('docs/battle.html');
    assert.match(html, /<div class="sp-barra" id="spettatori"[^>]*hidden><\/div>/);
    assert.match(html, /<script src="spettatori-live\.js"><\/script>/);
    const ui = leggi('docs/battle-ui.js');
    assert.equal((ui.match(/avviaSpettatori\(id\);/g) || []).length, 2, 'match ufficiale e amichevole');
    assert.match(ui, /if \(!mioLato && window\.firebase && firebase\.auth\)/, 'si segna solo chi guarda');
    assert.match(ui, /let spettatoriLive = null;/);
    assert.match(leggi('docs/reazioni-live.css'), /\.sp-cerchio \{[^}]*border: 3px solid var\(--sp-colore[^}]*border-radius: 50%/);
    assert.match(leggi('docs/reazioni-live.css'), /\.sp-barra \{[^}]*width: fit-content[^}]*margin: 10px auto 0/, 'larga quanto basta per chi c\'è');
});

test('reazioni: i tasti stanno tutti sulla stessa riga (si stringono invece di andare a capo)', () => {
    const css = leggi('docs/reazioni-live.css');
    assert.match(css, /\.rz-tasti \{[^}]*flex-wrap: nowrap[^}]*max-width: 640px/);
    assert.match(css, /\.rz-btn \{[^}]*flex: 0 1 auto; min-width: 0/);
});

test('per chi gioca la lista sta nell\'insegna in alto (i comandi sotto lo schermo non scorrono)', () => {
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /if \(mioLato && insegna && \$\('spettatori'\)\.parentNode !== insegna\) \{ insegna\.append\(\$\('spettatori'\)\); \$\('spettatori'\)\.classList\.add\('sp-insegna'\); \}/);
    assert.match(leggi('docs/reazioni-live.css'), /\.sp-barra\.sp-insegna \{[^}]*margin: 0 0 0 auto/);
});
