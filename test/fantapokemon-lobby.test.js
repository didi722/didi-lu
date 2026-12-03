'use strict';
// La lobby del fantapokémon (docs/fanta-lobby.js): il pannello dove si compone il fantateam subito prima del match.
//   - i crediti e i posti che restano, e cosa si può ancora comprare;
//   - il pool diviso in fasce, i più forti prima, di ogni Pokémon solo la GIF (le informazioni stanno nel tooltip);
//   - la fascia sotto lo schermo: le caselle del fantateam e, in basso, indietro di una scelta, Clear e Ready;
//   - "Ready" solo con una squadra completa e dentro i crediti; chi è pronto non cambia più nulla (ma può ritirare il "pronto");
//   - chi ha già giocato con il suo fantateam lo tiene o ne chiede uno nuovo (con una conferma, perché il vecchio si perde).
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../docs/fantapokemon.js');
const L = require('../docs/fanta-lobby.js');

// Un DOM minimo: elementi con classe, testo, attributi, figli e gestori di eventi
function creaDoc() {
    const crea = tag => {
        const e = {
            tag, figli: [], attributi: {}, gestori: {}, className: '',
            setAttribute(k, v) { this.attributi[k] = String(v); },
            getAttribute(k) { return k in this.attributi ? this.attributi[k] : null; },
            hasAttribute(k) { return k in this.attributi; },
            append(...x) { x.forEach(f => this.figli.push(typeof f === 'string' ? { tag: '#testo', testo: f, figli: [], get textContent() { return this.testo; } } : f)); },
            addEventListener(ev, f) { (this.gestori[ev] ||= []).push(f); },
            click() { if (this.hasAttribute('disabled')) return; (this.gestori.click || []).forEach(f => f()); }
        };
        Object.defineProperty(e, 'textContent', {
            get() { return this.tag === '#testo' ? this.testo : (this.proprio ?? '') + this.figli.map(f => f.textContent).join(''); },
            set(v) { this.proprio = String(v); this.figli = []; }
        });
        return e;
    };
    return { createElement: crea };
}
const tutti = (radice, pred, out = []) => { if (pred(radice)) out.push(radice); radice.figli.forEach(f => tutti(f, pred, out)); return out; };
const conClasse = (radice, c) => tutti(radice, e => (e.className || '').split(/\s+/).includes(c));
const bottone = (radice, testo) => tutti(radice, e => e.tag === 'button' && e.textContent.includes(testo))[0];

// Un pool di 20 Pokémon come lo dà il server (5 fasce, 2+3+4+5+6)
function dati(extra = {}) {
    const voci = [];
    F.PREDEFINITA.fasce.forEach((f, i) => {
        for (let k = 0; k < f.quota; k++) voci.push({
            id: `f${i}p${k}`, specie: `Specie${i}${k}`, tipi: ['Fire', 'Flying'], livello: 70 + i * 5 + k, fascia: i, prezzo: f.prezzo,
            abilita: 'Blaze', strumento: 'Leftovers', tera: i === 0 ? 'Fire' : '', mosse: ['Flamethrower', 'Roost', 'U-turn', 'Protect']
        });
    });
    return {
        ok: true, fase: 'costruzione', crediti: 36, squadra: 6,
        fasce: F.PREDEFINITA.fasce.map(f => ({ prezzo: f.prezzo, quota: f.quota })), tema: [], voci, scelti: [], spesa: 0, valida: false, ...extra
    };
}
const AZIONI = () => {
    const chiamate = [];
    const a = {};
    for (const n of ['scegli', 'indietro', 'svuota', 'conferma', 'annulla', 'tieni', 'armaNuova', 'disarmaNuova', 'nuova']) a[n] = (...x) => chiamate.push([n, ...x]);
    return { azioni: a, chiamate };
};
const sprite = specie => ({ tag: 'img', figli: [], className: 'gif', specie, textContent: '' });
const OPZIONI = (d, extra) => ({ dati: d, selezione: d.scelti || [], pronto: false, occupato: false, errore: '', nuovaArmata: false, sprite, ...extra });
// lo schermo (pannello) e la fascia sotto lo schermo (barra), con le stesse opzioni
const disegna = (d, extra = {}) => {
    const { azioni, chiamate } = AZIONI();
    const radice = L.pannello(creaDoc(), { ...OPZIONI(d, extra), azioni });
    return { radice, chiamate };
};
const disegnaBarra = (d, extra = {}) => {
    const { azioni, chiamate } = AZIONI();
    const radice = L.barra(creaDoc(), { ...OPZIONI(d, extra), azioni });
    return { radice, chiamate };
};

test('docs/ ha il file della lobby e funziona anche in Node (modulo UMD come gli altri)', () => {
    assert.equal(typeof L.pannello, 'function');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', 'fanta-lobby.js')));
});

test('conto: i crediti spesi e quelli che restano, e se la squadra è completa', () => {
    const d = dati();
    assert.deepEqual(L.conto(d, []), { spesa: 0, rimasti: 36, scelti: 0, completa: false, errori: ['Pick exactly 6 Pokémon (you have 0)'] });
    const scelta = ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'];     // 12 + 8 + 5 + 3 + 1 + 1
    const c = L.conto(d, scelta);
    assert.equal(c.spesa, 30);
    assert.equal(c.rimasti, 6);
    assert.equal(c.completa, true);
    assert.equal(L.conto(d, ['f0p0', 'f0p1', 'f1p0', 'f1p1', 'f2p0', 'f2p1']).completa, false, '12+12+8+8+5+5 = 50: troppo');
});

test('acquistabile: un Pokémon già scelto si può sempre restituire; uno nuovo se c\'è posto e bastano i crediti', () => {
    const d = dati();
    const v = id => d.voci.find(x => x.id === id);
    assert.equal(L.acquistabile(d, [], v('f0p0')), true);
    assert.equal(L.acquistabile(d, ['f0p0', 'f0p1'], v('f0p0')), true, 'già scelto: si restituisce');
    assert.equal(L.acquistabile(d, ['f0p0', 'f0p1'], v('f1p0')), true, '24 + 8 = 32');
    assert.equal(L.acquistabile(d, ['f0p0', 'f0p1', 'f1p0'], v('f1p1')), false, '32 + 8 = 40: sopra i crediti');
    assert.equal(L.acquistabile(d, ['f0p0', 'f0p1', 'f1p0'], v('f4p0')), true, '32 + 1');
    assert.equal(L.acquistabile(d, ['f4p0', 'f4p1', 'f4p2', 'f4p3', 'f4p4', 'f4p5'], v('f3p0')), false, 'la squadra è già piena');
});

test('fasceDelPool: dalla fascia più cara alla più economica, i più forti (livello più basso) prima', () => {
    const fasce = L.fasceDelPool(dati());
    assert.deepEqual(fasce.map(f => [f.indice, f.prezzo, f.voci.length]), [[0, 12, 2], [1, 8, 3], [2, 5, 4], [3, 3, 5], [4, 1, 6]]);
    const d = dati();
    d.voci.reverse();
    for (const f of L.fasceDelPool(d)) assert.deepEqual(f.voci.map(v => v.livello), f.voci.map(v => v.livello).slice().sort((a, b) => a - b));
});

test('il pannello: regole e crediti, una sezione per fascia, di ogni Pokémon solo la GIF (niente prezzo, livello, mosse: sono nel tooltip)', () => {
    const { radice } = disegna(dati());
    assert.doesNotMatch(radice.textContent, /You have 36 credits|Tap one to buy it|Hover \(or hold\)/, 'niente frase di istruzioni');
    assert.equal(conClasse(radice, 'fanta-fascia').length, 5);
    assert.equal(conClasse(radice, 'fanta-gif').length, 20);
    const titoli = conClasse(radice, 'fanta-fascia-titolo').map(t => t.textContent);
    assert.match(titoli[0], /^Band 1\s*12 credits each$/);
    assert.match(titoli[4], /^Band 5\s*1 credit each$/);
    assert.doesNotMatch(radice.textContent, /in your pool/, 'niente conteggio dei Pokémon della fascia');
    const gif = conClasse(radice, 'fanta-gif')[0];
    assert.equal(tutti(gif, e => e.tag === 'img').length, 1, 'la GIF del Pokémon');
    assert.equal(gif.textContent, '', 'nessun testo sopra la GIF: né nome, né livello, né mosse');
    assert.match(gif.getAttribute('aria-label'), /Specie00, level 70, 12 credits/, 'ai lettori di schermo si dice chi è');
    assert.equal(gif.getAttribute('data-id'), 'f0p0', 'da qui il tooltip ritrova il Pokémon');
    assert.equal(gif.getAttribute('aria-pressed'), 'false');
    assert.match(conClasse(radice, 'fanta-conto')[0].textContent, /36 credits left.*0\/6 Pokémon/);
    assert.equal(bottone(radice, 'Ready'), undefined, 'i tasti non sono più sullo schermo: stanno nella fascia sotto (barra)');
    assert.equal(tutti(radice, e => e.tag === 'button' && !(e.className || '').includes('fanta-gif')).length, 0);
});

test('una GIF si compra e si restituisce con un tocco; quelle che non ci stanno più nei crediti sono spente (ma il tooltip resta: non "disabled")', () => {
    let { radice, chiamate } = disegna(dati());
    conClasse(radice, 'fanta-gif')[0].click();
    assert.deepEqual(chiamate, [['scegli', 'f0p0']]);

    // due della fascia alta (24) + una da 8: le altre da 8 e da 12 non ci stanno
    ({ radice, chiamate } = disegna(dati({ scelti: ['f0p0', 'f0p1', 'f1p0'] })));
    const per = id => conClasse(radice, 'fanta-gif').find(c => c.getAttribute('data-id') === id);
    assert.equal(per('f0p0').getAttribute('aria-pressed'), 'true');
    assert.ok(per('f0p0').className.includes('scelta'));
    assert.equal(per('f0p0').getAttribute('aria-disabled'), null, 'quelli scelti si restituiscono');
    assert.equal(per('f1p1').getAttribute('aria-disabled'), 'true', '32 + 8 = 40');
    assert.equal(per('f1p1').hasAttribute('disabled'), false, 'un pulsante disabilitato non riceve il mouse: il tooltip del Pokémon non uscirebbe');
    assert.ok(per('f1p1').className.includes('troppo-caro'));
    per('f1p1').click();
    assert.deepEqual(chiamate, [], 'ma non si compra');
    assert.equal(per('f4p0').getAttribute('aria-disabled'), null, 'uno da 1 credito sì');
    per('f4p0').click();
    assert.deepEqual(chiamate, [['scegli', 'f4p0']]);
    assert.match(conClasse(radice, 'fanta-conto')[0].textContent, /4 credits left.*3\/6 Pokémon/);
});

test('con la squadra piena si può solo restituire: nessun altro Pokémon si compra', () => {
    const { radice } = disegna(dati({ scelti: ['f4p0', 'f4p1', 'f4p2', 'f4p3', 'f4p4', 'f4p5'] }));
    const per = id => conClasse(radice, 'fanta-gif').find(c => c.getAttribute('data-id') === id);
    assert.equal(per('f3p0').getAttribute('aria-disabled'), 'true');
    assert.equal(per('f4p0').getAttribute('aria-disabled'), null);
});

test('chi sceglie non vede frasi su cosa manca (basta il conto); un errore del server si legge sotto il pool; il tema si dice', () => {
    let { radice } = disegna(dati({ scelti: ['f0p0', 'f1p0'] }));
    assert.equal(conClasse(radice, 'fanta-nota').length, 0, 'niente "Pick exactly 6 Pokémon"');
    assert.match(conClasse(radice, 'fanta-conto')[0].textContent, /16 credits left.*2\/6 Pokémon/);
    ({ radice } = disegna(dati({ scelti: ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'] })));
    assert.equal(conClasse(radice, 'fanta-nota').length, 0);

    ({ radice } = disegna(dati({ tema: [{ chiave: 'type', valore: 'water' }, { chiave: 'color', valore: 'blue' }] }), { errore: 'You are 2 credits over budget' }));
    assert.match(conClasse(radice, 'errore')[0].textContent, /2 credits over budget/);
    assert.match(conClasse(radice, 'fanta-tema')[0].textContent, /Team theme: Type: Water · Color: Blue/);
});

test('la barra sotto lo schermo: una casella per posto, i Pokémon nell\'ordine in cui si sono scelti, con la loro GIF e il prezzo', () => {
    let { radice } = disegnaBarra(dati());
    assert.equal(conClasse(radice, 'fanta-casella').length, 6);
    assert.equal(conClasse(radice, 'vuota').length, 6, 'all\'inizio sono tutte vuote');
    assert.equal(conClasse(radice, 'piena').length, 0);

    ({ radice } = disegnaBarra(dati({ scelti: ['f2p0', 'f0p1', 'f4p3'] })));
    const piene = conClasse(radice, 'piena');
    assert.deepEqual(piene.map(c => c.getAttribute('data-id')), ['f2p0', 'f0p1', 'f4p3'], 'nell\'ordine di scelta, non in quello del pool');
    assert.deepEqual(piene.map(c => conClasse(c, 'fanta-casella-prezzo')[0].textContent), ['5', '12', '1']);
    assert.equal(conClasse(radice, 'fanta-casella-numero').length, 0, 'niente numeri d\'ordine: resta solo il cartellino del prezzo');
    assert.ok(piene.every(c => tutti(c, e => e.tag === 'img').length === 1 && !/Specie/.test(c.textContent)), 'la GIF e basta');
    assert.equal(conClasse(radice, 'vuota').length, 3);

    const quattro = dati({ squadra: 4, scelti: ['f4p0'] });
    ({ radice } = disegnaBarra(quattro));
    assert.equal(conClasse(radice, 'fanta-casella').length, 4, 'tante caselle quanti sono i posti del formato');
    assert.match(conClasse(radice, 'fanta-caselle')[0].getAttribute('style'), /--posti:4/);
});

test('i tasti stanno in basso nella barra: indietro di una scelta, Clear e Ready', () => {
    // niente scelto: indietro e Clear spenti, Ready spento
    let { radice, chiamate } = disegnaBarra(dati());
    const indietro = tutti(radice, e => e.tag === 'button' && (e.className || '').includes('fanta-indietro'))[0];
    const svuota = bottone(radice, 'Clear');
    assert.ok(indietro && svuota);
    assert.equal(indietro.hasAttribute('disabled'), true);
    assert.equal(svuota.hasAttribute('disabled'), true);
    assert.equal(bottone(radice, 'Ready').hasAttribute('disabled'), true);

    // con delle scelte: indietro toglie l'ultima, Clear ricomincia, Ready solo a squadra completa
    ({ radice, chiamate } = disegnaBarra(dati({ scelti: ['f0p0', 'f1p0'] })));
    assert.equal(bottone(radice, 'Ready').hasAttribute('disabled'), true, '2 su 6');
    tutti(radice, e => e.tag === 'button' && (e.className || '').includes('fanta-indietro'))[0].click();
    bottone(radice, 'Clear').click();
    assert.deepEqual(chiamate, [['indietro'], ['svuota']]);
    assert.equal(tutti(radice, e => e.tag === 'button' && (e.className || '').includes('fanta-indietro'))[0].getAttribute('aria-label'), 'Undo the last pick');

    const completa = ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'];
    ({ radice, chiamate } = disegnaBarra(dati({ scelti: completa })));
    assert.equal(bottone(radice, 'Ready').hasAttribute('disabled'), false);
    bottone(radice, 'Ready').click();
    assert.deepEqual(chiamate, [['conferma']]);

    // sono in fondo: dopo le caselle
    const figli = radice.figli.map(f => f.className);
    assert.ok(figli.indexOf('fanta-caselle') < figli.indexOf('riga-azioni fanta-azioni'), 'prima le caselle, poi la riga dei tasti');
});

test('una casella piena si tocca per restituire il Pokémon', () => {
    const { radice, chiamate } = disegnaBarra(dati({ scelti: ['f0p0', 'f1p0'] }));
    conClasse(radice, 'piena')[1].click();
    assert.deepEqual(chiamate, [['scegli', 'f1p0']]);
});

test('chi è pronto non cambia più la squadra, ma può ritirare il "pronto"', () => {
    const d = dati({ scelti: ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'] });
    let { radice, chiamate } = disegna(d, { pronto: true });
    assert.ok(conClasse(radice, 'fanta-gif').every(c => c.getAttribute('aria-disabled') === 'true'));

    ({ radice, chiamate } = disegnaBarra(d, { pronto: true }));
    assert.ok(conClasse(radice, 'piena').every(c => c.getAttribute('aria-disabled') === 'true'), 'le caselle non si toccano');
    conClasse(radice, 'piena')[0].click();
    assert.deepEqual(chiamate, [], 'e non restituiscono nulla');
    assert.equal(bottone(radice, 'Ready ✓ (undo)').hasAttribute('disabled'), false);
    assert.equal(bottone(radice, 'Ready ✓ (undo)').className.includes('scelto'), true);
    assert.equal(bottone(radice, 'Clear').hasAttribute('disabled'), true);
    assert.equal(tutti(radice, e => e.tag === 'button' && (e.className || '').includes('fanta-indietro'))[0].hasAttribute('disabled'), true);
    bottone(radice, 'Ready ✓ (undo)').click();
    assert.deepEqual(chiamate, [['annulla']]);
    assert.equal(tutti(radice, e => e.tag === 'button' && e.textContent === 'Ready').length, 0);
});

test('mentre il server lavora (occupato) niente si può toccare', () => {
    const d = dati({ scelti: ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'] });
    const { radice } = disegna(d, { occupato: true });
    assert.ok(conClasse(radice, 'fanta-gif').every(c => c.getAttribute('aria-disabled') === 'true'));
    const barra = disegnaBarra(d, { occupato: true }).radice;
    assert.equal(bottone(barra, 'Ready').hasAttribute('disabled'), true);
    assert.equal(bottone(barra, 'Clear').hasAttribute('disabled'), true);
});

test('chi ha già giocato: il fantateam si tiene o si chiede uno nuovo, e il nuovo vuole una conferma (il vecchio si perde)', () => {
    const squadra = ['f0p0', 'f1p0', 'f2p0', 'f3p0', 'f4p0', 'f4p1'];
    let { radice, chiamate } = disegna(dati({ fase: 'scelta', scelti: squadra }));
    assert.match(radice.textContent, /the fantateam you played your last match with/);
    assert.match(radice.textContent, /Keep it, or build a new one: the old team is lost/);
    assert.equal(conClasse(radice, 'fanta-gif').length, 6, 'si vede il team, non tutto il pool');
    assert.equal(conClasse(radice, 'fanta-fascia').length, 0);
    assert.ok(conClasse(radice, 'fanta-gif').every(c => c.getAttribute('aria-disabled') === 'true'), 'il team non si ritocca');
    bottone(radice, 'Keep this team').click();
    bottone(radice, 'Build a new team').click();
    assert.deepEqual(chiamate, [['tieni'], ['armaNuova']], 'il primo tocco su "nuovo team" non butta niente');

    ({ radice, chiamate } = disegna(dati({ fase: 'scelta', scelti: squadra }), { nuovaArmata: true }));
    assert.equal(tutti(radice, e => e.tag === 'button' && e.textContent === 'Build a new team').length, 0);
    bottone(radice, 'Yes, drop it and build a new one').click();
    bottone(radice, 'Keep it').click();
    assert.deepEqual(chiamate, [['nuova'], ['disarmaNuova']]);

    // pronto: solo il ritiro
    ({ radice } = disegna(dati({ fase: 'scelta', scelti: squadra }), { pronto: true }));
    assert.ok(bottone(radice, 'Ready ✓ (undo)'));
    assert.equal(tutti(radice, e => e.tag === 'button' && /Keep this team|new/.test(e.textContent)).length, 0);

    // la barra mostra lo stesso fantateam, senza tasti di scelta (i tasti per tenerlo o cambiarlo sono sullo schermo)
    const barra = disegnaBarra(dati({ fase: 'scelta', scelti: squadra })).radice;
    assert.equal(conClasse(barra, 'piena').length, 6);
    assert.equal(bottone(barra, 'Clear'), undefined);
    assert.equal(bottone(barra, 'Ready'), undefined);
});

test('setDaVoce: il set per il tooltip di Showdown (specie, strumento, abilità, natura, EV, IV, livello, mosse, Teratipo)', () => {
    const voce = { id: 'x', specie: 'Arceus-Fire', livello: 72, abilita: 'Multitype', strumento: 'Flame Plate', tera: 'Ground', mosse: ['Calm Mind', 'Judgment'], natura: 'Serious', evs: { hp: 81, atk: 0, def: 85, spa: 85, spd: 85, spe: 85 }, ivs: { atk: 0 } };
    assert.deepEqual(L.setDaVoce(voce, 9), {
        name: 'Arceus-Fire', species: 'Arceus-Fire', item: 'Flame Plate', ability: 'Multitype', nature: 'Serious', level: 72,
        evs: voce.evs, ivs: { atk: 0 }, moves: ['Calm Mind', 'Judgment'], teraType: 'Ground'
    });
    assert.notEqual(L.setDaVoce(voce, 9).moves, voce.mosse, 'una copia: il tooltip non tocca la lobby');
    // un server non ancora aggiornato non manda gli EV: quelli dei set Random sono 85 per stat (dalla terza generazione)
    const senza = { id: 'y', specie: 'Pikachu', livello: 88, abilita: 'Static', strumento: 'Light Ball', tera: '', mosse: ['Surf'] };
    assert.deepEqual(L.setDaVoce(senza, 9).evs, { hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85 });
    assert.equal(L.setDaVoce(senza, 2).evs, null, 'nelle prime due generazioni le statistiche usano già 252');
    assert.equal(L.setDaVoce({ ...senza, abilita: 'No Ability' }, 9).ability, '');
});

test('il testo non passa mai da innerHTML: un nome o una mossa con simboli resta testo', () => {
    const d = dati();
    d.voci[0].specie = '<img src=x onerror=alert(1)>';
    d.voci[0].mosse = ['<b>Boom</b>'];
    d.scelti = [d.voci[0].id];
    const { radice } = disegna(d);
    assert.match(conClasse(radice, 'fanta-gif')[0].getAttribute('aria-label'), /<img src=x onerror=alert\(1\)>/);
    assert.equal(tutti(radice, e => e.tag === 'img' && e.className !== 'gif').length, 0);
    const barra = disegnaBarra(d).radice;
    assert.equal(tutti(barra, e => e.tag === 'img' && e.className !== 'gif').length, 0);
    assert.equal(/innerHTML/.test(fs.readFileSync(path.join(__dirname, '..', 'docs', 'fanta-lobby.js'), 'utf8').replace(/\/\/.*$/gm, '')), false);
});

test('il timer: uno specchietto accanto ai crediti (finché non si è pronti), cifre rosse negli ultimi 30 secondi, tremore negli ultimi 10', () => {
    assert.equal(L.formattaTempo(300000), '5:00');
    assert.equal(L.formattaTempo(61000), '1:01');
    assert.equal(L.formattaTempo(9400), '0:10', 'si arrotonda per eccesso: 0:00 solo a tempo scaduto');
    assert.equal(L.formattaTempo(0), '0:00');
    assert.equal(L.formattaTempo(-5), '0:00');
    assert.equal(L.statoTimer(120000), '');
    assert.equal(L.statoTimer(30000), 'poco');
    assert.equal(L.statoTimer(10001), 'poco');
    assert.equal(L.statoTimer(10000), 'ultimi');
    assert.equal(L.statoTimer(0), 'ultimi');

    let { radice } = disegna(dati(), { timer: { restano: 187000 } });
    const t = conClasse(radice, 'fanta-timer')[0];
    assert.ok(t, 'lo specchietto');
    assert.equal(conClasse(t, 'fanta-timer-valore')[0].textContent, '3:07');
    assert.equal(t.className, 'fanta-timer');
    assert.equal(t.getAttribute('role'), 'timer');
    assert.ok(conClasse(radice, 'fanta-sopra').length === 1 && conClasse(conClasse(radice, 'fanta-sopra')[0], 'fanta-conto').length === 1, 'accanto ai crediti');
    ({ radice } = disegna(dati(), { timer: { restano: 20000 } }));
    assert.equal(conClasse(radice, 'fanta-timer')[0].className, 'fanta-timer poco');
    ({ radice } = disegna(dati(), { timer: { restano: 4000 } }));
    assert.equal(conClasse(radice, 'fanta-timer')[0].className, 'fanta-timer ultimi');
    // senza timer o a Ready premuto niente specchietto; chi sceglie tra tenere e cambiare lo ha (il tempo corre già da lì)
    assert.equal(conClasse(disegna(dati()).radice, 'fanta-timer').length, 0);
    assert.equal(conClasse(disegna(dati({ scelti: ['f0p0'] }), { pronto: true, timer: { restano: 1000 } }).radice, 'fanta-timer').length, 0);
    assert.equal(conClasse(disegna(dati({ fase: 'scelta', scelti: ['f0p0'] }), { timer: { restano: 1000 } }).radice, 'fanta-timer').length, 1);
});

test('la barra: i posti liberi sono un cerchio tratteggiato vuoto (niente numeri), quelli pieni solo GIF e cartellino del prezzo', () => {
    const { radice } = disegnaBarra(dati({ scelti: ['f1p0'] }));
    const vuota = conClasse(radice, 'vuota')[0];
    assert.equal(vuota.textContent, '');
    assert.equal(vuota.figli.length, 0);
    const piena = conClasse(radice, 'piena')[0];
    assert.equal(piena.textContent, '8', 'solo il prezzo');
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-battle.css'), 'utf8');
    assert.match(css, /\.fanta-casella\.vuota \{[^}]*border: 3px dashed[^}]*\}/);
    assert.match(css, /\.fanta-casella \{[^}]*border-radius: 50%/);
    assert.match(css, /\.fanta-gif \{[^}]*var\(--tipo, #d9dde6\)[^}]*border-radius: 50%/, 'il Pokémon sta su un disco del colore del suo tipo, come nel Box');
    assert.match(css, /\.fanta-gif:hover:not\(\[aria-disabled="true"\]\)[^{]*\{[^}]*transform: scale\(1\.3\)/, 'passandoci sopra si ingrandiscono');
    assert.match(css, /\.fanta-gif\.troppo-caro \{[^}]*filter: grayscale\(1\)/, 'oltre il budget: grigie');
});

test('i dischi: ogni GIF (nel pool e nella barra) ha il colore del suo primo tipo, ogni fascia il suo colore', () => {
    const d = dati();
    d.voci[0].tipi = ['Fire', 'Flying'];
    d.voci[1].tipi = ['Water'];
    d.voci[2].tipi = [];
    d.scelti = [d.voci[0].id];
    const { radice } = disegna(d);
    const per = id => conClasse(radice, 'fanta-gif').find(c => c.getAttribute('data-id') === id);
    assert.equal(per(d.voci[0].id).getAttribute('style'), '--tipo:#ff4422');
    assert.equal(per(d.voci[1].id).getAttribute('style'), '--tipo:#3399ff');
    assert.equal(per(d.voci[2].id).getAttribute('style'), '--tipo:#d9dde6', 'senza tipo: grigio');
    assert.equal(conClasse(disegnaBarra(d).radice, 'piena')[0].getAttribute('style'), '--tipo:#ff4422');
    const bande = conClasse(radice, 'fanta-fascia').map(f => f.getAttribute('style'));
    assert.equal(new Set(bande).size, 5, 'cinque fasce, cinque colori');
    assert.match(bande[0], /^--banda:#/);
});

test('la testata (crediti e timer) è a parte: il pannello la porta con sé solo se non c\'è di meglio (l\'app); nel browser sta fuori dal rettangolo di scelta', () => {
    const { radice: pieno } = disegna(dati({ scelti: ['f0p0'] }), { timer: { restano: 90000 } });
    assert.equal(conClasse(pieno, 'fanta-sopra').length, 1, 'di base dentro');
    const { radice: senza } = disegna(dati({ scelti: ['f0p0'] }), { timer: { restano: 90000 }, conTestata: false });
    assert.equal(conClasse(senza, 'fanta-sopra').length, 0);
    assert.equal(conClasse(senza, 'fanta-conto').length, 0);
    assert.equal(conClasse(senza, 'fanta-timer').length, 0);
    const t = L.testata(creaDoc(), OPZIONI(dati({ scelti: ['f0p0'] }), { timer: { restano: 90000 } }));
    assert.match(conClasse(t, 'fanta-conto')[0].textContent, /24 credits left.*1\/6 Pokémon/);
    assert.equal(conClasse(t, 'fanta-timer-valore')[0].textContent, '1:30');
    assert.equal(conClasse(L.testata(creaDoc(), OPZIONI(dati())), 'fanta-timer').length, 0, 'senza timer, solo i crediti');
});
