'use strict';
// Il pool di un formato (docs/formato-pool.js): quali Pokémon ci si possono giocare.
// È la lista che vede il giocatore nel Team Builder di box.html e quella da cui pesca la CPU:
//   - tier massima, singolo/doppio, generazione ("within" / "up_to");
//   - restrizioni biologiche (leggendari, iniziale, ...) e "stesso ... in tutto il team";
//   - box.html non ne tiene più una copia propria.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../docs/formato-pool.js');

const DOCS = path.join(__dirname, '..', 'docs');
const leggi = p => JSON.parse(fs.readFileSync(path.join(DOCS, p), 'utf8'));
const g9 = leggi('pkm-gens/gen9.json');
const natdex = leggi('pkm-gens/natdex-tiers.json');
const base = P.minuscole(leggi('pkm-gens/pokedex_base.json'));

const reg = (extra = {}) => ({ genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', strutturaSito: 'custom', ...extra });
const permessi = { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'allowed' } } };
const pool = (regolamento, opz) => P.calcolaPool(regolamento, { gens: { 9: g9 }, natdex, pokedexBase: base }, opz);
const ids = r => new Set(r.pokemon.map(p => p.id));

test('la tier massima esclude chi sta sopra: OU non ha gli Ubers, STANDARD sì (ma non gli AG)', () => {
    const ou = ids(pool(reg({ baseTier: 'OU', restrizioni: permessi })));
    assert.ok(ou.has('garchomp'));
    assert.ok(ou.has('pichu'), 'le tier più basse restano ammesse');
    for (const id of ou) {
        const t = String(g9[id].single_tier).toUpperCase();
        assert.ok(!['UBER', 'UBERS', 'AG', 'ILLEGAL', 'PAST'].includes(t), `${id} è ${t}`);
    }
    const standard = ids(pool(reg({ baseTier: 'STANDARD', restrizioni: permessi })));
    assert.ok(standard.size > ou.size);
    for (const id of standard) assert.notEqual(String(g9[id].single_tier).toUpperCase(), 'AG', id);
});

test('Little Cup: solo i Pokémon LC', () => {
    const lc = ids(pool(reg({ baseTier: 'LC' })));
    assert.ok(lc.has('pichu'));
    assert.ok(!lc.has('pikachu'));
});

test('Anything Goose: nessun limite di tier, qualunque tier sia scritta nel formato (ci sono anche gli AG)', () => {
    for (const baseTier of ['OU', 'UU', 'LC', 'STANDARD']) {
        const goose = ids(pool(reg({ strutturaSito: 'anything_goes', baseTier })));
        assert.ok(goose.has('calyrex-shadow'), `${baseTier}: Calyrex-Shadow (AG)`);
        assert.ok(goose.has('garchomp') && goose.has('pichu'), `${baseTier}: anche le tier basse`);
        assert.ok(goose.size > ids(pool(reg({ baseTier: 'STANDARD', restrizioni: permessi }))).size, `${baseTier}: più del pool STANDARD`);
    }
    // lo stesso regolamento, ma custom, la tier la limita ancora
    assert.ok(!ids(pool(reg({ baseTier: 'OU', restrizioni: permessi }))).has('calyrex-shadow'));
    // le restrizioni del formato valgono sempre (qui un solo Pokémon vietato per iniziale)
    const soloP = ids(pool(reg({ strutturaSito: 'anything_goes', baseTier: 'OU', restrizioni: { pokemon: { name_starts: { mode: 'VALUE', operator: 'STARTS_WITH', value: 'p' } } } })));
    assert.ok(soloP.has('palkia') && !soloP.has('calyrex-shadow'));
});

test('singolo e doppio guardano la tier giusta', () => {
    const singolo = ids(pool(reg({ baseTier: 'UU', restrizioni: permessi })));
    const doppio = ids(pool(reg({ baseTier: 'UU', battleStyle: 'doubles', restrizioni: permessi })));
    assert.notDeepEqual([...singolo].sort(), [...doppio].sort());
});

test('"Only Legendary" tiene solo i leggendari; l\'iniziale fissa tiene solo quelle iniziali', () => {
    const leg = pool(reg({ baseTier: 'STANDARD', restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Only Legendary' } } } }));
    assert.ok(leg.pokemon.length > 20);
    for (const p of leg.pokemon) assert.equal((base[p.id] || base[p.radice]).is_legendary, true, p.id);

    const p = pool(reg({ baseTier: 'OU', restrizioni: { pokemon: { ...permessi.pokemon, name_starts: { mode: 'VALUE', operator: 'STARTS_WITH', value: 'p' } } } }));
    assert.ok(p.pokemon.length > 10);
    for (const x of p.pokemon) assert.ok(x.name.toLowerCase().startsWith('p'), x.name);
});

test('l\'iniziale del giocatore (PLAYER_INITIAL) arriva da fuori; senza, nessun Pokémon', () => {
    const r = reg({ baseTier: 'OU', restrizioni: { pokemon: { ...permessi.pokemon, name_starts: { mode: 'PLAYER_INITIAL' } } } });
    const conM = pool(r, { inizialeNome: 'Marco' });
    assert.ok(conM.pokemon.length > 10);
    for (const x of conM.pokemon) assert.ok(x.name.toLowerCase().startsWith('m'), x.name);
    assert.equal(pool(r).pokemon.length, 0);
});

test('"fino alla generazione" (up_to) unisce le generazioni e usa il natdex per chi è uscito dal gioco', () => {
    const gens = {};
    for (let i = 1; i <= 4; i++) gens[i] = leggi(`pkm-gens/gen${i}.json`);
    const r = P.calcolaPool({ genRuleType: 'up_to', genRuleValue: '4', baseTier: 'OU', battleStyle: 'singles', strutturaSito: 'custom', restrizioni: permessi }, { gens, natdex, pokedexBase: base });
    const nomi = ids(r);
    assert.ok(nomi.has('gliscor'), 'OU in quarta generazione');
    assert.ok(!nomi.has('garchomp'), 'in quarta generazione era Uber: la tier si legge alla generazione del formato');
    assert.ok(!nomi.has('greninja'), 'è della sesta generazione');
    assert.deepEqual(P.fileNecessari({ genRuleType: 'up_to', genRuleValue: '4' }).gens, [1, 2, 3, 4]);
    assert.deepEqual(P.fileNecessari({ genRuleType: 'within', genRuleValue: '9' }).gens, [9]);
});

test('SAME_ACROSS_TEAM: non filtra il pool, ma si può scegliere un valore e restringerlo', () => {
    const r = reg({ baseTier: 'OU', restrizioni: { pokemon: { ...permessi.pokemon, type: { mode: 'SAME_ACROSS_TEAM', operator: 'equals' } } } });
    assert.deepEqual(P.chiaviSameAcross(r), ['type']);
    const senza = P.senzaSameAcross(r);
    assert.deepEqual(P.chiaviSameAcross(senza), []);
    assert.ok(r.restrizioni.pokemon.type, 'il regolamento originale non si tocca');

    const tutti = pool(senza);
    const valori = P.valoriPossibili(base, tutti.pokemon, 'type');
    assert.ok(valori.fire > 10 && valori.water > 10);
    const fuoco = tutti.pokemon.filter(p => P.corrispondeAllaScelta(base, p, 'type', 'fire'));
    assert.equal(fuoco.length, valori.fire);
    assert.ok(fuoco.every(p => base[p.id].type.includes('fire')));
});

test('caricaPool scarica solo i file che servono e non riscarica quelli già in mano', async () => {
    const richiesti = [];
    const carica = async percorso => { richiesti.push(percorso); return leggi(percorso); };
    const r = reg({ baseTier: 'OU', restrizioni: permessi });
    const a = await P.caricaPool(r, carica);
    assert.deepEqual(richiesti.sort(), ['pkm-gens/gen9.json', 'pkm-gens/pokedex_base.json']);

    richiesti.length = 0;
    const b = await P.caricaPool(r, carica, { pokedexBase: base, cache: { 'pkm-gens/gen9.json': g9 } });
    assert.deepEqual(richiesti, []);
    assert.deepEqual(a, b);
    assert.deepEqual(ids(a), ids(pool(r)));
});

test('box.html usa il modulo condiviso e non ha più una copia della logica del pool', () => {
    const html = fs.readFileSync(path.join(DOCS, 'box.html'), 'utf8');
    assert.match(html, /<script src="formato-pool\.js"><\/script>/);
    assert.match(html, /FormatoPool\.caricaPool\(/);
    assert.ok(!html.includes('function controllaRestrizioniBiologiche'), 'la copia vecchia è ancora in box.html');
    assert.ok(!html.includes('function controllaTierAmmessa'), 'la copia vecchia è ancora in box.html');
});

test('più righe "tipo" sullo stesso formato sono alternative: solo Spettro e Buio (oppure) = chi ha uno dei due tipi; una riga sola resta com\'era', () => {
    const tipi = new Map(Object.entries(base).map(([k, v]) => [k, [].concat(v.type || v.types || []).map(t => String(t).toLowerCase())]));
    const solo = valori => {
        const r = valori.length > 1
            ? { mode: 'SPECIFIC', operator: 'equals', value: valori[0], oppure: valori }
            : { mode: 'SPECIFIC', operator: 'equals', value: valori[0] };
        return pool(reg({ baseTier: 'OU', restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'allowed' }, type: r } } })).pokemon;
    };
    const spettro = solo(['Ghost']), buio = solo(['Dark']), entrambi = solo(['Ghost', 'Dark']);
    assert.ok(spettro.length > 5 && buio.length > 5, 'ci sono Pokémon di tutti e due i tipi');
    const idsE = new Set(entrambi.map(p => p.id));
    assert.ok(spettro.every(p => idsE.has(p.id)) && buio.every(p => idsE.has(p.id)), 'Spettro oppure Buio contiene entrambi gli insiemi');
    assert.ok(idsE.size > Math.max(spettro.length, buio.length), 'e ha più Pokémon di ciascuno');
    assert.ok(idsE.has('gengar') && idsE.has('tyranitar'), 'Gengar (Spettro) e Tyranitar (Buio)');
    assert.ok(!idsE.has('garchomp'), 'non Garchomp');
    // nessun Pokémon fuori dai due tipi
    for (const p of entrambi) {
        const t = tipi.get(p.id.toLowerCase());
        if (t && t.length) assert.ok(t.includes('ghost') || t.includes('dark'), p.id);
    }
});

test('le alternative delle regole: stesso risultato nel confronto di team-cpu e nel tooltip del formato; la pagina dei formati le salva e le ricarica', () => {
    const C = require('../docs/team-cpu.js');
    if (C.confrontaOperatore) {
        const r = { operator: 'equals', value: 'ghost', oppure: ['ghost', 'dark'] };
        assert.equal(C.confrontaOperatore('dark', r), true);
        assert.equal(C.confrontaOperatore(['dark', 'flying'], r), true);
        assert.equal(C.confrontaOperatore('fire', r), false);
    }
    const html = fs.readFileSync(path.join(DOCS, 'formats.html'), 'utf8');
    assert.match(html, /CAMPI_CON_ALTERNATIVE = new Set\(\['type', 'color', 'egg_group'/);
    assert.match(html, /oppure: uniche/, 'salva le alternative');
    assert.match(html, /regola\.oppure\.forEach\(v => aggiungiRigaRegola/, 'le ricarica una riga ciascuna');
    assert.match(html, /CAMPI_CON_ALTERNATIVE\.has\(rA\.field\) && rA\.category === "pokemon"\) continue/, 'due tipi diversi non sono un conflitto');
    const tip = fs.readFileSync(path.join(DOCS, 'formato-tooltip.js'), 'utf8');
    assert.match(tip, /join\(' or '\)/);
    const box = fs.readFileSync(path.join(DOCS, 'box.html'), 'utf8');
    assert.match(box, /regola\.oppure\.some\(v => validaSingoloOperatore/);
});

test('formati "fino alla Gen 9": la tier della National Dex ha la precedenza su quella della generazione (Basculegion maschio è RU, non Doubles Uber)', () => {
    const base9 = { genRuleType: 'up_to', genRuleValue: '9', baseTier: 'OU', battleStyle: 'doubles', strutturaSito: 'custom', restrizioni: permessi };
    const poolDi = r => ids(P.calcolaPool(r, { gens: { 9: g9 }, natdex, pokedexBase: base }));
    const nat = poolDi(base9);
    assert.ok(nat.has('basculegion') && nat.has('basculegion-f'), 'nella National Dex entrambi sono legali');
    assert.ok(nat.has('archaludon'));
    assert.ok(!nat.has('fluttermane') && !nat.has('darkrai'), 'chi è Uber anche nella National Dex resta fuori');
    // "entro la generazione" (within) non usa la National Dex: restano le tier di Gen 9 (Doubles Uber)
    assert.ok(!poolDi({ ...base9, genRuleType: 'within' }).has('basculegion'));
});

test('Box: nei formati up_to la National Dex (della Gen 9) ha la precedenza; per le generazioni più vecchie restano le tier di allora', () => {
    const box = fs.readFileSync(path.join(DOCS, 'box.html'), 'utf8');
    assert.match(box, /const GEN_NATDEX = 9;/);
    assert.match(box, /const preferisciNatDex = genLimite === GEN_NATDEX;/);
    assert.match(box, /\[valNat, valGen\] : \[valGen, valNat\]/);
    assert.equal(natdex.basculegion.doubles_tier, 'RU');
    // le generazioni più vecchie non cambiano: in Gen 4 Garchomp resta Uber (test "fino alla generazione" sopra)
    const pool = fs.readFileSync(path.join(DOCS, 'formato-pool.js'), 'utf8');
    assert.match(pool, /parseInt\(regolamento\.genRuleValue\) === GEN_NATDEX/);
});
