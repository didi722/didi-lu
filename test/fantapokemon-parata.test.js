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

test('battle.html carica la parata; battle-ui la lancia (CPU e online) misurando le caselle PRIMA che la lobby sparisca: la lobby sparisce e la partita parte a sfocatura piena', () => {
    const html = leggi('docs/battle.html');
    assert.match(html, /<link rel="stylesheet" href="fanta-parata\.css">/);
    assert.match(html, /<script src="fanta-parata\.js"><\/script>/);
    const ui = leggi('docs/battle-ui.js');
    // contro la CPU: le caselle si misurano prima di tutto (un secondo "Ready" non fa niente), la lobby resta in vista e sparisce, con la partenza della partita, solo a sfocatura piena
    assert.match(ui, /async function iniziaFantaCpu\(\) \{\s*const f = cpu\.fanta;\s*if \(f\.partendo\) return;[^\n]*\n\s*f\.partendo = true;\s*fermaTimerFanta\(\);\s*const partenze = partenzeParataFanta\(\);/);
    assert.match(ui, /avviaParataFanta\(squadra, partenze, \(\) => \{ f\.partendo = false; nascondiLobby\(\); avviaFantaCpu\(\); \}\);/);
    assert.doesNotMatch(ui, /async function iniziaFantaCpu\(\) \{[\s\S]*?\n\}\n[\s\S]*?nascondiLobby\(\);\s*\n\s*avviaFantaCpu\(\)/, 'la lobby non sparisce prima della parata');
    // online: quando lo stato passa da lobby a in_corso (i due hanno finito) le caselle si misurano prima, e la lobby non sparisce finché non lo dice la parata
    assert.match(ui, /const parata = s === 'in_corso' && online\.statoPrima === 'lobby' && online\.info\.fanta && mioLato && online\.fanta/);
    assert.match(ui, /if \(s !== 'tra_set' && !parata\) nascondiLobby\(\);/);
    assert.match(ui, /if \(parata\) avviaParataFanta\(parata\.squadra, parata\.partenze, \(\) => \{ nascondiLobby\(\); ridisegnaComandi\(\); \}\);/);
    // lo schermo della partita misurato come sarà (con il layout della partita), poi rimesso quello della lobby nello stesso istante
    assert.match(ui, /const scena = \(\) => \{\s*const inLobby = document\.documentElement\.hasAttribute\('data-lobby-fanta'\);\s*if \(inLobby\) modoLobbyFanta\(false\);\s*const r = palco\(\);\s*if \(inLobby\) modoLobbyFanta\(true\);/);
    assert.match(ui, /return \{ left: dentro\(r\.left, r\.width, window\.innerWidth\), top: dentro\(r\.top, r\.height, window\.innerHeight\), width: r\.width, height: r\.height \};/, 'dentro la finestra anche se la pagina è scorsa');
    assert.match(ui, /try \{ dopoSfocatura\(\); \} catch \(errore\) \{ console\.error\(errore\); \}\s*[^\n]*\n\s*try \{ if \(document\.documentElement\.getAttribute\('data-modo'\) !== 'fit'\) \$\('palco'\)\.scrollIntoView\(\{ block: 'nearest' \}\); \}/, 'dove la pagina scorre, lo schermo della partita si porta in vista');
    assert.match(ui, /self\.FantaParata\.riproduci\(\{[\s\S]*?scena, palco, campo: \$\('campo'\), dopoSfocatura: avvia,\s*creaImmagine: spriteFanta,/);
    // le GIF della casella e il loro elemento (che sparisce quando il Pokémon parte)
    assert.match(ui, /return r\.width \? \{ left: r\.left, top: r\.top, width: r\.width, height: r\.height, img \} : null;/);
    // lo strato non prende i clic (solo lo sfondo, che salta la parata)
    const css = leggi('docs/fanta-parata.css');
    assert.match(css, /\.fp-strato \{[^}]*position: fixed[^}]*pointer-events: none/);
    assert.match(css, /\.fp-fondo \{[^}]*pointer-events: auto/);
    assert.match(css, /\.fp-fondo \{[^}]*backdrop-filter: blur\(/, 'la pagina dietro si sfoca');
    assert.match(css, /\.fp-nascondi \.innerbattle > :not\(\.backdrop\):not\(\.weather\) \{ opacity: 0 !important; \}/, 'dello schermo di Showdown si nasconde tutto tranne lo sfondo e il meteo');
});

test('le GIF dei Pokémon (lobby e parata) sono quelle che lo schermo di Showdown userà (PS.Dex.getSpriteData, per la generazione del formato); si ripiega sulle copie del sito', () => {
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /PS\.Dex\.getSpriteData\(specie, !dietro, \{ gen: generazioneDelFormato\(\) \}\)/);
    assert.match(ui, /function spriteFanta\(specie, dietro = false\) \{\s*const url = urlSpriteScena\(specie, dietro\);\s*if \(!url\) return spriteDelSito\(specie, dietro\);/);
    assert.match(ui, /img\.addEventListener\('error', \(\) => \{ img\.src = spriteDelSito\(specie, dietro\)\.src; \}, \{ once: true \}\);/, 'se la GIF non arriva, quella del sito');
    assert.match(ui, /locali && locali\.includes\(id\) \? el\('img', \{ alt: '', src: `sprites\/ani-back\/\$\{id\}\.gif` \}\) : sprite\(specie, true\)/, 'di spalle: prima quelle del sito');
    assert.equal((ui.match(/sprite: specie => spriteFanta\(specie\)/g) || []).length, 2, 'la lobby (CPU e online) usa le stesse GIF');
});

// ---- la sequenza intera, con un documento finto e un orologio a mano ----
function scenaFinta({ ricerca = true, vicini = true } = {}) {
    let ora = 0;
    const timer = [];
    const win = {
        Date: { now: () => ora }, console: { warn() {} },
        matchMedia: () => ({ matches: false }),
        setTimeout: (f, ms) => { const t = { f, a: ora + ms, id: timer.length + 1 }; timer.push(t); return t.id; },
        clearTimeout: id => { const t = timer.find(x => x.id === id); if (t) t.morto = true; }
    };
    const elemento = tag => {
        const e = {
            tag, className: '', classList: (c => ({ add: x => c.add(x), remove: x => c.delete(x), contains: x => c.has(x) }))(new Set()), figli: [], attrs: {}, ascoltatori: {}, animazioni: [], tolto: false, complete: true, naturalWidth: 60, naturalHeight: 60, alt: '', draggable: true,
            style: new Proxy({}, { set(t, k, v) { (e.cronologia ||= []).push([k, v]); t[k] = v; return true; } }),
            setAttribute(k, v) { this.attrs[k] = v; },
            append(...x) { this.figli.push(...x); },
            remove() { this.tolto = true; },
            addEventListener(t, f) { (this.ascoltatori[t] ||= []).push(f); },
            removeEventListener(t, f) { this.ascoltatori[t] = (this.ascoltatori[t] || []).filter(x => x !== f); },
            animate(tasti, opz) { const a = { tasti, opz, cancellata: false, cancel() { this.cancellata = true; } }; this.animazioni.push(a); return a; }
        };
        return e;
    };
    const doc = {
        documentElement: { animate() {} }, body: elemento('body'), createElement: elemento,
        addEventListener(t, f) { (this.ascoltatori[t] ||= []).push(f); }, removeEventListener(t, f) { this.ascoltatori[t] = (this.ascoltatori[t] || []).filter(x => x !== f); }, ascoltatori: {},
        defaultView: { getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }) }
    };
    const palco = { left: 250, top: 80, width: 440, height: 360, right: 690, bottom: 440 };
    // lo schermo di Showdown: le GIF di spalle dell'anteprima (come compaiono a partita iniziata, non prima)
    const specie = ['Furret', 'Mew', 'Swanna'];
    const campo = elemento('div');
    campo.querySelectorAll = () => (ricerca
        ? specie.map((nome, i) => ({ src: `https://play.pokemonshowdown.com/sprites/ani-back/${nome.toLowerCase()}.gif`, currentSrc: '', getBoundingClientRect: () => ({ left: 300 + i * 70, top: 300, width: 60, height: 60, right: 360 + i * 70, bottom: 360 }) }))
        : []);
    const eventi = [];
    const partenze = specie.map((nome, i) => ({ left: 100 + i * 70, top: 700, width: 60, height: 60, img: elemento('img') }));
    const opzioni = {
        doc, win, squadra: specie.map(nome => ({ specie: nome, nome })), partenze, scena: () => palco, palco: () => palco, campo,
        dopoSfocatura: () => eventi.push({ dopo: true, ora, campo: campo.classList.contains('fp-nascondi'), animazioni: doc.body.figli[0] ? doc.body.figli[0].figli.length : 0 }),
        creaImmagine: () => elemento('img'), idSprite: nome => nome.toLowerCase()
    };
    // l'orologio: scatta i timer in ordine, lasciando girare le continuazioni delle promesse
    const asciuga = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
    const avanza = async ms => {
        const fine = ora + ms;
        for (;;) {
            await asciuga();
            const t = timer.filter(x => !x.morto && !x.fatto && x.a <= fine).sort((a, b) => a.a - b.a)[0];
            if (!t) break;
            ora = Math.max(ora, t.a);
            t.fatto = true;
            t.f();
        }
        ora = fine;
        await asciuga();
    };
    return { win, doc, campo, opzioni, partenze, eventi, avanza, palco, specie, strato: () => doc.body.figli[0], orologio: () => ora };
}

test('riproduci: la lobby resta, i Pokémon escono dalle caselle; a sfocatura piena (una volta sola) la partita parte; lo schermo di Showdown resta invisibile finché non atterrano', async () => {
    const S = scenaFinta();
    const fine = P.riproduci(S.opzioni);
    let finita = false; fine.then(() => { finita = true; });
    await S.avanza(100);
    const strato = S.strato();
    assert.equal(strato.className, 'fp-strato');
    const fondo = strato.figli[0];
    assert.equal(fondo.className, 'fp-fondo');
    assert.equal(fondo.style.opacity, '0', 'all\'inizio la pagina non è ancora sfocata: la lobby si vede com\'è');
    assert.equal(S.campo.classList.contains('fp-nascondi'), true, 'Pokémon e barre dello schermo di Showdown nascosti (lo sfondo no): dietro non c\'è già l\'anteprima di quei Pokémon');
    assert.equal(S.eventi.length, 0, 'la partita non è ancora partita: la lobby resta in vista');
    // a ogni Pokémon la sua animazione di uscita, dalla casella (con un saltello) al centro dello schermo, e la sua casella si svuota
    const sprites = strato.figli.slice(1);
    assert.equal(sprites.length, 3);
    for (const sp of sprites) assert.ok(sp.animazioni.length >= 1);
    const salita = sprites[0].animazioni[0];
    assert.equal(salita.tasti.length, 4, 'casella → saltello → arco → primo piano');
    assert.equal(salita.tasti[0].translate, `${130 - 30}px ${760 - 60}px`, 'parte dai piedi della casella');
    assert.equal(salita.tasti[3].offset, 1);
    assert.equal(S.partenze[0].img.style.visibility, 'hidden', 'la GIF della casella sparisce quando il Pokémon parte');
    assert.equal(S.partenze[2].img.style.visibility, undefined, 'gli ultimi partono dopo');
    await S.avanza(300);
    assert.equal(S.partenze[2].img.style.visibility, 'hidden');
    assert.equal(S.eventi.length, 0, 'ancora in sfocatura');
    await S.avanza(500);
    assert.equal(S.eventi.length, 1, 'a sfocatura piena la partita parte');
    assert.ok(S.eventi[0].ora >= P.T.inizioSfoca + P.T.sfoca, 'dopo che la pagina si è sfocata');
    assert.equal(S.campo.classList.contains('fp-nascondi'), true, 'ancora nascosti');
    assert.equal(fondo.animazioni[0].tasti.opacity[1], 1, 'la sfocatura sale');
    await S.avanza(6000);
    assert.equal(finita, true);
    assert.equal(S.eventi.length, 1, 'la partita parte una volta sola');
    assert.equal(strato.tolto, true, 'lo strato si toglie');
    assert.equal(S.campo.classList.contains('fp-nascondi') || S.campo.classList.contains('fp-rivela'), false, 'lo schermo di Showdown torna com\'era');
    for (const p of S.partenze) assert.equal(p.img.style.visibility, '', 'e le GIF delle caselle');
    assert.equal(await fine, true);
});

test('riproduci: il giro di spalle e il viaggio vanno dove lo schermo di Showdown ha messo i Pokémon di spalle (anteprima); in mancanza, nella formazione di riserva', async () => {
    const S = scenaFinta();
    const fine = P.riproduci(S.opzioni);
    await S.avanza(8000);
    await fine;
    const sprites = S.strato().figli.slice(1);
    // 3 animazioni di salita... ma lo strato è già stato tolto: si guardano le animazioni create
    assert.equal(S.strato().tolto, true);
    sprites.forEach((sp, i) => {
        const viaggio = sp.animazioni[sp.animazioni.length - 1];
        assert.equal(viaggio.tasti.length, 3, 'partenza, arco, arrivo');
        const arrivo = viaggio.tasti[2];
        // i piedi di ogni GIF di spalle: centro in basso (300 + i*70 + 30, 360); la GIF è 60x60: l'angolo è piedi - (30, 60)
        assert.equal(arrivo.translate, `${300 + i * 70 + 30 - 30}px ${360 - 60}px`, `${S.specie[i]}: sul suo posto dell'anteprima`);
        assert.equal(arrivo.scale, 1, 'grande quanto lo sprite dell\'anteprima');
        assert.ok(viaggio.opz.delay === i * P.T.scaglioneViaggio, 'uno dopo l\'altro');
    });
    // con la ricerca che non trova niente (nessuna anteprima): la formazione di riserva
    const R = scenaFinta({ ricerca: false });
    const fineR = P.riproduci(R.opzioni);
    await R.avanza(9000);
    await fineR;
    const riserva = P.bersagliDiRiserva(R.palco, 3);
    R.strato().figli.slice(1).forEach((sp, i) => {
        const arrivo = sp.animazioni[sp.animazioni.length - 1].tasti[2];
        assert.equal(arrivo.translate, `${riserva[i].left + riserva[i].width / 2 - 30}px ${riserva[i].top + riserva[i].height - 60}px`);
    });
    assert.equal(R.eventi.length, 1);
    assert.equal(R.campo.classList.contains('fp-nascondi') || R.campo.classList.contains('fp-rivela'), false, 'anche allora lo schermo torna in vista');
});

test('riproduci: lo schermo di Showdown riappare con una dissolvenza mentre i Pokémon atterrano (non prima), e lo sfondo sfocato si dissolve', async () => {
    const S = scenaFinta();
    const fine = P.riproduci(S.opzioni);
    await S.avanza(2000);          // (tre Pokémon: la salita finisce a 1550 ms, il giro a 2210)
    assert.equal(S.campo.classList.contains('fp-nascondi'), true, 'ancora nascosto durante il giro');
    let rivelato = null;
    for (let t = 0; t < 4000 && rivelato === null; t += 50) {
        await S.avanza(50);
        if (S.campo.classList.contains('fp-rivela')) rivelato = S.orologio();
    }
    assert.ok(rivelato !== null, 'lo schermo riappare');
    assert.equal(S.campo.classList.contains('fp-nascondi'), false, 'e si rivela');
    await S.avanza(3000);
    await fine;
    const fondo = S.strato().figli[0];
    assert.deepEqual(fondo.animazioni.map(a => a.tasti.opacity), [[0, 1], [1, 0]], 'sale la sfocatura, poi si dissolve');
});

test('riproduci: un clic sullo sfondo (dopo il primo istante) o Esc salta la parata: la partita parte lo stesso, e tutto torna com\'era', async () => {
    // un doppio clic su "Ready" non la salta
    const A = scenaFinta();
    const fineA = P.riproduci(A.opzioni);
    await A.avanza(200);
    const clic = A.strato().figli[0].ascoltatori.click;
    assert.equal(clic.length, 1);
    clic[0]();
    await A.avanza(100);
    assert.equal(A.strato().tolto, false, 'nei primi 700 ms il clic non fa niente');
    await A.avanza(700);
    clic[0]();
    assert.equal(await fineA, true, 'saltata');
    assert.equal(A.eventi.length, 1, 'la partita è partita (anche se la sfocatura non era arrivata)');
    assert.equal(A.strato().tolto, true);
    assert.equal(A.campo.classList.contains('fp-nascondi') || A.campo.classList.contains('fp-rivela'), false);
    for (const p of A.partenze) assert.equal(p.img.style.visibility, '');
    assert.equal(A.doc.ascoltatori.keydown.length, 0, 'il tasto non è più ascoltato');
    // Esc
    const B = scenaFinta();
    const fineB = P.riproduci(B.opzioni);
    await B.avanza(1500);
    B.doc.ascoltatori.keydown.forEach(f => f({ key: 'a' }));
    await B.avanza(50);
    assert.equal(B.strato().tolto, false, 'un altro tasto no');
    B.doc.ascoltatori.keydown.forEach(f => f({ key: 'Escape' }));
    assert.equal(await fineB, true);
    assert.equal(B.eventi.length, 1);
    assert.equal(B.strato().tolto, true);
    assert.equal(B.campo.classList.contains('fp-nascondi') || B.campo.classList.contains('fp-rivela'), false);
});

test('riproduci: qualunque cosa succeda (GIF che non si crea, partita che dà errore) la partita parte una volta sola e la pagina torna com\'era', async () => {
    const S = scenaFinta();
    S.opzioni.creaImmagine = () => { throw new Error('niente GIF'); };
    await assert.rejects(P.riproduci(S.opzioni), /niente GIF/);
    assert.equal(S.eventi.length, 1, 'la partita parte lo stesso');
    assert.equal(S.strato().tolto, true);
    assert.equal(S.campo.classList.contains('fp-nascondi') || S.campo.classList.contains('fp-rivela'), false);
    // se è la partenza della partita a dare errore, la parata non si rompe
    const T = scenaFinta();
    let chiamate = 0;
    T.opzioni.dopoSfocatura = () => { chiamate++; throw new Error('boom'); };
    const fine = P.riproduci(T.opzioni);
    await T.avanza(9000);
    assert.equal(await fine, true);
    assert.equal(chiamate, 1);
    assert.equal(T.strato().tolto, true);
});

test('la fascia col fantateam è bassa (una riga) e il rettangolo di scelta prende lo spazio che resta', () => {
    const css = leggi('docs/style-battle.css');
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.palco \{ width: 100%; height: 570px; \}/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.comandi, html\[data-modo="fit"\]\[data-lobby-fanta\]:not\(\.app\) \.comandi \{ height: auto; \}/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.fanta-barra-team \{ display: flex; align-items: center;/);
    assert.match(css, /html\[data-lobby-fanta\]:not\(\.app\) \.fanta-casella \{ width: 62px; height: 62px;/);
});
