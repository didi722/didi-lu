'use strict';
// Il fantapokémon, lato server (functions/partita.js, functions/fanta-server.js): la costruzione del fantateam subito prima del match.
//   - ogni giocatore riceve il suo pool (Pokémon del Random Battle del formato in fasce di prezzo) e i crediti uguali per tutti;
//   - il fantateam si controlla (quanti Pokémon, crediti, solo Pokémon del pool) e vale per tutto il match (tutti i set);
//   - al match successivo si tiene o se ne chiede uno nuovo (e il vecchio si perde); un pool nuovo non si pesca finché non si è giocato;
//   - pool e team stanno solo sul server; in partita il team non ha nome: le statistiche sono quelle dei Random (conta l'allenatore);
//   - le amichevoli e le stagioni lo giocano allo stesso modo.
// Il server gira qui con il simulatore del sito al posto del pacchetto "pokemon-showdown" e con un database finto in memoria.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { caricaRandoms } = require('./ayuda-sim.js');
const { creaDb } = require('./db-finto.js');
const F = require('../docs/fantapokemon.js');

let contatoreSemi = 0;
let sim = null;
let server = null;
async function caricaServer() {
    if (!server) {
        ({ sim } = await caricaRandoms());
        sim.PRNG.generateSeed = () => [++contatoreSemi, 7, 11, 13];
        const originale = Module._load;
        Module._load = function (richiesta, ...resto) {
            if (richiesta === 'pokemon-showdown') return sim;
            return originale.call(this, richiesta, ...resto);
        };
        try { server = require('../functions/partita.js'); } finally { Module._load = originale; }
    }
    return server;
}

const GARCHOMP = `Garchomp @ Life Orb
Ability: Rough Skin
Level: 100
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Earthquake
- Outrage
- Swords Dance
- Stone Edge`;

const FANTA = {
    categoria: 'Fanta Gen 9', strutturaSito: 'fanta', genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', generationalMechanics: false,
    fanta: { formatoRandom: 'gen9randombattle', crediti: 36, squadra: 6, fasce: F.PREDEFINITA.fasce.map(f => ({ ...f })) }
};
const REGOLAMENTI = {
    r1: { categoria: 'OU', strutturaSito: 'custom', genRuleType: 'up_to', genRuleValue: '9', baseTier: 'OU', battleStyle: 'singles' },
    r2: FANTA,
    r3: { ...FANTA, categoria: 'Fanta Gen 9 Campo', campoFisso: ['rain'] },
    r5: { ...FANTA, categoria: 'Fanta Timer', fanta: { ...FANTA.fanta, timer: { attivo: true, minuti: 5 } } },
    r4: { ...FANTA, categoria: 'Fanta Doppio', battleStyle: 'doubles', fanta: { ...FANTA.fanta, formatoRandom: 'gen9randomdoublesbattle' } }
};

function mondo(extra = {}) {
    return {
        users: { u1: { name: 'Didi' }, u2: { name: 'Lu' }, u3: { name: 'Terzo' } },
        regolamenti: JSON.parse(JSON.stringify(REGOLAMENTI)),      // una copia: un test può cambiare i formati senza toccare gli altri
        players: { didi: { teams: { t1: { nome: 'Didi OU', categoria: 'OU', testoShowdown: GARCHOMP } } }, lu: { teams: {} }, terzo: { teams: {} } },
        seasons: {
            s1: {
                info: { id: 's1', name: 'Stagione di prova', status: 'playing', best_of: 3 },
                showdowns: {
                    sd1: { info: { player1: 'Didi', player2: 'Lu', categoria: 'Fanta Gen 9', data: '2026-10-20' } },
                    sd2: { info: { player1: 'Didi', player2: 'Lu', categoria: 'OU', data: '2026-10-21' } }
                }
            }
        },
        ...extra
    };
}

async function creaCasa(dati = mondo(), orologio = null) {
    const P = await caricaServer();
    contatoreSemi = 0;
    const db = creaDb(dati);
    const effetti = { replay: [], registrati: [] };
    const servizio = P.creaServizio({
        db,
        salvaReplay: async (percorso) => { effetti.replay.push(percorso); return 'https://replay.test/x'; },
        registraRisultato: async r => { effetti.registrati.push(r); },
        segreto: 'segreto-di-prova',
        sito: 'https://esempio.test',
        ora: () => (orologio ? orologio.ms : 1_700_000_000_000)
    });
    return { P, db, servizio, effetti };
}

function sceltaDecisa(richiesta) {
    const squadra = richiesta.side.pokemon;
    if (richiesta.teamPreview) {
        const n = richiesta.maxChosenTeamSize || squadra.length;
        return 'team ' + squadra.map((_, i) => i + 1).slice(0, n).join('');
    }
    const usati = new Set();
    if (richiesta.forceSwitch) {
        return richiesta.forceSwitch.map(deve => {
            if (!deve) return 'pass';
            const i = squadra.findIndex((p, k) => !p.active && !p.condition.endsWith(' fnt') && !usati.has(k));
            if (i < 0) return 'pass';
            usati.add(i);
            return `switch ${i + 1}`;
        }).join(', ');
    }
    const doppio = richiesta.active.length > 1;
    return richiesta.active.map((a, slot) => {
        if (squadra[slot].condition.endsWith(' fnt') || squadra[slot].commanding) return 'pass';
        const mosse = a.moves.map((m, j) => ({ m, j, forza: sim.Dex.moves.get(m.id || m.move).basePower || 0 })).filter(x => !x.m.disabled && x.m.pp !== 0);
        if (!mosse.length) return 'move 1';
        mosse.sort((x, y) => y.forza - x.forza);
        const { m, j } = mosse[0];
        let bersaglio = '';
        if (doppio && ['normal', 'any', 'adjacentFoe'].includes(m.target)) bersaglio = ' 1';
        else if (doppio && m.target === 'adjacentAlly') bersaglio = ` ${-(slot === 0 ? 2 : 1)}`;
        else if (doppio && m.target === 'adjacentAllyOrSelf') bersaglio = ` ${-(slot + 1)}`;
        return `move ${j + 1}${bersaglio}`;
    }).join(', ');
}

async function giocaFinoInFondo(servizio, db, idPartita, { massimo = 4000 } = {}) {
    let inviate = 0;
    for (let giro = 0; giro < massimo; giro++) {
        if (db.leggi(`partite/${idPartita}/stato`) !== 'in_corso') return { inviate, stato: db.leggi(`partite/${idPartita}/stato`) };
        let mosso = false;
        for (const lato of ['p1', 'p2']) {
            const r = db.leggi(`partite/${idPartita}/privato/${lato}/richiesta`);
            if (!r || db.leggi(`partite/${idPartita}/haScelto/${lato}`) === r.passo) continue;
            const richiesta = JSON.parse(r.json);
            if (richiesta.wait) continue;
            await servizio.inviaScelta(lato === 'p1' ? 'u1' : 'u2', { id: idPartita, passo: r.passo, scelta: sceltaDecisa(richiesta) });
            inviate++;
            mosso = true;
        }
        if (!mosso) return { inviate, stato: db.leggi(`partite/${idPartita}/stato`), fermo: true };
    }
    return { inviate, stato: db.leggi(`partite/${idPartita}/stato`), troppoLunga: true };
}

const rifiutata = async (promessa, testo) => {
    await assert.rejects(promessa, e => {
        assert.equal(e.constructor.name, 'ErroreUtente', String(e && e.stack));
        if (testo) assert.match(e.message, testo);
        return true;
    });
};

// Un fantateam che sta nei crediti: i primi sei Pokémon del pool, ordinati dal più economico, finché stanno
function squadraEconomica(vista, { crediti = 36, squadra = 6 } = {}) {
    const ordine = vista.voci.slice().sort((a, b) => a.prezzo - b.prezzo || a.id.localeCompare(b.id));
    const scelti = [];
    let spesa = 0;
    for (const v of ordine) {
        if (scelti.length === squadra) break;
        if (spesa + v.prezzo <= crediti) { scelti.push(v.id); spesa += v.prezzo; }
    }
    return scelti;
}
// Il più caro che sta nei crediti (un team "stellare": due della fascia alta e il resto economico)
function squadraStellare(vista, { crediti = 36, squadra = 6 } = {}) {
    const alta = vista.voci.filter(v => v.fascia === 0).slice(0, 2);
    const resto = vista.voci.filter(v => v.fascia === 4).slice(0, squadra - alta.length);
    return [...alta, ...resto].map(v => v.id);
}

// Le specie di un team impacchettato, come id (il simulatore le scrive con trattino o con spazio a seconda del punto)
const specieDi = packed => sim.Teams.unpack(packed).map(s => sim.Dex.species.get(s.species).id);
const specieVista = (vista, scelti) => scelti.map(id => sim.Dex.species.get(vista.voci.find(x => x.id === id).specie).id);

const idPartita = 's1__sd1__m1';
async function apriStagione(casa, showdown = 'sd1') {
    const aperta = await casa.servizio.apriPartita('u1', { stagione: 's1', showdown, match: 1 });
    return aperta;
}

// ---------- la partita ----------
test('apriPartita: un formato fantapokémon nasce con info.fanta, un custom game di Showdown e le clausole dei custom', async () => {
    const casa = await creaCasa();
    const aperta = await apriStagione(casa);
    assert.equal(aperta.id, idPartita);
    assert.equal(aperta.info.fanta, true);
    assert.equal(aperta.info.random, undefined, 'non è un Random');
    assert.match(aperta.info.formato, /^gen9customgame@@@/);
    assert.match(aperta.info.formato, /Picked Team Size = 4/);
    assert.match(aperta.info.formato, /Sleep Clause Mod,Endless Battle Clause/);
    assert.doesNotMatch(aperta.info.formato, /Terastal Clause|Dynamax Clause/, 'le meccaniche seguono il Random Battle: Teracristal e Dynamax ammessi');
    assert.equal(casa.db.leggi(`partite/${idPartita}/stato`), 'lobby');
    const doppio = await casa.servizio.apriPartita('u1', { stagione: 's1', showdown: 'sd1', match: 2 });
    assert.equal(doppio.info.fanta, true);

    // il campo fisso di un formato custom vale anche qui
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Gen 9 Campo';
    const conCampo = await creaCasa(dati);
    assert.deepEqual((await apriStagione(conCampo)).info.campoFisso, ['rain']);

    // un formato che non è fanta non cambia
    const normale = await apriStagione(await creaCasa(), 'sd2');
    assert.equal(normale.info.fanta, undefined);
});

test('il fantapokémon in doppio si gioca in doppio', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Doppio';
    const casa = await creaCasa(dati);
    assert.match((await apriStagione(casa)).info.formato, /^gen9doublescustomgame@@@/);
    const vista = await casa.servizio.fantaPartita('u1', { id: idPartita });
    assert.equal(vista.voci.length, 20);
});

// ---------- il pool e il team ----------
test('fantaPartita: ognuno riceve il suo pool (stessi crediti, fasce e quote), lo stesso a ogni richiesta, senza il set completo', async () => {
    const casa = await creaCasa();
    await apriStagione(casa);
    const a = await casa.servizio.fantaPartita('u1', { id: idPartita });
    assert.equal(a.ok, true);
    assert.equal(a.fase, 'costruzione');
    assert.equal(a.crediti, 36);
    assert.equal(a.squadra, 6);
    assert.deepEqual(a.fasce.map(f => [f.prezzo, f.quota]), [[12, 2], [8, 3], [5, 4], [3, 5], [1, 6]]);
    assert.equal(a.voci.length, 20);
    assert.deepEqual(a.scelti, []);
    assert.equal(a.valida, false);
    for (let i = 0; i < 5; i++) assert.equal(a.voci.filter(v => v.fascia === i).length, F.PREDEFINITA.fasce[i].quota);
    assert.equal(JSON.stringify(a).includes('"json"'), false, 'il set completo resta sul server');
    assert.ok(a.voci.every(v => v.specie && v.mosse.length && typeof v.livello === 'number'));
    // quello che serve al tooltip delle statistiche (natura, EV e IV del set): le stat si ricalcolano come le farà il simulatore
    assert.ok(a.voci.every(v => v.evs && typeof v.evs === 'object' && Object.values(v.evs).every(n => Number.isInteger(n) && n >= 0 && n <= 255)), 'gli EV di ogni Pokémon');
    assert.ok(a.voci.every(v => v.natura === undefined || typeof v.natura === 'string'));
    assert.ok(a.voci.every(v => v.ivs === undefined || Object.values(v.ivs).every(n => Number.isInteger(n) && n >= 0 && n <= 31)));
    assert.equal(JSON.stringify(a).includes('"movepool"'), false);

    const ancora = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'stato' });
    assert.deepEqual(ancora.voci, a.voci, 'stesso pool a ogni richiesta (finché non si gioca)');
    const lui = await casa.servizio.fantaPartita('u2', { id: idPartita });
    assert.notDeepEqual(lui.voci.map(v => v.id), a.voci.map(v => v.id), 'ogni allenatore ha il suo pool');
    assert.equal(lui.crediti, 36, 'i crediti sono uguali per tutti');

    // il pool sta in un nodo chiuso del server, per giocatore e formato; non nella parte pubblica della partita
    assert.ok(casa.db.leggi('fantaSquadre/u1/fantagen9'));
    assert.ok(casa.db.leggi('fantaSquadre/u2/fantagen9'));
    assert.equal(JSON.stringify(casa.db.leggi(`partite/${idPartita}`)).includes(a.voci[0].specie), false, 'il pool non si vede nella parte pubblica');
});

test('fantaPartita: solo chi gioca, solo un fantapokémon, solo in lobby, e solo azioni che esistono', async () => {
    const casa = await creaCasa();
    await apriStagione(casa);
    await rifiutata(casa.servizio.fantaPartita('u3', { id: idPartita }), /Non sei uno dei due/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: 'non-esiste' }), /inesistente/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: '../x' }), /Invalid match/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'boh' }), /Unknown action/);
    const normale = await apriStagione(casa, 'sd2');
    await rifiutata(casa.servizio.fantaPartita('u1', { id: normale.id }), /not a fantapokémon/);
});

test('conferma: il team deve avere il numero giusto di Pokémon, stare nei crediti ed essere del pool; poi si dice "pronto"', async () => {
    const casa = await creaCasa();
    await apriStagione(casa);
    const v = await casa.servizio.fantaPartita('u1', { id: idPartita });
    const fascia0 = v.voci.filter(x => x.fascia === 0).map(x => x.id);
    const fascia1 = v.voci.filter(x => x.fascia === 1).map(x => x.id);

    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: [] }), /Pick exactly 6/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: v.voci.slice(0, 3).map(x => x.id) }), /Pick exactly 6/);
    // due della fascia più alta + quattro della seconda: 24 + 32 = 56 crediti
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: [...fascia0, ...fascia1, ...v.voci.filter(x => x.fascia === 2).slice(0, 1).map(x => x.id)] }), /over budget/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: [...squadraEconomica(v).slice(0, 5), 'mewtwo-finto'] }), /not in your pool/);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: [...squadraEconomica(v).slice(0, 5), squadraEconomica(v)[0]] }), /twice/);
    assert.notEqual(casa.db.leggi(`partite/${idPartita}/pronti/p1`), true, 'nessun "pronto" con un team non valido');
    assert.equal(casa.db.leggi(`partiteServer/${idPartita}/team/p1`), null);

    // un team di un altro giocatore non vale: i Pokémon devono essere nel proprio pool
    const suo = await casa.servizio.fantaPartita('u2', { id: idPartita });
    const soloSuoi = suo.voci.map(x => x.id).filter(x => !v.voci.some(y => y.id === x));
    assert.ok(soloSuoi.length >= 6, 'i due pool sono diversi');

    const scelti = squadraEconomica(v);
    const ok = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti });
    assert.deepEqual(ok.scelti, scelti);
    assert.equal(ok.valida, true);
    assert.ok(ok.spesa <= 36);
    assert.equal(casa.db.leggi(`partite/${idPartita}/pronti/p1`), true);
    assert.equal(casa.db.leggi(`partite/${idPartita}/stato`), 'lobby', 'serve anche l\'altro');
    const packed = casa.db.leggi(`partiteServer/${idPartita}/team/p1/packed`);
    assert.deepEqual(specieDi(packed), specieVista(v, scelti));
    assert.equal(JSON.stringify(casa.db.leggi(`partite/${idPartita}`)).includes('Rough Skin'), false);

    // si può ritirare il "pronto" e cambiare la scelta (stesso pool)
    await casa.servizio.pronto('u1', { id: idPartita, pronto: false });
    assert.equal(casa.db.leggi(`partite/${idPartita}/pronti/p1`), false);
    const altro = squadraStellare(v);
    const stella = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: altro });
    assert.deepEqual(stella.scelti, altro);
    assert.ok(stella.spesa <= 36 && stella.spesa > ok.spesa);
    const dopo = await casa.servizio.fantaPartita('u1', { id: idPartita });
    assert.deepEqual(dopo.voci, v.voci, 'il pool non cambia mentre si sceglie');
    assert.deepEqual(dopo.scelti, altro, 'il team scelto si ritrova se si ricarica la pagina');
});

test('"pronto" senza aver costruito il fantateam non vale', async () => {
    const casa = await creaCasa();
    await apriStagione(casa);
    await rifiutata(casa.servizio.pronto('u1', { id: idPartita, pronto: true }), /Build your fantateam first/);
    await rifiutata(casa.servizio.pronto('u1', { id: idPartita, team: 'Didi OU' }), /Build your fantateam first/);
    await casa.servizio.pronto('u1', { id: idPartita, pronto: false });
    assert.equal(casa.db.leggi(`partite/${idPartita}/pronti/p1`), false);
});

test('quando tutti e due hanno il fantateam il match parte; il team non ha nome e il match si salva come i Random (senza team né Pokémon)', async () => {
    const casa = await creaCasa();
    const { servizio, db, effetti } = casa;
    await apriStagione(casa);
    await db.ref(`partite/${idPartita}/info/bestOf`).set(2);          // i set di Showdown sono lunghi da rigiocare: due invece di tre
    const v1 = await servizio.fantaPartita('u1', { id: idPartita });
    const v2 = await servizio.fantaPartita('u2', { id: idPartita });
    await servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(v1) });
    assert.equal(db.leggi(`partite/${idPartita}/stato`), 'lobby');
    await servizio.fantaPartita('u2', { id: idPartita, azione: 'conferma', scelti: squadraStellare(v2) });
    assert.equal(db.leggi(`partite/${idPartita}/stato`), 'in_corso');
    assert.equal(db.leggi(`partite/${idPartita}/team`), null, 'nessun nome di team: contano il match e l\'Elo');
    assert.ok(db.leggi(`partite/${idPartita}/privato/p1/richiesta`), 'anteprima squadre pronta');
    const richiesta = JSON.parse(db.leggi(`partite/${idPartita}/privato/p1/richiesta`).json);
    assert.equal(richiesta.teamPreview, true, 'si gioca con l\'anteprima squadre come nei custom (4 su 6)');
    assert.equal(richiesta.maxChosenTeamSize, 4);
    assert.equal(richiesta.side.pokemon.length, 6);

    // a partita iniziata non si cambia più nulla
    await rifiutata(servizio.fantaPartita('u1', { id: idPartita }), /già iniziato/);

    // lo stesso fantateam per ogni set del match
    const squadre = new Set();
    const guarda = () => { const t = db.leggi(`partiteServer/${idPartita}/team`); if (t) squadre.add(`${t.p1.packed}#${t.p2.packed}`); };
    guarda();
    const visti = new Set([1]);
    for (let giro = 0; giro < 4000 && db.leggi(`partite/${idPartita}/stato`) === 'in_corso'; giro++) {
        for (const lato of ['p1', 'p2']) {
            const r = db.leggi(`partite/${idPartita}/privato/${lato}/richiesta`);
            if (!r || db.leggi(`partite/${idPartita}/haScelto/${lato}`) === r.passo) continue;
            const rich = JSON.parse(r.json);
            if (rich.wait) continue;
            await servizio.inviaScelta(lato === 'p1' ? 'u1' : 'u2', { id: idPartita, passo: r.passo, scelta: sceltaDecisa(rich) });
            const set = db.leggi(`partite/${idPartita}/setCorrente`);
            if (!visti.has(set)) { visti.add(set); guarda(); }
        }
    }
    assert.equal(db.leggi(`partite/${idPartita}/stato`), 'da_salvare', 'in stagione si giocano sempre tutti i set');
    assert.equal(visti.size, 2);
    assert.equal(squadre.size, 1, 'il fantateam vale per tutto il match: stessi team a ogni set');

    await servizio.salvaPartita(idPartita);
    assert.equal(db.leggi(`partite/${idPartita}/stato`), 'salvata');
    assert.equal(effetti.registrati.length, 1);
    const r = effetti.registrati[0];
    assert.equal(r.categoria, 'Fanta Gen 9');
    assert.equal(r.team1, '');
    assert.equal(r.team2, '');
    assert.equal(r.player1, 'Didi');
    assert.equal(r.player2, 'Lu');
    assert.match(r.score, /^\d-\d$/);
    assert.deepEqual(Object.keys(r.replays), ['set1', 'set2']);
    assert.deepEqual(Object.keys(r.setStats), ['set1', 'set2']);

    // il fantateam ha giocato: al prossimo match si tiene o si cambia
    assert.equal(db.leggi('fantaSquadre/u1/fantagen9/giocata'), true);
    assert.equal(db.leggi('fantaSquadre/u2/fantagen9/giocata'), true);
});

test('al match successivo: il fantateam che ha giocato si tiene oppure si butta (nuovo pool); un pool nuovo non si pesca prima di aver giocato', async () => {
    const casa = await creaCasa();
    const { servizio, db } = casa;
    await apriStagione(casa);
    const v1 = await servizio.fantaPartita('u1', { id: idPartita });
    const v2 = await servizio.fantaPartita('u2', { id: idPartita });
    const team1 = squadraEconomica(v1);

    // prima di giocare: niente pool nuovo (si può solo cambiare la scelta dallo stesso pool)
    await servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: team1 });
    await rifiutata(servizio.fantaPartita('u1', { id: idPartita, azione: 'nuova' }), /only after playing a match/);
    // "tieni" prima di aver giocato vale come confermare di nuovo lo stesso team (senza un team, non c'è niente da tenere)
    await rifiutata(servizio.fantaPartita('u2', { id: idPartita, azione: 'tieni' }), /no fantateam to keep/);
    assert.deepEqual((await servizio.fantaPartita('u1', { id: idPartita })).voci, v1.voci);

    await servizio.fantaPartita('u2', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(v2) });
    assert.equal(db.leggi(`partite/${idPartita}/stato`), 'in_corso');

    // match 2 (stesso formato, stessi giocatori): chi ha giocato sceglie se tenere il team
    const m2 = await servizio.apriPartita('u1', { stagione: 's1', showdown: 'sd1', match: 2 });
    const id2 = m2.id;
    const scelta = await servizio.fantaPartita('u1', { id: id2 });
    assert.equal(scelta.fase, 'scelta');
    assert.deepEqual(scelta.scelti, team1, 'il team di prima è lì');
    assert.deepEqual(scelta.voci, v1.voci, 'e il suo pool');
    // chi ha giocato non può "ricostruire" dallo stesso pool: o lo tiene, o ne chiede uno nuovo
    await rifiutata(servizio.fantaPartita('u1', { id: id2, azione: 'conferma', scelti: squadraStellare(v1) }), /keep it or ask for a new one/);

    const tenuto = await servizio.fantaPartita('u1', { id: id2, azione: 'tieni' });
    assert.deepEqual(tenuto.scelti, team1);
    assert.equal(db.leggi(`partite/${id2}/pronti/p1`), true);
    assert.deepEqual(specieDi(db.leggi(`partiteServer/${id2}/team/p1/packed`)), specieVista(v1, team1));

    // l'altro butta il suo: pool nuovo, team vecchio perso
    const sceltaLu = await servizio.fantaPartita('u2', { id: id2 });
    assert.equal(sceltaLu.fase, 'scelta');
    const nuova = await servizio.fantaPartita('u2', { id: id2, azione: 'nuova' });
    assert.equal(nuova.fase, 'costruzione');
    assert.deepEqual(nuova.scelti, []);
    assert.notDeepEqual(nuova.voci.map(v => v.id), v2.voci.map(v => v.id), 'un pool nuovo');
    assert.equal(db.leggi('fantaSquadre/u2/fantagen9/giocata'), false);
    assert.equal(db.leggi(`partite/${id2}/pronti/p2`), false);
    await rifiutata(servizio.fantaPartita('u2', { id: id2, azione: 'nuova' }), /only after playing a match/);
    await servizio.fantaPartita('u2', { id: id2, azione: 'conferma', scelti: squadraEconomica(nuova) });
    assert.equal(db.leggi(`partite/${id2}/stato`), 'in_corso');
});

test('se il formato cambia (crediti, fasce, restrizioni) i pool già dati non valgono più', async () => {
    const casa = await creaCasa();
    await apriStagione(casa);
    const prima = await casa.servizio.fantaPartita('u1', { id: idPartita });
    await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(prima) });
    await casa.db.ref('regolamenti/r2/fanta/crediti').set(30);
    const dopo = await casa.servizio.fantaPartita('u1', { id: idPartita });
    assert.equal(dopo.crediti, 30);
    assert.deepEqual(dopo.scelti, [], 'il team vecchio era per un altro formato');
    assert.notDeepEqual(dopo.voci.map(v => v.id), prima.voci.map(v => v.id));
    assert.equal(casa.db.leggi(`partite/${idPartita}/pronti/p1`), false);
});

test('un formato fantapokémon che non ha abbastanza Pokémon non si può giocare: l\'errore lo dice a chi sta per giocare', async () => {
    const dati = mondo();
    dati.regolamenti.r2.restrizioni = { pokemon: { bst: { mode: 'SPECIFIC', operator: 'gt', value: '900' } } };
    const casa = await creaCasa(dati);
    await apriStagione(casa);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita }), /can't build a pool right now/);
});

// ---------- amichevoli ----------
test('amichevole su un fantapokémon: nessun team del Box da avere, i team cambiabili non esistono, e non si salva nulla', async () => {
    const casa = await creaCasa();
    const { servizio, db, effetti } = casa;
    // Lu non ha nessun team nel Box: nei fantapokémon non serve
    const sfida = await servizio.sfidaAmichevole('u2', { a: 'Didi', tipo: 'formato', categoria: 'Fanta Gen 9', bestOf: 3, cambioTeam: true });
    const s = db.leggi(`sfide/amichevoli/${sfida.id}`);
    assert.equal(s.fanta, true);
    assert.equal(s.random, false);
    assert.equal(s.cambioTeam, false, 'il fantateam vale per tutto il match');
    const { partita } = await servizio.rispondiAmichevole('u1', { id: sfida.id, risposta: 'accetta' });
    const info = db.leggi(`partite/${partita}/info`);
    assert.equal(info.fanta, true);
    assert.equal(info.cambioTeam, false);
    assert.match(info.formato, /^gen9customgame@@@/);

    const p1 = await servizio.fantaPartita('u2', { id: partita });      // Lu ha sfidato: è p1
    const p2 = await servizio.fantaPartita('u1', { id: partita });
    assert.equal(p1.voci.length, 20);
    await servizio.fantaPartita('u2', { id: partita, azione: 'conferma', scelti: squadraEconomica(p1) });
    await servizio.fantaPartita('u1', { id: partita, azione: 'conferma', scelti: squadraEconomica(p2) });
    assert.equal(db.leggi(`partite/${partita}/stato`), 'in_corso');
    assert.equal(db.leggi(`partite/${partita}/team`), null);
    assert.deepEqual(effetti.registrati, []);
});

test('amichevole su un fantapokémon: si gioca fino in fondo, il fantateam resta lo stesso, e a fine partita sparisce tutto dal server tranne il fantateam del giocatore', async () => {
    const casa = await creaCasa();
    const { servizio, db } = casa;
    const sfida = await servizio.sfidaAmichevole('u1', { a: 'Lu', tipo: 'formato', categoria: 'Fanta Gen 9', bestOf: 1 });
    const { partita } = await servizio.rispondiAmichevole('u2', { id: sfida.id, risposta: 'accetta' });
    const v1 = await servizio.fantaPartita('u1', { id: partita });
    const v2 = await servizio.fantaPartita('u2', { id: partita });
    await servizio.fantaPartita('u1', { id: partita, azione: 'conferma', scelti: squadraEconomica(v1) });
    await servizio.fantaPartita('u2', { id: partita, azione: 'conferma', scelti: squadraEconomica(v2) });
    const fine = await giocaFinoInFondo(servizio, db, partita);
    assert.equal(fine.stato, 'conclusa', JSON.stringify(fine));
    assert.equal(db.leggi(`partiteServer/${partita}`), null, 'a fine partita team e scelte spariscono dal server');
    // il fantateam del giocatore resta (per la prossima amichevole: tenerlo o cambiarlo), ma a parte da quello delle stagioni
    assert.equal(db.leggi('fantaSquadre/u1/fantagen9__amichevole/giocata'), true);
    assert.equal(db.leggi('fantaSquadre/u1/fantagen9__amichevole/scelti').length, 6);
    assert.equal(db.leggi('fantaSquadre/u1/fantagen9'), null, 'allenarsi con un amico non tocca il fantateam delle stagioni');
    assert.equal(db.leggi('fantaSquadre/u2/fantagen9'), null);
});

test('un formato Random e un formato custom continuano a funzionare come prima (niente fanta)', async () => {
    const dati = mondo();
    dati.regolamenti.r5 = { categoria: 'Random Gen 9', strutturaSito: 'random', formatoSimulatore: 'gen9randombattle', genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', generationalMechanics: true };
    const casa = await creaCasa(dati);
    const sfida = await casa.servizio.sfidaAmichevole('u1', { a: 'Lu', tipo: 'formato', categoria: 'Random Gen 9', bestOf: 1 });
    const s = casa.db.leggi(`sfide/amichevoli/${sfida.id}`);
    assert.equal(s.random, true);
    assert.ok(!s.fanta);
    const { partita } = await casa.servizio.rispondiAmichevole('u2', { id: sfida.id, risposta: 'accetta' });
    assert.equal(casa.db.leggi(`partite/${partita}/info/fanta`), null);
    await rifiutata(casa.servizio.fantaPartita('u1', { id: partita }), /not a fantapokémon/);
    // un custom senza team nel Box continua a non poter sfidare
    await rifiutata(casa.servizio.sfidaAmichevole('u2', { a: 'Didi', tipo: 'formato', categoria: 'OU', bestOf: 1 }), /no usable team/);
});

// ---------- il timer della costruzione ----------
test('timer: parte quando il giocatore vede il suo pool, i millisecondi li conta il server e ricaricare non lo rimette a zero', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Timer';
    const orologio = { ms: 1_700_000_000_000 };
    const casa = await creaCasa(dati, orologio);
    await apriStagione(casa);
    const a = await casa.servizio.fantaPartita('u1', { id: idPartita });
    assert.deepEqual(a.timer, { minuti: 5, restano: 300000 });
    orologio.ms += 120000;
    const b = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'stato' });
    assert.equal(b.timer.restano, 180000, 'ricaricando la pagina il tempo è quello che è passato davvero');
    assert.deepEqual(b.voci, a.voci, 'e il pool è lo stesso');
    // l'altro giocatore ha il suo, che parte quando vede il suo pool
    const lui = await casa.servizio.fantaPartita('u2', { id: idPartita });
    assert.equal(lui.timer.restano, 300000);
    // un formato senza timer non ne ha
    const senza = await creaCasa();
    await apriStagione(senza);
    assert.equal((await senza.servizio.fantaPartita('u1', { id: idPartita })).timer, undefined);
    await rifiutata(senza.servizio.fantaPartita('u1', { id: idPartita, azione: 'scadenza' }), /no timer/);
});

test('timer: a tempo scaduto il server completa il fantateam a caso (tenendo le scelte che ci stanno) e vale come "Ready"; prima no', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Timer';
    const orologio = { ms: 1_700_000_000_000 };
    const casa = await creaCasa(dati, orologio);
    await apriStagione(casa);
    const a = await casa.servizio.fantaPartita('u1', { id: idPartita });
    const ordine = a.voci.slice().sort((x, y) => x.prezzo - y.prezzo || x.id.localeCompare(y.id));
    const poche = [ordine[0].id, ordine[1].id];

    orologio.ms += 100000;
    await rifiutata(casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'scadenza', scelti: poche }), /not over yet/);
    assert.notEqual(casa.db.leggi(`partite/${idPartita}/pronti/p1`), true);

    orologio.ms += 200000;
    const fine = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'scadenza', scelti: poche });
    assert.equal(fine.valida, true);
    assert.equal(fine.scelti.length, 6);
    assert.deepEqual(fine.scelti.slice(0, 2), poche, 'le scelte che ci stanno restano, nell\'ordine');
    assert.ok(fine.spesa <= 36);
    assert.equal(casa.db.leggi(`partite/${idPartita}/pronti/p1`), true, 'il fantateam completato vale come Ready');
    assert.equal(fine.timer.restano, 0, 'e il tempo è finito');
});

test('timer: dopo un match parte già dalla scelta tieni/cambia; a zero si tiene il fantateam; chiedere un pool nuovo non lo riporta a zero', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Timer';
    const orologio = { ms: 1_700_000_000_000 };
    const casa = await creaCasa(dati, orologio);
    const { servizio, db } = casa;
    await apriStagione(casa);
    const v1 = await servizio.fantaPartita('u1', { id: idPartita });
    const v2 = await servizio.fantaPartita('u2', { id: idPartita });
    const team1 = squadraEconomica(v1);
    await servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: team1 });
    await servizio.fantaPartita('u2', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(v2) });
    assert.equal(db.leggi('fantaSquadre/u1/fantagen9timer/inizio') === undefined || db.leggi('fantaSquadre/u1/fantagen9timer/inizio') === null, true, 'il match inizia: il timer di quello dopo riparte da capo');

    orologio.ms += 3_600_000;           // un'ora dopo
    const m2 = await servizio.apriPartita('u1', { stagione: 's1', showdown: 'sd1', match: 2 });
    const scelta = await servizio.fantaPartita('u1', { id: m2.id });
    assert.equal(scelta.fase, 'scelta');
    assert.deepEqual(scelta.timer, { minuti: 5, restano: 300000 }, 'il timer parte dalla scelta tieni/cambia');
    assert.equal((await servizio.fantaPartita('u2', { id: m2.id })).timer.restano, 300000, 'anche per l\'altro, quando vede la sua scelta');
    orologio.ms += 100000;
    assert.equal((await servizio.fantaPartita('u1', { id: m2.id })).timer.restano, 200000);
    await rifiutata(servizio.fantaPartita('u1', { id: m2.id, azione: 'scadenza' }), /not over yet/);
    // scaduto: si tiene il fantateam e vale come Ready
    orologio.ms += 250000;
    const fine = await servizio.fantaPartita('u1', { id: m2.id, azione: 'scadenza' });
    assert.deepEqual(fine.scelti, team1, 'si tiene quello di prima');
    assert.equal(db.leggi(`partite/${m2.id}/pronti/p1`), true);
    // l'altro chiede un pool nuovo: il tempo che passa non riparte
    const nuova = await servizio.fantaPartita('u2', { id: m2.id, azione: 'nuova' });
    assert.equal(nuova.fase, 'costruzione');
    assert.equal(nuova.timer.restano, 0, 'il timer è quello iniziato alla scelta: a zero, il fantateam si completa a caso');
});

test('timer: se le scelte fatte non lasciano crediti per i posti che mancano, si tolgono le ultime e si riassegnano a caso', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Timer';
    const orologio = { ms: 1_700_000_000_000 };
    const casa = await creaCasa(dati, orologio);
    await apriStagione(casa);
    const a = await casa.servizio.fantaPartita('u1', { id: idPartita });
    // 12 + 12 + 8 + 8 = 40 > 36 non ci sta; 12 + 12 + 8 = 32 lascia 4 crediti per 3 posti: i più economici costano almeno 1 l'uno, ma qui ne servono di più
    const alti = a.voci.filter(v => v.fascia === 0).concat(a.voci.filter(v => v.fascia === 1));
    const impossibili = alti.slice(0, 4).map(v => v.id);      // le due più care e due da 8: sopra i crediti
    orologio.ms += 400000;
    const fine = await casa.servizio.fantaPartita('u1', { id: idPartita, azione: 'scadenza', scelti: impossibili });
    assert.equal(fine.valida, true);
    assert.equal(fine.scelti.length, 6);
    assert.deepEqual(fine.scelti.slice(0, 3), impossibili.slice(0, 3), 'finché ci stanno, le prime scelte si tengono');
    assert.equal(fine.scelti.includes(impossibili[3]), false, 'l\'ultima, che sfondava i crediti, è stata tolta');
});

test('amichevole successiva: si tiene il fantateam, si annulla il Ready e si può chiederne uno nuovo', async () => {
    const casa = await creaCasa();
    const { servizio, db } = casa;
    const sfida = await servizio.sfidaAmichevole('u1', { a: 'Lu', tipo: 'formato', categoria: 'Fanta Gen 9', bestOf: 1 });
    const { partita } = await servizio.rispondiAmichevole('u2', { id: sfida.id, risposta: 'accetta' });
    const v1 = await servizio.fantaPartita('u1', { id: partita });
    const v2 = await servizio.fantaPartita('u2', { id: partita });
    await servizio.fantaPartita('u1', { id: partita, azione: 'conferma', scelti: squadraEconomica(v1) });
    await servizio.fantaPartita('u2', { id: partita, azione: 'conferma', scelti: squadraEconomica(v2) });
    await giocaFinoInFondo(servizio, db, partita);

    const sfida2 = await servizio.sfidaAmichevole('u1', { a: 'Lu', tipo: 'formato', categoria: 'Fanta Gen 9', bestOf: 1 });
    const { partita: p2 } = await servizio.rispondiAmichevole('u2', { id: sfida2.id, risposta: 'accetta' });
    const scelta = await servizio.fantaPartita('u1', { id: p2 });
    assert.equal(scelta.fase, 'scelta');
    await servizio.fantaPartita('u1', { id: p2, azione: 'tieni' });
    assert.equal(db.leggi(`partite/${p2}/pronti/p1`), true);
    // annulla il Ready
    await servizio.pronto('u1', { id: p2, pronto: false });
    assert.equal(db.leggi(`partite/${p2}/pronti/p1`), false, 'il Ready si annulla');
    const dopo = await servizio.fantaPartita('u1', { id: p2 });
    assert.equal(dopo.fase, 'scelta');
    const nuova = await servizio.fantaPartita('u1', { id: p2, azione: 'nuova' });
    assert.equal(nuova.fase, 'costruzione');
});

test('timer: chi annulla il Ready riprende da dove si era fermato (l\'attesa dell\'avversario non lo fa scadere), con almeno 15 secondi', async () => {
    const dati = mondo();
    dati.seasons.s1.showdowns.sd1.info.categoria = 'Fanta Timer';
    const orologio = { ms: 1_700_000_000_000 };
    const casa = await creaCasa(dati, orologio);
    const { servizio } = casa;
    await apriStagione(casa);
    const v1 = await servizio.fantaPartita('u1', { id: idPartita });
    orologio.ms += 60000;                                     // 1 minuto per scegliere
    await servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(v1) });
    orologio.ms += 20 * 60000;                                // 20 minuti ad aspettare l'altro
    await servizio.pronto('u1', { id: idPartita, pronto: false });
    const dopo = await servizio.fantaPartita('u1', { id: idPartita });
    assert.equal(dopo.timer.restano, 240000, 'restano i 4 minuti di quando ha detto Ready');
    // se aveva detto Ready con meno di 15 secondi, ne ha comunque 15
    orologio.ms += 280000;
    await servizio.fantaPartita('u1', { id: idPartita, azione: 'conferma', scelti: squadraEconomica(v1) });
    orologio.ms += 600000;
    await servizio.pronto('u1', { id: idPartita, pronto: false });
    assert.equal((await servizio.fantaPartita('u1', { id: idPartita })).timer.restano, 15000, 'minimo 15 secondi');
});

test('amichevole in corso: una delle due persone la chiude e per tutte e due è finita; non si chiude quella degli altri né una non accettata', async () => {
    const casa = await creaCasa();
    const { servizio, db } = casa;
    const sfida = await servizio.sfidaAmichevole('u1', { a: 'Lu', tipo: 'formato', categoria: 'Fanta Gen 9', bestOf: 1 });
    await rifiutata(servizio.rispondiAmichevole('u1', { id: sfida.id, risposta: 'chiudi' }), /in progress can be closed/);
    const { partita } = await servizio.rispondiAmichevole('u2', { id: sfida.id, risposta: 'accetta' });
    await rifiutata(servizio.rispondiAmichevole('u3', { id: sfida.id, risposta: 'chiudi' }), /not yours/);
    await servizio.fantaPartita('u1', { id: partita });
    await servizio.rispondiAmichevole('u2', { id: sfida.id, risposta: 'chiudi' });      // la chiude chi ha accettato
    assert.equal(db.leggi(`sfide/amichevoli/${sfida.id}/stato`), 'annullata');
    assert.equal(db.leggi(`partite/${partita}/stato`), 'conclusa');
    assert.equal(db.leggi(`partite/${partita}/annullata`), true);
    assert.equal(db.leggi(`partiteServer/${partita}`), null);
    await rifiutata(servizio.rispondiAmichevole('u1', { id: sfida.id, risposta: 'chiudi' }), /in progress can be closed/, 'due volte no');
    await rifiutata(servizio.fantaPartita('u1', { id: partita }), /già iniziato/);
});
