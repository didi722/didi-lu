'use strict';
// La parata dei Pokémon scelti (docs/fanta-parata.js): tra la lobby e l'anteprima squadre i Pokémon vengono in primo piano, si girano di spalle e vanno al posto
// che l'anteprima dà loro. Qui le parti pure (dove stanno, a quali sprite dello schermo corrispondono) e i punti d'aggancio nella pagina; l'animazione vera si è guardata nel browser.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../docs/fanta-parata.js');

const leggi = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const PALCO = { left: 250, top: 80, width: 440, height: 360 };
const dentro = (x, y) => x >= PALCO.left && x <= PALCO.left + PALCO.width && y >= PALCO.top && y <= PALCO.top + PALCO.height;

test('primo piano: sei Pokémon in due file da tre, centrate nello schermo; la fila alta sopra quella bassa', () => {
    const piano = P.pianoPrimoPiano(PALCO, Array.from({ length: 6 }, () => ({ w: 80, h: 80 })));
    assert.equal(piano.length, 6);
    assert.ok(piano.every(p => dentro(p.x, p.y)), 'tutti dentro lo schermo');
    const alti = piano.slice(0, 3), bassi = piano.slice(3);
    assert.ok(alti.every(p => p.y === alti[0].y) && bassi.every(p => p.y === bassi[0].y), 'due file');
    assert.ok(alti[0].y < bassi[0].y);
    assert.deepEqual(alti.map(p => p.x), bassi.map(p => p.x), 'le colonne sono le stesse');
    assert.ok(Math.abs(alti[1].x - (PALCO.left + PALCO.width / 2)) < 0.01, 'quella in mezzo sta al centro');
    assert.ok(alti[0].x < alti[1].x && alti[1].x < alti[2].x);
});

test('primo piano: 4 Pokémon in due file da due, 3 in una fila sola; i grandi si riducono, i piccoli si ingrandiscono', () => {
    const quattro = P.pianoPrimoPiano(PALCO, Array.from({ length: 4 }, () => ({ w: 80, h: 80 })));
    assert.deepEqual(quattro.map(p => p.y), [quattro[0].y, quattro[0].y, quattro[2].y, quattro[2].y]);
    assert.ok(quattro[0].x < quattro[1].x && Math.abs((quattro[0].x + quattro[1].x) / 2 - (PALCO.left + PALCO.width / 2)) < 0.01, 'due file da due: centrate');
    const tre = P.pianoPrimoPiano(PALCO, Array.from({ length: 3 }, () => ({ w: 80, h: 80 })));
    assert.equal(new Set(tre.map(p => p.y)).size, 1, 'una fila sola');
    const misti = P.pianoPrimoPiano(PALCO, [{ w: 30, h: 30 }, { w: 200, h: 220 }, { w: 80, h: 80 }, { w: 80, h: 80 }, { w: 80, h: 80 }, { w: 80, h: 80 }]);
    assert.ok(misti[0].s > misti[1].s, 'il piccolo si ingrandisce più del grande');
    assert.ok(misti.every(p => p.s >= 0.45 && p.s <= 2.6), 'scale tra 0,45 e 2,6');
    // misure sconosciute: si usa un ripiego, senza NaN
    assert.ok(P.pianoPrimoPiano(PALCO, [{}, {}, {}]).every(p => Number.isFinite(p.s) && Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('anteprima di riserva: due file da tre in basso a sinistra, dentro lo schermo, grandi quanto lo schermo è scalato', () => {
    const r = P.bersagliDiRiserva(PALCO, 6);
    assert.equal(r.length, 6);
    assert.ok(r.every(b => dentro(b.left, b.top) && dentro(b.left + b.width, b.top + b.height)));
    assert.ok(r.every(b => b.left + b.width / 2 < PALCO.left + PALCO.width * 0.6), 'dalla parte del tuo lato (a sinistra)');
    assert.ok(r[0].top < r[3].top, 'la seconda fila è più in basso');
    const grande = P.bersagliDiRiserva({ ...PALCO, width: 880, height: 720 }, 6);
    assert.ok(grande[0].width > r[0].width, 'più grande se lo schermo è più grande');
    assert.equal(P.bersagliDiRiserva(PALCO, 4).length, 4);
});

test('abbinaBersagli: ogni Pokémon prende lo sprite di spalle con il suo nome di file, una volta sola; null dove manca', () => {
    const imm = [{ id: 'furret', left: 1 }, { id: 'arceus-ice', left: 2 }, { id: 'furret', left: 3 }];
    const r = P.abbinaBersagli(['arceus-ice', 'furret', 'furret', 'furret', 'mew'], imm);
    assert.deepEqual(r.map(x => x && x.left), [2, 1, 3, null, null], 'due Furret hanno i due sprite; il terzo e Mew niente');
    assert.deepEqual(P.abbinaBersagli(['a'], []), [null]);
    assert.deepEqual(P.abbinaBersagli(['a'], null), [null]);
});

test('idDaSrc: il nome del file della GIF, comunque sia l\'indirizzo', () => {
    assert.equal(P.idDaSrc('https://play.pokemonshowdown.com/sprites/ani-back/arceus-ice.gif'), 'arceus-ice');
    assert.equal(P.idDaSrc('sprites/ani-back/Mr-Mime.gif?x=1'), 'mr-mime');
    assert.equal(P.idDaSrc('https://play.pokemonshowdown.com/sprites/gen5-back/pikachu.png'), 'pikachu');
    assert.equal(P.idDaSrc(''), '');
    assert.equal(P.idDaSrc(null), '');
});

function campoFinto(immagini) {
    const doc = { defaultView: { getComputedStyle: img => img.stile || { visibility: 'visible', display: 'block', opacity: '1' } } };
    const img = (src, r, stile) => ({ src, currentSrc: src, getBoundingClientRect: () => ({ left: r[0], top: r[1], width: r[2], height: r[3], right: r[0] + r[2], bottom: r[1] + r[3] }), stile });
    return { doc, campo: { querySelectorAll: () => immagini.map(i => img(...i)) } };
}

test('immaginiDiSpalle: solo le GIF di spalle, visibili e dentro lo schermo', () => {
    const { doc, campo } = campoFinto([
        ['https://play.pokemonshowdown.com/sprites/ani-back/furret.gif', [300, 300, 60, 60]],
        ['https://play.pokemonshowdown.com/sprites/ani/mew.gif', [400, 100, 60, 60]],            // di faccia: l'avversario
        ['sprites/ani-back/sudowoodo.gif', [320, 360, 60, 70]],                                     // quelle del sito
        ['https://play.pokemonshowdown.com/sprites/gen5ani-back/swanna.gif', [330, 340, 50, 50]],
        ['https://play.pokemonshowdown.com/sprites/ani-back/nascosto.gif', [300, 300, 60, 60], { visibility: 'hidden', display: 'block', opacity: '1' }],
        ['https://play.pokemonshowdown.com/sprites/ani-back/trasparente.gif', [300, 300, 60, 60], { visibility: 'visible', display: 'block', opacity: '0' }],
        ['https://play.pokemonshowdown.com/sprites/ani-back/fuori.gif', [1200, 300, 60, 60]],       // fuori dallo schermo
        ['https://play.pokemonshowdown.com/sprites/ani-back/minuscolo.gif', [300, 300, 2, 2]]
    ]);
    const r = P.immaginiDiSpalle(doc, campo, PALCO);
    assert.deepEqual(r.map(x => x.id), ['furret', 'sudowoodo', 'swanna']);
    assert.deepEqual(r[0], { id: 'furret', left: 300, top: 300, width: 60, height: 60 });
    assert.deepEqual(P.immaginiDiSpalle(doc, null, PALCO), []);
});

test('riproduci: non parte senza animazioni del browser, con "riduci movimento" o senza Pokémon', async () => {
    const senzaAnimate = { documentElement: {}, body: { append() {} } };
    const win = { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout };
    const base = { win, squadra: [{ specie: 'Furret', nome: 'Furret' }], creaImmagine: () => ({}), idSprite: () => 'furret', palco: () => PALCO, partenze: [] };
    assert.equal(await P.riproduci({ ...base, doc: senzaAnimate }), false);
    const conAnimate = { documentElement: { animate() {} }, body: { append() {} } };
    assert.equal(await P.riproduci({ ...base, doc: conAnimate, squadra: [] }), false);
    assert.equal(await P.riproduci({ ...base, doc: conAnimate, win: { ...win, matchMedia: () => ({ matches: true }) } }), false);
    assert.equal(await P.riproduci({ ...base, doc: null }), false);
});

test('battle.html carica la parata; battle-ui la lancia (CPU e online) misurando le caselle PRIMA che la lobby sparisca, e la parata non tocca la partita', () => {
    const html = leggi('docs/battle.html');
    assert.match(html, /<link rel="stylesheet" href="fanta-parata\.css">/);
    assert.match(html, /<script src="fanta-parata\.js"><\/script>/);
    const ui = leggi('docs/battle-ui.js');
    // contro la CPU: caselle misurate, poi la lobby sparisce, poi la parata (lo sfondo c'è subito) e la partita
    assert.match(ui, /async function iniziaFantaCpu\(\) \{\s*const f = cpu\.fanta;\s*const partenze = partenzeParataFanta\(\);[\s\S]*?nascondiLobby\(\);/);
    assert.match(ui, /avviaParataFanta\(squadra, partenze\);[^\n]*\n\s*avviaFantaCpu\(\);/);
    // online: quando lo stato passa da lobby a in_corso (i due hanno finito), con le caselle misurate prima di nascondere la lobby
    assert.match(ui, /const parata = s === 'in_corso' && online\.statoPrima === 'lobby' && online\.info\.fanta && mioLato && online\.fanta/);
    assert.match(ui, /if \(parata\) avviaParataFanta\(parata\.squadra, parata\.partenze\);/);
    assert.match(ui, /self\.FantaParata\.riproduci\(\{[\s\S]*?campo: \$\('campo'\)/);
    assert.match(ui, /locali && locali\.includes\(id\) \? el\('img', \{ alt: '', src: `sprites\/ani-back\/\$\{id\}\.gif` \}\) : sprite\(specie, true\)/, 'di spalle: prima quelle del sito');
    // lo strato non prende i clic (solo lo sfondo, che salta la parata)
    const css = leggi('docs/fanta-parata.css');
    assert.match(css, /\.fp-strato \{[^}]*position: fixed[^}]*pointer-events: none/);
    assert.match(css, /\.fp-fondo \{[^}]*pointer-events: auto/);
    assert.match(css, /prefers-reduced-motion: reduce/);
});

test('la fascia col fantateam è bassa (una riga) e il rettangolo di scelta prende lo spazio che resta', () => {
    const css = leggi('docs/style-battle.css');
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.palco \{ width: 100%; height: 570px; \}/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.comandi, html\[data-modo="fit"\]\[data-lobby-fanta\]:not\(\.app\) \.comandi \{ height: auto; \}/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.fanta-barra-team \{ display: flex; align-items: center;/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.fanta-casella \{ width: 62px; height: 62px;/);
});
