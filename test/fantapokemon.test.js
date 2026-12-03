'use strict';
// Il formato fantapokémon (docs/fantapokemon.js, functions/fanta-server.js):
//   - ogni giocatore ha gli stessi crediti e compone il suo fantateam da un pool di Pokémon del Random Battle del formato;
//   - ogni Pokémon sta in una fascia di prezzo in base alla sua forza (il livello del Random Battle: più basso = più forte);
//   - il pool ha tot Pokémon per fascia, e i crediti non bastano per una squadra tutta della fascia più alta;
//   - tutte le regole di un formato custom (leggendari, tipi, mosse e abilità bandite...) valgono anche qui.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { caricaRandoms } = require('./ayuda-sim.js');
const F = require('../docs/fantapokemon.js');
const FR = require('../docs/formato-random.js');
const { creaFanta } = require('../functions/fanta-server.js');

const leggi = rel => fs.readFileSync(path.join(__dirname, '..', rel));

test('docs/ e functions/ hanno le stesse copie dei file condivisi del fantapokémon', () => {
    for (const f of ['fantapokemon.js', 'fanta-server.js', 'formato-pool.js', 'formato-random.js', 'pkm-gens/pokedex_base.json']) {
        assert.ok(leggi(`docs/${f}`).equals(leggi(`functions/${f}`)), `${f}: le due copie sono diverse`);
    }
});

// ---------- la configurazione ----------
test('un regolamento fantapokémon si riconosce dalla struttura (e solo quella)', () => {
    assert.equal(F.eFanta({ strutturaSito: 'fanta' }), true);
    assert.equal(F.eFanta({ strutturaSito: ' Fanta ' }), true);
    for (const s of ['custom', 'random', 'vgc', 'anything_goes', '', undefined]) assert.equal(F.eFanta({ strutturaSito: s }), false, String(s));
    assert.equal(F.eFanta(null), false);
    assert.equal(FR.eRandom({ strutturaSito: 'fanta' }), false, 'non è un Random');
});

test('configDi: il predefinito se manca tutto, valori sempre dentro i limiti, array scritti come oggetti da Firebase', () => {
    const c = F.configDi({ strutturaSito: 'fanta' });
    assert.deepEqual(c, { formatoRandom: 'gen9randombattle', gen: 9, doppio: false, crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(f => ({ ...f })), timer: { attivo: false, minuti: 5 } });
    assert.deepEqual(F.problemiConfig(c), [], 'il predefinito ha senso');

    const strano = F.configDi({ fanta: { formatoRandom: 'gen9randomdoublesbattle', crediti: '50', squadra: 99, fasce: { 0: { prezzo: 9, quota: 2 }, 1: { prezzo: 4, quota: 3 }, 3: { prezzo: 1, quota: 200 } } } });
    assert.equal(strano.doppio, true);
    assert.equal(strano.crediti, 50);
    assert.equal(strano.squadra, 6, 'al massimo 6 Pokémon');
    assert.deepEqual(strano.fasce.map(f => f.prezzo), [9, 4, 1]);
    assert.equal(strano.fasce[2].quota, 30, 'la quota ha un tetto');
    assert.equal(F.configDi({ fanta: { formatoRandom: 'gen9ou' } }).formatoRandom, 'gen9randombattle', 'un formato che non è un Random non esiste: il predefinito');
    assert.equal(F.configDi({ fanta: { crediti: -5, squadra: 1 } }).crediti, 1);
    assert.equal(F.configDi({ fanta: { squadra: 1 } }).squadra, 4, 'si gioca 4 su 6: non meno di 4 Pokémon');
});

test('problemiConfig: i crediti devono costringere a scegliere (non una squadra tutta della fascia più alta) ma bastare per un team intero', () => {
    const base = { crediti: 36, squadra: 6, fasce: [{ prezzo: 12, quota: 2 }, { prezzo: 8, quota: 3 }, { prezzo: 5, quota: 4 }, { prezzo: 3, quota: 5 }, { prezzo: 1, quota: 6 }] };
    assert.deepEqual(F.problemiConfig(base), []);
    assert.match(F.problemiConfig({ ...base, crediti: 72 }).join(), /whole team from the top band/, '72 = 6 x 12: tutta la fascia più alta');
    assert.match(F.problemiConfig({ ...base, crediti: 100 }).join(), /top band/);
    assert.match(F.problemiConfig({ ...base, crediti: 5 }).join(), /not enough/);
    assert.deepEqual(F.problemiConfig({ ...base, crediti: 71 }), [], 'appena sotto: ci sta');
    assert.match(F.problemiConfig({ ...base, fasce: [{ prezzo: 5, quota: 2 }, { prezzo: 8, quota: 3 }] }).join(), /go down/, 'dalla più forte alla più debole i prezzi scendono');
    assert.match(F.problemiConfig({ ...base, fasce: [{ prezzo: 5, quota: 2 }] }).join(), /between 2 and 8 bands/);
    assert.match(F.problemiConfig({ ...base, fasce: base.fasce.map(f => ({ ...f, quota: 1 })) }).join(), /fewer than 6 Pokémon/);
    assert.match(F.problemiConfig({ ...base, squadra: 3 }).join(), /between 4 and 6/);
    assert.match(F.problemiConfig({ ...base, crediti: 0 }).join(), /Credits go from/);
});

test('campiRegolamento: la struttura fanta con la generazione e lo stile del Random scelto (il resto sono le regole del custom)', () => {
    const c = F.campiRegolamento({ formatoRandom: 'gen8randombattle', crediti: 30, squadra: 6, fasce: F.PREDEFINITA.fasce });
    assert.equal(c.strutturaSito, 'fanta');
    assert.equal(c.genRuleType, 'within');
    assert.equal(c.genRuleValue, '8');
    assert.equal(c.battleStyle, 'singles');
    assert.deepEqual(c.fanta, { formatoRandom: 'gen8randombattle', crediti: 30, squadra: 6, fasce: F.PREDEFINITA.fasce.map(f => ({ ...f })), timer: { attivo: false, minuti: 5 } });
    assert.equal(F.campiRegolamento({ formatoRandom: 'gen9randomdoublesbattle' }).battleStyle, 'doubles');
    assert.equal('formatoSimulatore' in c, false, 'il formato di Showdown che si gioca è un custom game, non il Random');
    assert.match(F.riepilogo({ crediti: 36 }), /^36 credits · 6 Pokémon · 5 bands \(12\/8\/5\/3\/1\)$/);
    assert.equal(F.chiaveFormato('Fanta Gen 9!'), 'fantagen9');
    assert.equal(F.chiaveFormato(''), 'formato');
});

// ---------- fasce di forza ----------
test('soglieFasce: gruppi di Pokémon quasi uguali, mai due livelli uguali in fasce diverse, dal più forte (livello basso) al più debole', () => {
    const livelli = [64, 70, 70, 72, 75, 75, 75, 80, 81, 81, 84, 85, 85, 85, 86, 88, 89, 90, 92, 95, 100, 100, 100, 100];
    const soglie = F.soglieFasce(livelli, 5);
    assert.equal(soglie.length, 5);
    assert.equal(soglie[4], Infinity);
    assert.ok(soglie.slice(0, 4).every((s, i, a) => i === 0 || s > a[i - 1]), 'soglie crescenti');
    const fasce = livelli.map(l => F.fasciaDi(l, soglie));
    for (let i = 1; i < livelli.length; i++) {
        if (livelli[i] === livelli[i - 1]) assert.equal(fasce[i], fasce[i - 1], `il livello ${livelli[i]} è in due fasce`);
        assert.ok(fasce[i] >= fasce[i - 1], 'più è alto il livello, più è debole');
    }
    assert.equal(fasce[0], 0, 'il più forte è nella prima fascia (la più cara)');
    assert.equal(fasce[fasce.length - 1], 4);
    const contate = [0, 1, 2, 3, 4].map(i => fasce.filter(f => f === i).length);
    assert.ok(contate.every(n => n >= 2), `fasce troppo sbilanciate: ${contate}`);
    assert.deepEqual(F.soglieFasce([], 3), [0, 0, Infinity], 'senza Pokémon non si rompe nulla');
    assert.equal(F.fasciaDi(50, F.soglieFasce([80, 80, 80], 3)), 0);
});

test('creaRng è ripetibile dal seme e cambia con il seme', () => {
    const a = F.creaRng('uno'), b = F.creaRng('uno'), c = F.creaRng('due');
    const sa = Array.from({ length: 5 }, a), sb = Array.from({ length: 5 }, b), sc = Array.from({ length: 5 }, c);
    assert.deepEqual(sa, sb);
    assert.notDeepEqual(sa, sc);
    assert.ok(sa.every(x => x >= 0 && x < 1));
});

test('costruisciPool: tot Pokémon per fascia, mai due forme dello stesso Pokémon, ripetibile dal seme', () => {
    const candidati = [];
    for (let i = 0; i < 120; i++) candidati.push({ id: `pkm${i}`, base: `base${i % 100}`, livello: 62 + (i % 38) });
    const config = { crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce };
    const { voci, soglie } = F.costruisciPool(candidati, config, 'seme-1');
    assert.equal(soglie.length, 5);
    for (let i = 0; i < 5; i++) {
        const dellaFascia = voci.filter(v => v.fascia === i);
        assert.equal(dellaFascia.length, F.PREDEFINITA.fasce[i].quota, `fascia ${i}`);
        assert.ok(dellaFascia.every(v => v.prezzo === F.PREDEFINITA.fasce[i].prezzo));
        assert.ok(dellaFascia.every(v => F.fasciaDi(v.livello, soglie) === i), 'il livello dice la fascia');
    }
    assert.equal(new Set(voci.map(v => v.base)).size, voci.length, 'una sola forma per Pokémon');
    assert.deepEqual(F.costruisciPool(candidati, config, 'seme-1').voci.map(v => v.id), voci.map(v => v.id));
    assert.notDeepEqual(F.costruisciPool(candidati, config, 'seme-2').voci.map(v => v.id), voci.map(v => v.id));
    assert.deepEqual(F.poolUtilizzabile(voci, config), []);

    // le fasce si calcolano su tutti i Pokémon, anche se il formato ne ammette solo alcuni: il prezzo dipende dalla forza
    const soloForti = F.costruisciPool(candidati, config, 'seme-1', { ammessa: c => c.livello < 80 });
    assert.ok(soloForti.voci.every(v => v.livello < 80));
    assert.deepEqual(soloForti.soglie, soglie);
    // una fascia senza candidati ne dà meno; un pool incompleto non si può usare
    const pochi = F.costruisciPool(candidati, config, 'x', { ammessa: c => c.livello < 64 });
    assert.ok(pochi.voci.length < 6);
    assert.match(F.poolUtilizzabile(pochi.voci, config).join(), /are needed/);
    // la voce può essere scartata (set non ammesso): si prova col Pokémon successivo
    let scartati = 0;
    const conScarti = F.costruisciPool(candidati, config, 'seme-1', { provaVoce: c => (scartati++ % 2 ? { id: c.id } : null) });
    assert.equal(conScarti.voci.filter(v => v.fascia === 0).length, 2, 'la quota si riempie comunque');
});

test('poolUtilizzabile: un pool troppo caro per comporre una squadra non si offre', () => {
    const voci = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, prezzo: 10 }));
    assert.match(F.poolUtilizzabile(voci, { crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce }).join(), /cost 60/);
});

test('validaScelta: giusto numero, dentro i crediti, solo Pokémon del pool e senza doppioni', () => {
    const voci = [
        { id: 'a', prezzo: 12 }, { id: 'b', prezzo: 12 }, { id: 'c', prezzo: 8 }, { id: 'd', prezzo: 5 }, { id: 'e', prezzo: 3 },
        { id: 'f', prezzo: 1 }, { id: 'g', prezzo: 1 }, { id: 'h', prezzo: 8 }
    ];
    const config = { crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce };
    const ok = F.validaScelta(voci, ['a', 'c', 'd', 'e', 'f', 'g'], config);
    assert.deepEqual({ ok: ok.ok, spesa: ok.spesa, rimasti: ok.rimasti }, { ok: true, spesa: 30, rimasti: 6 });
    assert.match(F.validaScelta(voci, ['a', 'b', 'c', 'd', 'e', 'f'], config).errori.join(), /1 credit over budget|over budget/);
    assert.equal(F.validaScelta(voci, ['a', 'b', 'c', 'd', 'e', 'f'], config).spesa, 41);
    assert.match(F.validaScelta(voci, ['a', 'c', 'd'], config).errori.join(), /Pick exactly 6 Pokémon \(you have 3\)/);
    assert.match(F.validaScelta(voci, ['a', 'c', 'd', 'e', 'f', 'zzz'], config).errori.join(), /not in your pool/);
    assert.match(F.validaScelta(voci, ['a', 'a', 'd', 'e', 'f', 'g'], config).errori.join(), /twice/);
    assert.equal(F.validaScelta(voci, [], config).ok, false);
    assert.equal(F.validaScelta(voci, ['a', 'c', 'd', 'e', 'f', 'g', 'h'], config).ok, false, 'sette sono troppi');
    // la squadra di 4: ne servono esattamente 4
    assert.equal(F.validaScelta(voci, ['a', 'c', 'd', 'e'], { ...config, squadra: 4 }).ok, true);
});

// ---------- il pool con il Random Battle vero ----------
let sim = null;
async function fanta() {
    if (!sim) ({ sim } = await caricaRandoms());
    return creaFanta(sim);
}
const REG = (extra = {}) => ({
    categoria: 'Fanta Gen 9', strutturaSito: 'fanta', genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', generationalMechanics: true,
    fanta: { formatoRandom: 'gen9randombattle', crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(f => ({ ...f })) },
    ...extra
});

test('i Pokémon del Random Battle: ogni formato Random ha i suoi, con il livello che dà la forza (senza forme Gigamax)', async () => {
    const f = await fanta();
    for (const random of FR.FORMATI) {
        const candidati = f.candidatiDi(random.id);
        assert.ok(candidati.length >= 140, `${random.id}: ${candidati.length}`);
        assert.ok(candidati.every(c => c.livello >= 55 && c.livello <= 100), `${random.id}: livelli strani`);
        assert.ok(new Set(candidati.map(c => c.livello)).size >= 10, `${random.id}: pochi livelli diversi`);
        assert.equal(candidati.filter(c => /gmax/.test(c.id)).length, 0);
        assert.equal(new Set(candidati.map(c => c.id)).size, candidati.length);
    }
    const g9 = f.candidatiDi('gen9randombattle');
    const livello = id => g9.find(c => c.id === id).livello;
    assert.ok(livello('koraidon') < livello('pikachu') || livello('miraidon') < livello('pikachu'), 'un Uber è più forte (livello più basso) di Pikachu');
    assert.ok(g9.length > 400);
});

test('creaPool: un Pokémon per specie, il prezzo dice la fascia, ogni voce ha il suo set del Random Battle, ripetibile dal seme', async () => {
    const f = await fanta();
    const reg = REG();
    const pool = f.creaPool({ reg, nome: 'Didi', seme: 'abc' });
    assert.equal(pool.voci.length, 2 + 3 + 4 + 5 + 6);
    for (let i = 0; i < 5; i++) {
        assert.equal(pool.voci.filter(v => v.fascia === i).length, F.PREDEFINITA.fasce[i].quota, `fascia ${i}`);
        assert.ok(pool.voci.filter(v => v.fascia === i).every(v => v.prezzo === F.PREDEFINITA.fasce[i].prezzo));
    }
    assert.equal(new Set(pool.voci.map(v => v.base)).size, pool.voci.length, 'mai due forme dello stesso Pokémon');
    const livelli = fascia => pool.voci.filter(v => v.fascia === fascia).map(v => v.livello);
    const media = a => a.reduce((x, y) => x + y, 0) / a.length;
    assert.ok(media(livelli(0)) < media(livelli(4)), 'la fascia più cara ha Pokémon più forti (livelli più bassi) della più economica');
    for (const v of pool.voci) {
        const set = JSON.parse(v.json);
        assert.equal(set.level, v.livello);
        assert.equal(set.species, v.specie);
        assert.ok(set.moves.length >= 1 && set.ability && Array.isArray(set.moves));
        assert.equal(v.mosse.length, set.moves.length);
    }
    const stessa = f.creaPool({ reg, nome: 'Didi', seme: 'abc' });
    assert.deepEqual(stessa.voci.map(v => v.id), pool.voci.map(v => v.id));
    assert.deepEqual(stessa.voci.map(v => v.json), pool.voci.map(v => v.json), 'anche i set sono gli stessi');
    assert.notDeepEqual(f.creaPool({ reg, nome: 'Didi', seme: 'altro' }).voci.map(v => v.id), pool.voci.map(v => v.id));

    // quello che vede l'allenatore non ha il set completo (EV, IV, natura...) ma sì cosa serve per scegliere
    const vista = f.vista(pool.voci);
    assert.equal(vista.length, pool.voci.length);
    // quello che serve a mostrare il Pokémon; in più, per il tooltip delle statistiche, natura, EV e IV del set (se ce li ha): mai il set intero
    const chiavi = Object.keys(vista[0]).sort();
    for (const k of ['abilita', 'fascia', 'id', 'livello', 'mosse', 'prezzo', 'specie', 'strumento', 'tera', 'tipi']) assert.ok(chiavi.includes(k), k);
    assert.deepEqual(chiavi.filter(k => !['abilita', 'fascia', 'id', 'livello', 'mosse', 'prezzo', 'specie', 'strumento', 'tera', 'tipi'].includes(k)).filter(k => !['natura', 'evs', 'ivs'].includes(k)), [], 'nessun altro dato del set');
    assert.ok(vista.every(v => v.evs && typeof v.evs === 'object'), 'gli EV di ogni Pokémon');
});

test('creaPool in ogni Random Battle (Gen 1-9, anche in doppio): pool completo e utilizzabile', async () => {
    const f = await fanta();
    for (const random of FR.FORMATI) {
        const reg = REG({ fanta: { formatoRandom: random.id, crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(x => ({ ...x })) }, genRuleValue: String(random.gen) });
        const pool = f.creaPool({ reg, nome: 'Didi', seme: 'tutti' });
        assert.equal(pool.voci.length, 20, random.id);
        assert.deepEqual(F.poolUtilizzabile(pool.voci, F.configDi(reg)), [], random.id);
        assert.ok(pool.voci.every(v => JSON.parse(v.json).species), random.id);
    }
});

test('il team scelto si impacchetta per il simulatore, nell\'ordine scelto, e si gioca davvero', async () => {
    const f = await fanta();
    const pool = f.creaPool({ reg: REG(), nome: 'Didi', seme: 'impacco' });
    const scelti = pool.voci.slice(0, 6).map(v => v.id).reverse();
    const packed = f.impacchetta(pool.voci, scelti);
    const sets = sim.Teams.unpack(packed);
    const idSpecie = x => sim.Dex.species.get(x).id;      // il simulatore scrive le forme con trattino o con spazio
    assert.deepEqual(sets.map(s => idSpecie(s.species)), scelti.map(id => idSpecie(pool.voci.find(v => v.id === id).specie)));
    assert.throws(() => f.impacchetta(pool.voci, ['nonc\'e']), /not in the pool/);
});

// ---------- le regole del formato custom ----------
test('regole del custom: i leggendari e i mitici non ci sono se il formato non li ammette, ci sono se li ammette; le Mega uguale', async () => {
    const f = await fanta();
    const candidati = f.candidatiDi('gen9randombattle');
    // leggendario o mitico secondo pokedex_base.json (lo stesso file del Team Builder)
    const speciale = v => { const d = f.pokedex()[candidati.find(c => c.id === v.id).chiaveBase]; return d.is_legendary === true || d.is_mythical === true; };
    assert.ok(candidati.some(c => speciale({ id: c.id })), 'nel Random Battle ci sono leggendari');
    const regConRegola = REG({ restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Allowed' }, is_mythical: { mode: 'SPECIFIC', value: 'Allowed' } } } });
    let senza = 0, con = 0;
    for (let i = 0; i < 25; i++) {
        senza += f.creaPool({ reg: REG(), nome: 'Didi', seme: `x${i}` }).voci.filter(speciale).length;
        con += f.creaPool({ reg: regConRegola, nome: 'Didi', seme: `x${i}` }).voci.filter(speciale).length;
    }
    assert.equal(senza, 0, 'senza il permesso niente leggendari né mitici (come nei formati custom)');
    assert.ok(con > 0, 'con "Allowed" ci sono');
    // "solo leggendari": il pool è tutto di leggendari
    const solo = f.creaPool({ reg: REG({ restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Only Legendary' } } } }), nome: 'Didi', seme: 'solo' });
    assert.ok(solo.voci.length >= 6 && solo.voci.every(speciale));
    assert.deepEqual(F.poolUtilizzabile(solo.voci, REG().fanta), [], 'e si può comporre un team entro i crediti (i leggendari sono tutti forti: le fasce si calcolano su di loro)');
    assert.ok(new Set(solo.voci.map(v => v.prezzo)).size >= 3, 'con più prezzi');
    // il caso normale non cambia: le fasce sono quelle di tutto il Random Battle
    const normale = f.creaPool({ reg: REG(), nome: 'Didi', seme: 'normale' });
    assert.deepEqual(normale.soglie, F.soglieFasce(candidati.map(c => c.forza), 5));
    // le Mega (Gen 7) ci sono solo se ammesse
    const mega = reg => Array.from({ length: 10 }, (_, i) => f.creaPool({ reg, nome: 'Didi', seme: `m${i}` }).voci.filter(v => sim.Dex.species.get(v.id).isMega).length).reduce((a, b) => a + b, 0);
    const gen7 = extra => REG({ fanta: { formatoRandom: 'gen7randombattle', crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(x => ({ ...x })) }, genRuleValue: '7', ...extra });
    assert.equal(mega(gen7()), 0);
    assert.ok(mega(gen7({ restrizioni: { pokemon: { is_mega: { mode: 'SPECIFIC', value: 'true' } } } })) > 0);
});

test('regole del custom: una restrizione sui Pokémon (tipo, statistiche) filtra il pool, ma i prezzi restano quelli della forza', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: { pokemon: { type: { mode: 'SPECIFIC', operator: 'equals', value: 'water' } } } });
    const pool = f.creaPool({ reg, nome: 'Didi', seme: 'acqua' });
    assert.ok(pool.voci.length >= 10);
    assert.ok(pool.voci.every(v => v.tipi.includes('Water')), `non tutti sono di tipo Acqua: ${pool.voci.map(v => v.specie + ':' + v.tipi).join(' ')}`);
    const senza = f.creaPool({ reg: REG(), nome: 'Didi', seme: 'acqua' });
    assert.deepEqual(pool.soglie, senza.soglie, 'le soglie delle fasce sono sempre quelle di tutto il Random');

    const bst = REG({ restrizioni: { pokemon: { bst: { mode: 'SPECIFIC', operator: 'lt', value: '400' } } } });
    for (const v of f.creaPool({ reg: bst, nome: 'Didi', seme: 'b' }).voci) {
        const s = sim.Dex.species.get(v.id);
        assert.ok(s.bst < 400, `${s.name} ha ${s.bst}`);
    }
});

test('regole del custom: "stesso tipo per tutto il team" sceglie il tema del pool al posto del giocatore, e il pool è tutto di quel tipo', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: { pokemon: { type: { mode: 'SAME_ACROSS_TEAM', operator: 'equals' } } } });
    const visti = new Set();
    for (let i = 0; i < 8; i++) {
        const pool = f.creaPool({ reg, nome: 'Didi', seme: `t${i}` });
        assert.equal(pool.tema.length, 1);
        assert.equal(pool.tema[0].chiave, 'type');
        const tipo = pool.tema[0].valore;
        visti.add(tipo);
        assert.ok(pool.voci.every(v => v.tipi.map(t => t.toLowerCase()).includes(tipo)), `${tipo}: ${pool.voci.map(v => v.specie + ':' + v.tipi)}`);
        assert.deepEqual(F.poolUtilizzabile(pool.voci, F.configDi(reg)), []);
    }
    assert.ok(visti.size >= 2, 'il tema cambia da un pool all\'altro');
});

test('regole del custom: mosse e abilità bandite non ci sono nei set del pool; un campo delle mosse (priorità) neanche', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: {
        mosse: { banned_list: { mode: 'BANLIST', value: { protect: true, substitute: true, recover: true } }, priority: { mode: 'SPECIFIC', operator: 'lt', value: '1' } },
        abilita: { banned_list: { mode: 'BANLIST', value: { intimidate: true, levitate: true } } }
    } });
    for (let i = 0; i < 5; i++) {
        const pool = f.creaPool({ reg, nome: 'Didi', seme: `v${i}` });
        for (const v of pool.voci) {
            const set = JSON.parse(v.json);
            for (const m of set.moves) {
                const mossa = sim.Dex.moves.get(m);
                assert.ok(!['protect', 'substitute', 'recover'].includes(mossa.id), `${v.specie} ha ${mossa.name}`);
                assert.ok(mossa.priority < 1, `${v.specie} ha ${mossa.name} (priorità ${mossa.priority})`);
            }
            assert.ok(!['intimidate', 'levitate'].includes(sim.Dex.abilities.get(set.ability).id), `${v.specie} ha ${set.ability}`);
        }
    }
});

test('regole del custom: gli strumenti (niente bacche, niente "dannosi") e la natura imposta si applicano ai set', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: {
        strumenti: { is_berry: { mode: 'SPECIFIC', operator: 'equals', value: 'false' }, has_negative_effect: { mode: 'SPECIFIC', operator: 'equals', value: 'false' } },
        pokemon: { nature: { mode: 'SPECIFIC', operator: 'equals', value: 'Jolly' } }
    } });
    for (let i = 0; i < 4; i++) {
        for (const v of f.creaPool({ reg, nome: 'Didi', seme: `i${i}` }).voci) {
            const set = JSON.parse(v.json);
            const item = sim.Dex.items.get(set.item);
            assert.ok(!item.isBerry, `${v.specie} ha ${set.item}`);
            assert.ok(!/choice|lifeorb|toxicorb|flameorb/.test(item.id), `${v.specie} ha ${set.item}`);
            assert.equal(set.nature, 'Jolly');
        }
    }
});

test('regole del custom: se le regole lasciano troppi pochi Pokémon il pool non si dà (e l\'errore lo dice)', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: { pokemon: { bst: { mode: 'SPECIFIC', operator: 'gt', value: '900' } } } });
    assert.throws(() => f.creaPool({ reg, nome: 'Didi', seme: 'z' }), /too few Pokémon/);
});

test('regole del custom: "iniziale del nome" usa la prima lettera del nome dell\'allenatore', async () => {
    const f = await fanta();
    const reg = REG({ restrizioni: { pokemon: { name_starts: { mode: 'PLAYER_INITIAL' } } } });
    for (const nome of ['Didi', 'Lu']) {
        const pool = f.creaPool({ reg, nome, seme: 'n' });
        assert.ok(pool.voci.length >= 6);
        assert.ok(pool.voci.every(v => v.specie.toLowerCase().startsWith(nome[0].toLowerCase())), `${nome}: ${pool.voci.map(v => v.specie)}`);
    }
});

test('restrizioni sulle mosse e sugli strumenti: i campi che il simulatore conosce si applicano, quelli che non sa dire (artiglio, bersaglio) no', async () => {
    await fanta();
    const { mossaAmmessa, strumentoAmmesso, voceBannata, confronta } = require('../functions/fanta-server.js');
    const mossa = nome => sim.Dex.moves.get(nome);
    const regola = (campo, operator, value) => ({ mosse: { [campo]: { mode: 'SPECIFIC', operator, value } } });
    assert.equal(mossaAmmessa(mossa('Earthquake'), regola('power', 'lt', '100')), false, 'potenza 100');
    assert.equal(mossaAmmessa(mossa('Tackle'), regola('power', 'lt', '100')), true);
    assert.equal(mossaAmmessa(mossa('Protect'), regola('is_protect', 'equals', 'false')), false);
    assert.equal(mossaAmmessa(mossa('Tackle'), regola('is_protect', 'equals', 'false')), true);
    assert.equal(mossaAmmessa(mossa('Extreme Speed'), regola('priority', 'lt', '1')), false);
    assert.equal(mossaAmmessa(mossa('Surf'), regola('category', 'equals', 'Special')), true, 'senza badare alle maiuscole');
    assert.equal(mossaAmmessa(mossa('Surf'), regola('type', 'equals', 'fire')), false);
    assert.equal(mossaAmmessa(mossa('Close Combat'), regola('claw', 'equals', 'true')), true, 'il simulatore non sa cos\'è una mossa "artiglio": la regola non si applica');
    assert.equal(mossaAmmessa(mossa('Close Combat'), regola('target', 'equals', 'user')), true);
    // più alternative sullo stesso campo (Fuoco oppure Acqua)
    assert.equal(mossaAmmessa(mossa('Surf'), { mosse: { type: { mode: 'SPECIFIC', operator: 'equals', value: 'Fire', oppure: ['Fire', 'Water'] } } }), true);
    // liste di vietati: "Hidden Power [Fire]" è vietata se lo è "Hidden Power"
    const ban = { mosse: { banned_list: { mode: 'BANLIST', value: { hiddenpower: 'Hidden Power', batonpass: 'Baton Pass' } } } };
    assert.equal(voceBannata(ban, 'mosse', 'Hidden Power Fire'), true);
    assert.equal(voceBannata(ban, 'mosse', 'Baton Pass'), true);
    assert.equal(voceBannata(ban, 'mosse', 'Surf'), false);
    assert.equal(mossaAmmessa(mossa('Baton Pass'), ban), false);
    // strumenti
    const niente = campo => ({ strumenti: { [campo]: { mode: 'SPECIFIC', operator: 'equals', value: 'false' } } });
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Sitrus Berry'), niente('is_berry')), false);
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Leftovers'), niente('is_berry')), true);
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Choice Scarf'), niente('has_negative_effect')), false);
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Focus Sash'), niente('is_consumable')), false);
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Leftovers'), niente('is_consumable')), true);
    assert.equal(strumentoAmmesso(sim.Dex.items.get('Leftovers'), undefined), true);
    assert.equal(confronta(5, { operator: 'between', min: 1, max: 6 }), true);
    assert.equal(confronta('Fire', { operator: 'neq', value: 'fire' }), false);
});

test('la forza di un Pokémon combina livello e tier: a pari livello conta la tier, a pari tier conta il livello, senza tier solo il livello', async () => {
    const { puntiTier, forzaDi } = require('../functions/fanta-server.js');
    assert.equal(puntiTier('Uber'), 8);
    assert.equal(puntiTier('DUber'), 8);
    assert.equal(puntiTier('OU'), 7);
    assert.equal(puntiTier('(DUU)'), 4.5, 'sotto la DUU');
    assert.equal(puntiTier('ZU'), 1);
    assert.equal(puntiTier('LC'), 0);
    for (const x of ['Illegal', 'CAP', '', undefined]) assert.equal(puntiTier(x), null, String(x));
    assert.ok(forzaDi(80, 'Uber', 600) < forzaDi(80, 'OU', 600), 'stesso livello: la tier più alta è più forte');
    assert.ok(forzaDi(80, 'OU', 600) < forzaDi(80, 'ZU', 600));
    assert.ok(forzaDi(70, 'OU', 500) < forzaDi(90, 'OU', 500), 'stessa tier: il livello più basso è più forte');
    assert.ok(forzaDi(70, 'OU', 500) < forzaDi(70, 'UU', 500));
    assert.ok(forzaDi(80, 'OU', 600) < forzaDi(80, 'OU', 400), 'a parità di tutto, più statistiche = più forte');
    assert.ok(forzaDi(70, 'ZU', 400) > forzaDi(70, 'OU', 400), 'livello basso ma tier bassa: non è tra i più forti');
    assert.equal(forzaDi(80, 'Illegal', 500), forzaDi(80, '', 500), 'senza tier vale il livello');
    // nel pool: i Pokémon della fascia più cara hanno tier alta e livello basso, quelli della più economica il contrario
    const f = await fanta();
    const candidati = f.candidatiDi('gen9randombattle');
    assert.ok(candidati.every(c => typeof c.tier === 'string'));
    const per = id => candidati.find(c => c.id === id);
    assert.equal(per('garchomp').tier, 'UUBL');
    assert.ok(per('koraidon').forza < per('garchomp').forza && per('garchomp').forza < per('pikachu').forza);
    const doppio = f.candidatiDi('gen9randomdoublesbattle');
    assert.equal(doppio.find(c => c.id === 'garchomp').tier, 'DUU', 'nel doppio la tier è quella del doppio');
    const vecchio = f.candidatiDi('gen4randombattle');
    assert.equal(vecchio.find(c => c.id === 'garchomp').tier, 'Uber', 'la tier è quella della generazione del formato');
});

test('la forza pesa anche il BST e le statistiche vere al livello del set (somma di HP, Atk, Def, SpA, SpD, Spe con EV, IV e natura)', async () => {
    const { forzaDi, sommaStatistiche, limitiDelPool, PESI_FORZA } = require('../functions/fanta-server.js');
    assert.deepEqual(PESI_FORZA, { livello: 1, tier: 1, bst: 1, statistiche: 1 }, 'quattro pesi uguali');
    // la somma delle statistiche vere: Venusaur L84 con 85 EV e 31 IV (Atk 0), natura neutra
    const base = { hp: 80, atk: 82, def: 83, spa: 100, spd: 100, spe: 80 };
    const set = { level: 84, evs: { hp: 85, atk: 0, def: 85, spa: 85, spd: 85, spe: 85 }, ivs: { hp: 31, atk: 0, def: 31, spa: 31, spd: 31, spe: 31 } };
    const calcolo = (b, iv, ev, lv) => Math.trunc(Math.trunc(2 * b + iv + Math.trunc(ev / 4)) * lv / 100);
    const atteso = (calcolo(80, 31, 85, 84) + 84 + 10) + [[82, 0, 0], [83, 31, 85], [100, 31, 85], [100, 31, 85], [80, 31, 85]].reduce((t, [b, iv, ev]) => t + calcolo(b, iv, ev, 84) + 5, 0);
    assert.equal(sommaStatistiche(base, set, 9, null), atteso);
    assert.ok(sommaStatistiche(base, set, 9, { plus: 'spa', minus: 'atk' }) > atteso - 5, 'la natura sposta le statistiche');
    assert.ok(sommaStatistiche(base, { ...set, level: 100 }, 9, null) > sommaStatistiche(base, set, 9, null), 'a livello più alto statistiche più alte');
    assert.equal(sommaStatistiche({ ...base, hp: 1 }, set, 9, null), atteso - (calcolo(80, 31, 85, 84) + 94) + 1, 'Shedinja: 1 HP');
    // con tutto il resto uguale, BST e statistiche vere più alti rendono più forte
    const limiti = { bst: [400, 700], statistiche: [1100, 1350] };
    assert.ok(forzaDi(80, 'OU', 650, 1300, limiti) < forzaDi(80, 'OU', 450, 1300, limiti), 'più BST = più forte');
    assert.ok(forzaDi(80, 'OU', 550, 1320, limiti) < forzaDi(80, 'OU', 550, 1150, limiti), 'più statistiche vere = più forte');
    // pesano davvero: a livello e tier uguali, 300 punti di BST spostano la forza di un quarto della scala (peso 1 su 4)
    const peso = forzaDi(80, 'OU', 400, 1225, limiti) - forzaDi(80, 'OU', 700, 1225, limiti);
    assert.ok(peso > 20000 && peso < 30000, `un quarto della scala (${peso})`);
    // le statistiche vere si confrontano con il pool; fuori dai limiti si ferma agli estremi
    assert.equal(forzaDi(80, 'OU', 550, 9999, limiti), forzaDi(80, 'OU', 550, 1350, limiti));
    assert.deepEqual(limitiDelPool([5, 1, 3, 2, 4, NaN]), [1, 5].map((x, i) => (i ? 5 : 1)));
    assert.equal(limitiDelPool([]), null);
    assert.equal(limitiDelPool([7, 7, 7]), null, 'tutti uguali: non si confronta');
    // nel pool vero: a parità di livello e tier gli estremi si ordinano come BST e statistiche
    const f = await fanta();
    const candidati = f.candidatiDi('gen9randombattle');
    assert.ok(candidati.every(c => Number.isFinite(c.bst) && Number.isFinite(c.statistiche) && Number.isFinite(c.forza)));
    const per = id => candidati.find(c => c.id === id);
    assert.ok(per('garchomp').statistiche > 1000 && per('garchomp').statistiche < 1600);
    const ordine = [...candidati].sort((a, b) => a.forza - b.forza);
    const prima = ordine.slice(0, 40), ultima = ordine.slice(-40);
    const media = (l, k) => l.reduce((t, c) => t + c[k], 0) / l.length;
    assert.ok(media(prima, 'statistiche') > media(ultima, 'statistiche') + 100 && media(prima, 'bst') > media(ultima, 'bst') + 100, 'i più forti hanno BST e statistiche più alti dei più deboli');
});

test('leggendari, mitici e Mega ci sono di base anche nei fantapokémon (si vietano con "Not allowed"); quelli salvati prima restano come erano', async () => {
    const f = await fanta();
    const candidati = f.candidatiDi('gen9randombattle');
    const speciale = v => { const d = f.pokedex()[candidati.find(c => c.id === v.id).chiaveBase]; return d.is_legendary === true || d.is_mythical === true; };
    const nuovo = (extra = {}) => REG({ versioneRegole: 2, ...extra });
    let con = 0, senza = 0, vecchi = 0;
    const vieta = { mode: 'SPECIFIC', operator: 'equals', value: 'Not allowed' };
    for (let i = 0; i < 25; i++) {
        con += f.creaPool({ reg: nuovo(), nome: 'Didi', seme: `n${i}` }).voci.filter(speciale).length;
        senza += f.creaPool({ reg: nuovo({ restrizioni: { pokemon: { is_legendary: { ...vieta }, is_mythical: { ...vieta } } } }), nome: 'Didi', seme: `n${i}` }).voci.filter(speciale).length;
        vecchi += f.creaPool({ reg: REG(), nome: 'Didi', seme: `n${i}` }).voci.filter(speciale).length;      // senza versioneRegole: come prima
    }
    assert.ok(con > 0, 'di base ci sono');
    assert.equal(senza, 0, '"Not allowed" li toglie');
    assert.equal(vecchi, 0, 'un formato salvato prima non li ammetteva: resta così');
});

test('squadraCasuale (la CPU): sceglie a caso dal suo pool un team valido che riempie il budget o ne lascia al massimo 2; ripetibile dal seme', async () => {
    const f = await fanta();
    const config = F.configDi(REG());
    let diversi = new Set();
    for (const random of FR.FORMATI) {
        const reg = REG({ fanta: { formatoRandom: random.id, crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(x => ({ ...x })) }, genRuleValue: String(random.gen) });
        for (let i = 0; i < 6; i++) {
            const pool = f.creaPool({ reg, nome: 'CPU', seme: `cpu${i}` });
            const scelti = F.squadraCasuale(pool.voci, F.configDi(reg), `s${i}`);
            const esito = F.validaScelta(pool.voci, scelti, F.configDi(reg));
            assert.equal(esito.ok, true, `${random.id}: ${esito.errori}`);
            assert.ok(esito.rimasti >= 0 && esito.rimasti <= 2, `${random.id}: restano ${esito.rimasti} crediti`);
            assert.deepEqual(F.squadraCasuale(pool.voci, F.configDi(reg), `s${i}`), scelti, 'stesso seme, stessa squadra');
            diversi.add(scelti.join());
        }
    }
    assert.ok(diversi.size > 30, 'scelte diverse da un pool all\'altro');
    // con altri crediti e altre dimensioni
    const pool = f.creaPool({ reg: REG(), nome: 'CPU', seme: 'x' });
    for (const cfg of [{ ...config, crediti: 20, squadra: 4 }, { ...config, crediti: 50, squadra: 5 }, { ...config, crediti: 71, squadra: 6 }]) {
        const s = F.squadraCasuale(pool.voci, cfg, 'y');
        assert.equal(F.validaScelta(pool.voci, s, cfg).ok, true, JSON.stringify(cfg));
    }
    // con un seme diverso, un'altra squadra dallo stesso pool
    assert.notDeepEqual(F.squadraCasuale(pool.voci, config, 'a'), F.squadraCasuale(pool.voci, config, 'b'));
    // un pool che non permette un team intero: niente squadra (invece di una squadra non valida)
    assert.deepEqual(F.squadraCasuale(pool.voci.slice(0, 3), config, 'a'), []);
});

test('partita vera con i fantateam: la CPU compone il suo e gioca fino in fondo contro un altro fantateam, senza scelte rifiutate', { timeout: 240000 }, async () => {
    const { giocaPartita, creaCasuale } = require('./ayuda-sim.js');
    const IA = require('../docs/cpu-ia.js');
    const { formatoSimulatore } = (() => {
        const server = fs.readFileSync(path.join(__dirname, '..', 'functions', 'partita.js'), 'utf8');
        return new Function('FormatoRandom', server.slice(server.indexOf('function generazioneFormato'), server.indexOf('function trovaRegolamento')) + '\nreturn { formatoSimulatore };')(FR);
    })();
    const f = await fanta();
    const reg = REG();
    const formato = formatoSimulatore(reg);
    for (let i = 0; i < 2; i++) {
        const team = seme => { const p = f.creaPool({ reg, nome: 'X', seme }); return f.impacchetta(p.voci, F.squadraCasuale(p.voci, F.configDi(reg), seme)); };
        const e = await giocaPartita({
            sim, formato, team1: team(`a${i}`), team2: team(`b${i}`),
            agente1: { tipo: 'cpu', cerebro: IA.crea({ Dex: sim.Dex, lato: 'p1', casuale: creaCasuale(i + 1) }) },
            agente2: { tipo: 'cpu', cerebro: IA.crea({ Dex: sim.Dex, lato: 'p2', casuale: creaCasuale(i + 50) }) },
            casuale: creaCasuale(i + 9), seme: [i + 1, 7, 11, 13]
        });
        assert.deepEqual(e.errori.map(x => `${x.lato} ${x.scelta} => ${x.messaggio}`), [], 'nessuna scelta rifiutata');
        assert.ok(!e.bloccata && !e.scaduta, `la partita deve finire (turni ${e.turni})`);
        assert.ok(e.turni >= 3);
    }
});

// ---------- il timer e il completamento a caso ----------
test('timer: spento di base, 5 minuti se acceso; sempre tra 1 e 60 minuti; scritto nel regolamento e nel riepilogo', () => {
    assert.deepEqual(F.configDi({}).timer, { attivo: false, minuti: 5 });
    assert.deepEqual(F.configDi({ fanta: { timer: { attivo: true } } }).timer, { attivo: true, minuti: 5 });
    assert.deepEqual(F.configDi({ fanta: { timer: { attivo: true, minuti: '12' } } }).timer, { attivo: true, minuti: 12 });
    assert.equal(F.configDi({ fanta: { timer: { attivo: true, minuti: 500 } } }).timer.minuti, 60);
    assert.equal(F.configDi({ fanta: { timer: { attivo: 'true', minuti: 0 } } }).timer.minuti, 1);
    assert.equal(F.configDi({ fanta: { timer: { attivo: 'no' } } }).timer.attivo, false, 'solo un vero sì lo accende');
    const base = F.configDi({});
    assert.match(F.problemiConfig({ ...base, timer: { attivo: true, minuti: 99 } }).join(), /timer goes from 1 to 60 minutes/);
    assert.deepEqual(F.problemiConfig({ ...base, timer: { attivo: false, minuti: 99 } }), [], 'spento: i minuti non contano');
    const reg = F.campiRegolamento({ ...base, timer: { attivo: true, minuti: 7 } });
    assert.deepEqual(reg.fanta.timer, { attivo: true, minuti: 7 });
    assert.match(F.riepilogo({ timer: { attivo: true, minuti: 7 } }), /· 7 min timer$/);
    assert.doesNotMatch(F.riepilogo({}), /timer/);
});

test('squadraCasuale con delle scelte di partenza: le tiene se ci stanno, e completa dentro i crediti', () => {
    const voci = [];
    F.PREDEFINITA.fasce.forEach((f, i) => { for (let k = 0; k < f.quota; k++) voci.push({ id: `f${i}p${k}`, prezzo: f.prezzo }); });
    const c = F.configDi({});
    for (let prova = 0; prova < 20; prova++) {
        const r = F.squadraCasuale(voci, c, `s${prova}`, ['f0p0', 'f1p0']);
        assert.equal(F.validaScelta(voci, r, c).ok, true);
        assert.deepEqual(r.slice(0, 2), ['f0p0', 'f1p0']);
        assert.ok(F.validaScelta(voci, r, c).rimasti <= 2, 'si cerca di finire il budget');
    }
    // senza scelte di partenza è quello di sempre
    assert.equal(F.validaScelta(voci, F.squadraCasuale(voci, c, 'x'), c).ok, true);
    // scelte che non sono del pool, doppie o troppe: si ignorano
    const strane = F.squadraCasuale(voci, c, 'y', ['nonesiste', 'f4p0', 'f4p0', 'f4p1']);
    assert.equal(F.validaScelta(voci, strane, c).ok, true);
    assert.deepEqual(strane.slice(0, 2), ['f4p0', 'f4p1']);
});

test('squadraCasuale: se le scelte fatte non lasciano crediti per i posti che mancano, si tolgono le ultime e si riassegnano a caso', () => {
    const voci = [];
    F.PREDEFINITA.fasce.forEach((f, i) => { for (let k = 0; k < f.quota; k++) voci.push({ id: `f${i}p${k}`, prezzo: f.prezzo }); });
    const c = F.configDi({});
    // 12 + 12 + 8 + 5 = 37: sopra i crediti → si toglie l'ultimo (5) e anche il penultimo non serve: 12 + 12 + 8 = 32 lascia 4 crediti per 3 posti
    // da 1 credito (le più economiche costano 1): ci sta
    const r = F.squadraCasuale(voci, c, 'a', ['f0p0', 'f0p1', 'f1p0', 'f2p0']);
    assert.equal(F.validaScelta(voci, r, c).ok, true);
    assert.equal(r.includes('f2p0'), false);
    assert.deepEqual(r.slice(0, 3), ['f0p0', 'f0p1', 'f1p0']);
    // 12 + 12 + 8 + 8 + 1 (= 41) manca ancora 1 posto: tolto l'ultimo (1) e il 4° (8): 32 + 3 posti con 4 crediti, ma poi...
    const r2 = F.squadraCasuale(voci, c, 'b', ['f0p0', 'f0p1', 'f1p0', 'f1p1', 'f4p0']);
    assert.equal(F.validaScelta(voci, r2, c).ok, true);
    assert.deepEqual(r2.slice(0, 3), ['f0p0', 'f0p1', 'f1p0']);
    // un pool che non permette nessun team: niente
    assert.deepEqual(F.squadraCasuale(voci.slice(0, 3), c, 'c', ['f0p0']), []);
});
