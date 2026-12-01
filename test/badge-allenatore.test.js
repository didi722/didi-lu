'use strict';
// I badge degli allenatori (docs/badge-allenatore.js): dodici badge a quattro livelli (bronzo, argento, oro, platino), difficili, sui numeri reali di Statistiche.calcola.
//   - soglie crescenti e pensate per le stagioni ufficiali (una League media ha ~29 showdown, ~87 match, ~260 set a testa): il bronzo richiede una stagione e mezza
//     giocata molto bene, il platino anni (la simulazione è in tools/simula-soglie.cjs);
//   - le percentuali contano solo dopo abbastanza match;
//   - le immagini: il campione usa quelle che il sito ha già, le altre sono da caricare e il catalogo le elenca;
//   - stessi meccanismi e stessi stili dei badge dei team.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BA = require('../docs/badge-allenatore.js');
const BT = require('../docs/badge-team.js');
const { calcola: statistiche } = require('../docs/statistiche.js');

const DOCS = path.join(__dirname, '..', 'docs');

// un allenatore con i numeri che interessano ai badge
function giocatore(extra = {}) {
    return {
        id: 'didi', stagioniGiocate: 0, stagioniVinte: 0, eloPicco: null,
        match: { giocati: 0, vinti: 0, persi: 0 }, set: { giocati: 0, vinti: 0, persi: 0 }, showdown: { giocati: 0, vinti: 0, persi: 0 },
        percMatch: null, ko: { fatti: 0, setPerfetti: 0, setAlLimite: 0 }, formati: {}, ...extra
    };
}
const risultato = (g, pokemon = []) => ({ players: [g], teams: [], pokemon });
const per = (lista, id) => lista.find(b => b.id === id);

test('catalogo: dodici badge, soglie crescenti, quattro livelli, ognuno con la sua spiegazione', () => {
    assert.equal(BA.CATALOGO.length, 12);
    assert.equal(new Set(BA.CATALOGO.map(b => b.id)).size, 12);
    for (const b of BA.CATALOGO) {
        assert.equal(b.soglie.length, 4, b.id);
        assert.ok(b.soglie.every((v, i) => i === 0 || v > b.soglie[i - 1]), `${b.id}: soglie crescenti`);
        assert.ok(b.descrizione.length > 10 && b.unita && b.icona, b.id);
        assert.ok(b.immagini.length === 4, `${b.id}: un file per livello`);
    }
    // sono più di quelli che c'erano (tre serie e il fondatore)
    assert.ok(BA.CATALOGO.length > 4);
});

test('senza dati: tutti a zero, bloccati, senza errori (anche con un allenatore che non esiste)', () => {
    for (const lista of [BA.calcola(risultato(giocatore()), 'didi'), BA.calcola(risultato(giocatore()), 'nessuno'), BA.calcola(null, 'x'), BA.calcola({}, 'x')]) {
        assert.equal(lista.length, 12);
        for (const b of lista) { assert.equal(b.livello, 0, b.id); assert.equal(b.classeLivello, 'locked'); assert.equal(b.valore, 0); }
    }
    assert.deepEqual(BA.guadagnati(BA.calcola(null, 'x')), []);
});

test('difficili: una stagione giocata molto bene non dà ancora niente (o quasi), e dopo otto stagioni nessun platino', () => {
    // una League media giocata molto bene: 87 match (61 vinti, 70%), 261 set (162 vinti), 29 showdown (21 vinti), 840 KO, 1150 di picco
    const stagione = giocatore({
        stagioniGiocate: 1, match: { giocati: 87, vinti: 61, persi: 26 }, set: { giocati: 261, vinti: 162, persi: 99 }, showdown: { giocati: 29, vinti: 21, persi: 8 },
        percMatch: 70.1, ko: { fatti: 840, setPerfetti: 16, setAlLimite: 39 }, eloPicco: 1150
    });
    const l = BA.calcola(risultato(stagione), 'didi');
    for (const b of l) assert.ok(b.livello <= 1, `${b.id}: dopo una stagione al massimo il bronzo (livello ${b.livello})`);
    assert.equal(per(l, 'elopeak').livello, 1, '1150 supera 1140');
    assert.equal(per(l, 'matchwinner').livello, 0, '61 match vinti: ancora sotto i 70');
    assert.equal(per(l, 'showdown').livello, 0, '21 showdown vinti: sotto i 25');
    assert.equal(per(l, 'setcrusher').livello, 0, '162 set vinti: sotto i 200');
    assert.equal(per(l, 'knockout').livello, 0, '840 KO: sotto i 1000');
    assert.equal(per(l, 'untouchable').livello, 0, '16 set senza perdere un Pokémon: sotto i 20');
    assert.equal(per(l, 'closecall').livello, 0, '39 set vinti con l\'ultimo Pokémon: sotto i 50');
    assert.equal(per(l, 'dominant').livello, 0, 'la percentuale conta dopo 120 match, anche al 70%');
    // una stagione e mezza: il bronzo di quasi tutti i badge a volume
    const mezza = giocatore({
        stagioniGiocate: 2, match: { giocati: 130, vinti: 92, persi: 38 }, set: { giocati: 390, vinti: 240, persi: 150 }, showdown: { giocati: 44, vinti: 31, persi: 13 },
        percMatch: 70.8, ko: { fatti: 1260, setPerfetti: 24, setAlLimite: 58 }, eloPicco: 1150
    });
    const m = BA.calcola(risultato(mezza), 'didi');
    for (const id of ['matchwinner', 'showdown', 'setcrusher', 'knockout', 'untouchable', 'closecall']) assert.equal(per(m, id).livello, 1, `${id}: bronzo`);
    assert.equal(per(m, 'dominant').livello, 2, 'il 70,8% con 130 match giocati è l\'argento (70%)');
    // con otto stagioni di buoni risultati il quadro cambia, ma resta lontano dal platino
    const otto = giocatore({
        stagioniGiocate: 8, match: { giocati: 456, vinti: 276, persi: 180 }, set: { giocati: 1368, vinti: 780, persi: 588 }, showdown: { giocati: 150, vinti: 90, persi: 60 },
        percMatch: 60.5, ko: { fatti: 4160, setPerfetti: 78, setAlLimite: 185 }, eloPicco: 1175
    });
    const q = BA.calcola(risultato(otto), 'didi');
    assert.equal(per(q, 'dominant').livello, 0, 'il 60,5% non basta più per il bronzo (65%)');
    assert.equal(per(q, 'matchwinner').livello, 2);
    assert.ok(q.every(b => b.livello <= 2), 'nessun oro e nessun platino dopo otto stagioni di un giocatore forte');
    // a un soffio dal primo livello non basta: il 64,9% non è il 65%
    assert.equal(per(BA.calcola(risultato(giocatore({ ...otto, percMatch: 64.9 })), 'didi'), 'dominant').livello, 0);
    assert.equal(per(BA.calcola(risultato(giocatore({ ...otto, percMatch: 65 })), 'didi'), 'dominant').livello, 1);
});

test('livelli: bronzo, argento, oro e platino alle soglie, con il traguardo successivo e la barra del progresso', () => {
    const l = BA.calcola(risultato(giocatore({ match: { giocati: 300, vinti: 230, persi: 70 }, showdown: { vinti: 320 } })), 'didi');
    const m = per(l, 'matchwinner');
    assert.equal(m.livello, 2, '230 match vinti: argento (210), non ancora oro (450)');
    assert.equal(m.prossima, 450);
    assert.equal(m.progresso, 230 / 450, 'la barra è quella dei numeri: 230 su 450');
    assert.equal(m.livelloNome, 'Silver');
    assert.equal(per(l, 'showdown').livello, 4, '320 showdown vinti: platino');
    assert.equal(per(l, 'showdown').livelloNome, 'Platinum');
    assert.equal(per(l, 'showdown').prossima, null);
    assert.equal(per(l, 'showdown').progresso, 1);
    // dal più alto al più basso
    assert.deepEqual(BA.guadagnati(l).map(b => b.id), ['showdown', 'matchwinner']);
});

test('percentuale di vittorie: conta solo dopo 120 match', () => {
    const pochi = per(BA.calcola(risultato(giocatore({ percMatch: 90, match: { giocati: 12, vinti: 11, persi: 1 } })), 'didi'), 'dominant');
    assert.equal(pochi.livello, 0);
    assert.match(pochi.nota, /needs 120 matches played \(now 12\)/);
    assert.deepEqual(pochi.sblocco, { valore: 12, serve: 120, etichetta: 'matches played' });
    const tanti = per(BA.calcola(risultato(giocatore({ percMatch: 66.5, match: { giocati: 130, vinti: 86, persi: 44 } })), 'didi'), 'dominant');
    assert.equal(tanti.livello, 1, 'il 66,5% è il bronzo (65%), non ancora l\'argento (70%)');
});

test('format master: formati con almeno 12 match (una stagione) e almeno il 65% di vittorie; il bronzo ne chiede più di quanti ne gira una stagione', () => {
    const formati = { VGC: { n: 14, vinti: 10 }, OU: { n: 12, vinti: 8 }, Monotype: { n: 11, vinti: 11 }, Uber: { n: 20, vinti: 8 }, LC: { n: 12, vinti: 7 } };
    assert.equal(BA.formatiForti(giocatore({ formati })), 2, 'VGC e OU; Monotype ha troppi pochi match, LC il 58%, Uber troppe sconfitte');
    const livello = formatiForti => per(BA.calcola(risultato(giocatore({ formati: Object.fromEntries(Array.from({ length: formatiForti }, (_, i) => [`F${i}`, { n: 12, vinti: 9 }])) })), 'didi'), 'formatmaster').livello;
    assert.deepEqual(BA.CATALOGO.find(b => b.id === 'formatmaster').soglie, [5, 8, 12, 16]);
    assert.equal(per(BA.calcola(risultato(giocatore({ formati })), 'didi'), 'formatmaster').livello, 0, 'due formati: ancora sotto il bronzo');
    // una League ha da 2 a 4 formati: dominarli tutti in una stagione sola (3 o 4) non dà più il bronzo
    assert.deepEqual([0, 3, 4].map(livello), [0, 0, 0]);
    assert.deepEqual([5, 7, 8, 11, 12, 15, 16].map(livello), [1, 1, 2, 2, 3, 3, 4]);
});

test('collezionista: le specie diverse portate in campo (non i team, non le comparse in panchina)', () => {
    const mostro = (specieId, portato, player = 'didi') => ({ player, specieId, portato });
    const pokemon = [mostro('garchomp', 5), mostro('garchomp', 3), mostro('gengar', 1), mostro('kyurem', 0), mostro('zapdos', 4, 'lu')];
    const lista = BA.calcola(risultato(giocatore(), pokemon), 'didi');
    assert.equal(per(lista, 'collector').valore, 2, 'garchomp (due volte) e gengar; kyurem non è mai sceso; zapdos è di Lu');
    assert.equal(per(lista, 'collector').livello, 0);
    // i livelli alle soglie del catalogo (80 / 160 / 280 / 450 specie): un attimo prima non basta, alla soglia sì
    const soglie = BA.CATALOGO.find(b => b.id === 'collector').soglie;
    const livelloCon = n => per(BA.calcola(risultato(giocatore(), Array.from({ length: n }, (_, i) => mostro('specie' + i, 1))), 'didi'), 'collector').livello;
    assert.deepEqual([soglie[0] - 1, soglie[0], soglie[1] - 1, soglie[1], soglie[2]].map(livelloCon), [0, 1, 1, 2, 3]);
});

test('immagini: dodici badge × quattro livelli, tutti badge-allenatore-<id>-<livello>.png (anche il campione)', () => {
    assert.equal(BA.IMMAGINI.length, 48);
    assert.ok(BA.IMMAGINI.every(n => /^badge-allenatore-[a-z]+-(bronze|silver|gold|platinum)\.png$/.test(n)));
    assert.ok(BA.IMMAGINI.includes('badge-allenatore-champion-gold.png'));
    assert.ok(!BA.IMMAGINI.some(n => n.startsWith('champion-')), 'niente più champion-*.png');
    for (const f of ['bronze', 'silver', 'gold', 'platinum']) assert.ok(fs.existsSync(path.join(DOCS, 'immagini', `badge-allenatore-champion-${f}.png`)), f);
});

test('HTML: scaffale con tutti i badge, medagliette dei più alti, testi sicuri', () => {
    const l = BA.calcola(risultato(giocatore({ match: { giocati: 300, vinti: 230, persi: 70 }, stagioniVinte: 3 })), 'didi');
    const scaffale = BA.htmlScaffale(l);
    assert.match(scaffale, /TRAINER BADGES <small class="bt-conto">2\/12<\/small>/);
    assert.equal((scaffale.match(/class="bt bt-/g) || []).length, 12);
    assert.match(scaffale, /bt-silver/);
    assert.match(scaffale, /bt-bloccato/);
    assert.match(BA.htmlMini(l, 1), /bt-mini bt-silver.*\+1/s);
    // le immagini mancanti si sostituiscono con la medaglia disegnata (stessa funzione dei team)
    assert.match(scaffale, /onerror="BadgeTeam\.immagineMancante\(this,'/);
    assert.equal(BA.htmlScaffale(l, { titolo: '' }).includes('bt-titolo'), false);
});

test('dati veri di Statistiche.calcola: un allenatore con match e set ha badge coerenti con i suoi numeri', () => {
    const lato = (nome, svenuti, specie) => ({ nome, portati: 4, svenuti, pokemon: specie.map(s => ({ specie: s, nome: '', portato: true, titolare: false, koFatti: 0, koDiretti: 0, svenuto: false, turnoKo: 0, ultimo: false })) });
    const set = { v: 3, turni: 6, vincitore: 'p1', p1: lato('Didi', 0, ['Garchomp', 'Gengar']), p2: lato('Lu', 4, ['Kyurem']) };
    const m = (n, setStats) => ({ player1: 'didi', player1Id: 'didi', player2: 'lu', player2Id: 'lu', winnerId: 'didi', team1: 'A', team2: 'B', score: '2-0', p1score: 2, p2score: 0, p1points: 2, p2points: 0, data: `2026-05-0${n}`, categoria: 'VGC', p1EloAtMatch: 1000, p2EloAtMatch: 1000, p1DeltaElo: 16, p2DeltaElo: -16, setStats });
    const dati = { players: { didi: { info: { name: 'Didi' }, teams: { a: { nome: 'A', categoria: 'VGC', pokemon: [{ nome: 'Garchomp' }, { nome: 'Gengar' }] } } }, lu: { info: { name: 'Lu' }, teams: { b: { nome: 'B', categoria: 'VGC', pokemon: [{ nome: 'Kyurem' }] } } } },
        seasons: { s1: { info: { name: 'S1', status: 'playing' }, showdowns: { x: { info: { categoria: 'VGC', data: '2026-05-01' }, matches: { match1: m(1, { set1: set, set2: set }), match2: m(2, { set1: set }) } } } } } };
    const r = statistiche(dati, { stagione: 'all' });
    const l = BA.calcola(r, 'didi');
    assert.equal(per(l, 'matchwinner').valore, 2);
    assert.equal(per(l, 'setcrusher').valore, 4);
    assert.equal(per(l, 'untouchable').valore, 3, 'tre set vinti senza perdere nessuno');
    assert.equal(per(l, 'collector').valore, 2);
    assert.equal(per(l, 'knockout').valore, 12, 'tre set con 4 avversari KO');
    assert.equal(per(l, 'veteran').valore, 1);
});

test('i badge dei team non cambiano: stesso catalogo, stesse soglie, stessi file da caricare', () => {
    assert.equal(BT.CATALOGO.length, 10);
    assert.equal(BT.IMMAGINI.length, 40);
    assert.equal(typeof BT.costruisci, 'function');
});

test('scheda per il profilo: livelli, numeri, barra e cosa manca, come nelle schede dei badge delle serie', () => {
    const l = BA.calcola(risultato(giocatore({
        stagioniVinte: 3, stagioniGiocate: 0, eloPicco: 1240, percMatch: 91, match: { giocati: 12, vinti: 11, persi: 1 }, showdown: { vinti: 320 }
    })), 'didi');
    const s = id => BA.scheda(per(l, id));

    // un badge a metà strada: bronzo preso, argento in vista
    const c = s('champion');
    assert.deepEqual(c.livelli.map(x => [x.nome, x.soglia, x.stato]), [['Bronze', '3', 'done'], ['Silver', '5', 'next'], ['Gold', '8', ''], ['Platinum', '14', '']]);
    assert.deepEqual(c.numeri, [['Level', 'Bronze'], ['Now', '3']]);
    assert.deepEqual(c.barra, { etichetta: 'Seasons won', valore: 3, obiettivo: 5, partenza: 0, suffisso: '' });
    assert.equal(c.frase, '2 more to unlock Silver.');
    assert.equal(c.classe, 'bronze');
    assert.equal(c.bloccato, false);
    assert.equal(c.immagine, 'immagini/badge-allenatore-champion-bronze.png');

    // bloccato: il livello è "None yet" e il traguardo è il bronzo
    const m = s('matchwinner');
    assert.equal(m.bloccato, true);
    assert.equal(m.classe, 'locked');
    assert.deepEqual(m.numeri, [['Level', 'None yet'], ['Now', '11']]);
    assert.equal(m.frase, '59 more to unlock Bronze.');
    assert.equal(m.livelli[0].stato, 'next');

    // al livello massimo: niente barra, "badge complete"
    const sd = s('showdown');
    assert.equal(sd.completo, true);
    assert.equal(sd.barra, null);
    assert.equal(sd.frase, 'Platinum reached: badge complete!');
    assert.ok(sd.livelli.every(x => x.stato === 'done'));

    // la percentuale conta solo dopo 120 match: la barra è quella dei match giocati, le soglie hanno il "%"
    const d = s('dominant');
    assert.deepEqual(d.livelli.map(x => x.soglia), ['65%', '70%', '75%', '80%']);
    assert.deepEqual(d.barra, { etichetta: 'Matches played', valore: 12, obiettivo: 120, partenza: 0, suffisso: '' });
    assert.equal(d.frase, 'Counts after 120 matches played (12 so far).');
    assert.deepEqual(d.numeri[1], ['Now', '91%']);
    // quando conta, la barra è la percentuale con il suo traguardo
    const tanti = BA.scheda(per(BA.calcola(risultato(giocatore({ percMatch: 66.5, match: { giocati: 130, vinti: 86, persi: 44 } })), 'didi'), 'dominant'));
    assert.deepEqual(tanti.barra, { etichetta: 'Win rate', valore: 66.5, obiettivo: 70, partenza: 0, suffisso: '%' });
    assert.equal(tanti.frase, 'Reach 70% to unlock Silver.');

    // l'Elo parte da 1000, non da zero: la barra lo sa
    const e = s('elopeak');
    assert.deepEqual(e.barra, { etichetta: 'Peak Elo', valore: 1240, obiettivo: 1280, partenza: 1000, suffisso: '' });
    assert.equal(e.frase, 'Reach 1280 to unlock Platinum.');
});

test('scheda: per tutti e dodici i badge, con o senza dati, ha tutto quello che la pagina disegna', () => {
    for (const lista of [BA.calcola(null, 'x'), BA.calcola(risultato(giocatore({ stagioniGiocate: 9, stagioniVinte: 9, match: { giocati: 400, vinti: 300, persi: 100 }, percMatch: 75, eloPicco: 1500 })), 'didi')]) {
        for (const b of lista) {
            const s = BA.scheda(b);
            assert.equal(s.livelli.length, 4, b.id);
            assert.ok(s.nome && s.descrizione && s.immagine && s.icona && s.frase, b.id);
            assert.equal(s.numeri.length, 2, b.id);
            assert.equal(s.completo, s.barra === null, `${b.id}: la barra c'è finché il badge non è completo`);
            if (s.barra) assert.ok(s.barra.obiettivo > s.barra.partenza, `${b.id}: la barra ha un tratto da percorrere`);
            assert.ok(!/undefined|NaN|\[object/.test(JSON.stringify(s)), b.id);
        }
    }
});

test('perVicinanza: anche i badge dell\'allenatore, con l\'Elo che parte da 1000 e le percentuali che contano dopo 120 match', () => {
    const l = BA.calcola(risultato(giocatore({
        eloPicco: 1050, match: { giocati: 130, vinti: 100, persi: 30 }, percMatch: 77, stagioniVinte: 0, stagioniGiocate: 1
    })), 'didi');
    // Elo: 1050 con partenza 1000 e prossimo 1140 = 50 su 140 (non 1050/1140)
    assert.equal(per(l, 'elopeak').progresso, 50 / 140);
    const ordine = BA.perVicinanza(l);
    for (let i = 1; i < ordine.length; i++) {
        const [a, b] = [ordine[i - 1], ordine[i]];
        assert.ok((a.prossima == null) <= (b.prossima == null), 'chi ha il platino è in fondo');
        if (a.prossima != null && b.prossima != null) assert.ok(a.progresso >= b.progresso, `${a.id} prima di ${b.id}`);
    }
    // a zero: prima di chi ha già l'oro
    assert.equal(l.length, ordine.length);
});

test('scheda: il testo "cosa manca" e le etichette sono quelli di sempre (la scheda ora è generica, in badge-team.js)', () => {
    const l = BA.calcola(risultato(giocatore({ eloPicco: 1240, percMatch: 91, match: { giocati: 12, vinti: 11, persi: 1 } })), 'didi');
    const elo = BA.scheda(per(l, 'elopeak'));
    assert.equal(elo.frase, 'Reach 1280 to unlock Platinum.');
    assert.deepEqual(elo.barra, { etichetta: 'Peak Elo', valore: 1240, obiettivo: 1280, partenza: 1000, suffisso: '' });
    const dom = BA.scheda(per(l, 'dominant'));
    assert.equal(dom.barra.etichetta, 'Matches played');
    assert.match(dom.frase, /Counts after 120 matches played/);
});

test('Elo Peak: la barra mostra l\'Elo di adesso, il numero "Peak" è il picco; sotto una soglia già presa il badge resta e la meta è la successiva', () => {
    const r = BA.calcola(risultato(giocatore({ eloPicco: 1175, elo: 1102 })), 'didi');
    const b = r.find(x => x.id === 'elopeak');
    const d = BA.scheda(b);
    assert.equal(b.livello, 1, 'Bronzo preso col picco');
    assert.deepEqual(d.numeri, [['Level', 'Bronze'], ['Peak', '1175']]);
    assert.equal(d.barra.valore, 1102, 'la barra mostra l\'Elo di adesso');
    assert.equal(d.barra.etichetta, 'Elo');
    assert.equal(d.barra.obiettivo, 1190, 'la meta è la soglia dopo quelle prese');
    assert.match(d.frase, /Reach 1190/);
    assert.ok(Math.abs(b.progresso - (1102 - 1000) / (1190 - 1000)) < 1e-9, 'la barra segue l\'Elo attuale');
    // sotto la soglia del bronzo (1140) l'Elo attuale non toglie il badge
    const sotto = BA.calcola(risultato(giocatore({ eloPicco: 1175, elo: 1050 })), 'didi').find(x => x.id === 'elopeak');
    assert.equal(sotto.livello, 1);
    // senza un Elo attuale si ricade sul picco
    const senza = BA.scheda(BA.calcola(risultato(giocatore({ eloPicco: 1175, elo: null })), 'didi').find(x => x.id === 'elopeak'));
    assert.deepEqual(senza.numeri[1], ['Now', '1175']);
});
