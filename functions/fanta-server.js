'use strict';
// =====================================================
// FANTAPOKÉMON — la parte che gira sul server
//
// Costruisce il POOL di un allenatore: i Pokémon del Random Battle del formato (con il set che darebbe Showdown), divisi in fasce di
// prezzo in base alla forza (livello, tier, BST e statistiche vere), filtrati dalle regole del formato custom (restrizioni sui Pokémon, mosse e abilità bandite...).
// La logica "pura" (fasce, prezzi, scelte, crediti) è in fantapokemon.js; qui c'è quello che serve al simulatore.
//
// `PS` è il pacchetto pokemon-showdown (nei test, il simulatore del sito: stessa interfaccia).
//   creaFanta(PS, { pokedexBase })
//     .candidatiDi(formatoRandom)          i Pokémon di quel Random Battle: [{ id, nome, base, livello, ... }]
//     .creaPool({ reg, nome, seme })       il pool di un allenatore: { voci, soglie, tema }
//     .vista(voci)                         le voci come le vede l'allenatore (senza il set completo)
//     .impacchetta(voci, idScelti)         il team scelto, nel formato dei team di Showdown
//     .setAmmesso(set, restrizioni)        un set rispetta le restrizioni su mosse, abilità e strumenti?
// =====================================================
//
// Funziona sia nelle Cloud Functions (require) sia nel browser (self.FantaServer, dopo fantapokemon.js e formato-pool.js): lì `PS` è { Teams, Dex } del
// simulatore del sito (con pkmn-randoms.js caricato) e la scheda dei Pokémon (pkm-gens/pokedex_base.json) si passa già letta (`pokedexBase`).
// ATTENZIONE: questo file esiste in due copie identiche, functions/fanta-server.js (partite online) e docs/fanta-server.js (la prova contro la CPU).
// Modificane una e copiala sull'altra.
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica(require('./fantapokemon'), require('./formato-pool'), require('fs'), require('path'), __dirname);
    else radice.FantaServer = fabbrica(radice.FantaPokemon, radice.FormatoPool, null, null, '');
})(typeof self !== 'undefined' ? self : this, function (FantaPokemon, FormatoPool, fs, path, cartella) {

const id = t => String(t == null ? '' : t).toLowerCase().replace(/[^a-z0-9]+/g, '');

// ---------- restrizioni su mosse, abilità e strumenti ----------
// Le stesse del Team Builder (box.html) e della CPU (team-cpu.js): una lista di mosse o abilità vietate e i campi delle mosse e degli strumenti.
// Per i campi che il simulatore di Showdown non conosce uguali a PokéAPI (colpi multipli, effetti secondari...) vale ciò che sa dire il simulatore;
// quelli che non sa dire (mossa "artiglio", bersaglio, quante mosse impara) non si applicano, come fa la CPU (team-cpu.js).
function voceBannata(restrizioni, categoria, nome) {
    const lista = restrizioni && restrizioni[categoria] && restrizioni[categoria].banned_list;
    if (!lista || lista.mode !== 'BANLIST' || !lista.value || !nome) return false;
    const k = id(nome);
    const presente = x => Object.prototype.hasOwnProperty.call(lista.value, x);
    // "Hidden Power [Fire]" è bandita anche se in lista c'è solo "Hidden Power"
    return presente(k) || (k.startsWith('hiddenpower') && presente('hiddenpower'));
}

function confronta(valore, regola) {
    // più righe sullo stesso campo (tipo Spettro e tipo Buio): vale chi rispetta una qualunque
    if (regola.operator === 'equals' && Array.isArray(regola.oppure) && regola.oppure.length) {
        return regola.oppure.some(v => confronta(valore, { ...regola, value: v, oppure: null }));
    }
    let bersaglio = regola.value;
    if (bersaglio === 'true') bersaglio = true;
    if (bersaglio === 'false') bersaglio = false;
    if (valore === 'true') valore = true;
    if (valore === 'false') valore = false;
    if (typeof valore === 'string' && typeof bersaglio === 'string') { valore = valore.toLowerCase(); bersaglio = bersaglio.toLowerCase(); }
    switch (regola.operator) {
        case 'lt': return Number(valore) < Number(bersaglio);
        case 'gt': return Number(valore) > Number(bersaglio);
        case 'lte': return Number(valore) <= Number(bersaglio);
        case 'gte': return Number(valore) >= Number(bersaglio);
        case 'between': return Number(valore) >= Number(regola.min) && Number(valore) <= Number(regola.max);
        case 'neq': return valore !== bersaglio;
        default: return valore === bersaglio;
    }
}

function campiMossa(m) {
    const flag = m.flags || {};
    return {
        power: m.basePower, category: m.category, type: m.type, max_pp: Math.floor((m.pp || 0) * 8 / 5),
        accuracy: m.accuracy === true ? 100 : m.accuracy, priority: m.priority,
        is_protect: !!m.stallingMove, is_contact: !!flag.contact, sound_based: !!flag.sound, punch: !!flag.punch,
        multi_hit: !!m.multihit, healing: !!(m.heal || flag.heal), multi_turn: !!(flag.charge || flag.recharge || (m.self && m.self.volatileStatus === 'lockedmove')),
        has_secondary_effect: !!(m.secondary || (m.secondaries && m.secondaries.length)),
        has_flinch: !!(m.secondary && m.secondary.volatileStatus === 'flinch') || !!(m.secondaries || []).some(s => s && s.volatileStatus === 'flinch')
    };
}

function mossaAmmessa(mossa, restrizioni) {
    const r = restrizioni && restrizioni.mosse;
    if (!r) return true;
    if (voceBannata(restrizioni, 'mosse', mossa.name)) return false;
    const campi = campiMossa(mossa);
    for (const campo of Object.keys(r)) {
        const regola = r[campo];
        if (campo === 'banned_list' || !regola || regola.mode !== 'SPECIFIC' || !(campo in campi)) continue;
        if (!confronta(campi[campo], regola)) return false;
    }
    return true;
}

function datiStrumento(item) {
    const k = item.id;
    return {
        is_berry: !!item.isBerry,
        is_consumable: !!(item.isBerry || item.isGem || /herb$/.test(k) || ['focussash', 'weaknesspolicy', 'airballoon', 'redcard', 'ejectbutton', 'ejectpack', 'whiteherb', 'mentalherb', 'powerherb', 'throatspray', 'blunderpolicy', 'roomservice', 'adrenalineorb', 'abilityshield'].includes(k)),
        is_healing: !!(item.isBerry && /restor|heal|recover/i.test(item.desc || item.shortDesc || '')),
        has_negative_effect: k.includes('choice') || k.includes('toxicorb') || k.includes('flameorb') || k.includes('lifeorb')
    };
}

function strumentoAmmesso(item, restrizioni) {
    const r = restrizioni && restrizioni.strumenti;
    if (!r || !item || !item.exists) return true;
    const dati = datiStrumento(item);
    for (const campo of Object.keys(r)) {
        const regola = r[campo];
        if (!regola || regola.mode !== 'SPECIFIC' || !(campo in dati)) continue;
        if (!confronta(dati[campo], regola)) return false;
    }
    return true;
}

function naturaImposta(restrizioni) {
    const r = restrizioni && restrizioni.pokemon && restrizioni.pokemon.nature;
    if (r && r.mode === 'SPECIFIC' && (!r.operator || r.operator === 'equals') && r.value) return String(r.value);
    return null;
}


// ---------- la forza di un Pokémon: livello, tier, BST e statistiche vere insieme ----------
// Il prezzo dipende da quattro cose, che pesano uguale: il livello che il Random Battle dà al Pokémon (59-100, più basso = più forte), la sua tier nella
// generazione del formato (Uber, OU, UU... nel doppio DUber, DOU...), il suo BST (la somma delle statistiche base) e la somma delle sue statistiche vere,
// quelle che ha al livello (e con gli EV, gli IV e la natura) del set che gli dà il Random Battle: due Pokémon dello stesso BST ma con livelli diversi
// hanno statistiche vere diverse. Le ultime due si confrontano con gli altri Pokémon del pool (vedi limitiDelPool): ogni generazione ha i suoi numeri.
const PESI_FORZA = { livello: 1, tier: 1, bst: 1, statistiche: 1 };
const PUNTI_TIER = {
    AG: 9, UBER: 8, DUBER: 8, OU: 7, DOU: 7, UUBL: 6, DBL: 6, UU: 5, DUU: 5, RUBL: 4, RU: 4, DRU: 4, NUBL: 3, NU: 3, DNU: 3,
    PUBL: 2, PU: 2, ZUBL: 1, ZU: 1, NFE: 0, LC: 0
};
// Punti di tier da 0 (la più debole) a 9; "(OU)" è sotto l'OU (mezzo punto in meno). null se la tier non si sa (Illegal, CAP, vuota).
function puntiTier(tier) {
    const t = String(tier || '').trim().toUpperCase();
    const sotto = /^\(.*\)$/.test(t);
    const punti = PUNTI_TIER[t.replace(/[()]/g, '')];
    return punti === undefined ? null : Math.max(0, punti - (sotto ? 0.5 : 0));
}

// La somma delle sei statistiche vere di un Pokémon al livello del suo set (stessa formula del tooltip: con gli EV e gli IV del set, e la natura;
// nelle prime due generazioni, senza EV nel set, il massimo). `natura` = { plus, minus } o niente.
function sommaStatistiche(baseStats, set, gen, natura) {
    let somma = 0;
    for (const stat of ['hp', 'atk', 'def', 'spa', 'spd', 'spe']) {
        const base = Number(baseStats && baseStats[stat]) || 0;
        const iv = set && set.ivs && Number.isFinite(set.ivs[stat]) ? set.ivs[stat] : 31;
        const ev = set && set.evs && Number.isFinite(set.evs[stat]) ? set.evs[stat] : (gen <= 2 ? 252 : 0);
        const livello = Number(set && set.level) || 100;
        let v = Math.trunc(Math.trunc(2 * base + iv + Math.trunc(ev / 4)) * livello / 100);
        if (stat === 'hp') {
            v = base === 1 ? 1 : v + livello + 10;
        } else {
            v += 5;
            if (natura && natura.plus === stat) v = Math.trunc(v * 1.1);
            else if (natura && natura.minus === stat) v = Math.trunc(v * 0.9);
        }
        somma += v;
    }
    return somma;
}

// Gli estremi con cui si confrontano BST e statistiche vere: il 5° e il 95° percentile dei Pokémon del pool (così pochi Pokémon fuori scala, come
// un Eternatus, non schiacciano tutti gli altri)
function limitiDelPool(valori) {
    const v = valori.filter(Number.isFinite).sort((x, y) => x - y);
    if (!v.length) return null;
    const percentile = p => v[Math.round(p * (v.length - 1))];
    const min = percentile(0.05), max = percentile(0.95);
    return max > min ? [min, max] : null;
}
const debolezza = (valore, limiti) => Math.min(1, Math.max(0, 1 - (valore - limiti[0]) / (limiti[1] - limiti[0])));     // 0 = il più forte, 1 = il più debole

// Un numero che sale quando il Pokémon è più debole (come il livello): la media pesata (PESI_FORZA) di livello, tier, BST e statistiche vere, ognuno da 0 a 1.
// Senza tier si conta il livello al suo posto; BST e statistiche entrano solo se si danno (e i limiti con cui confrontarle: senza, per il BST si usa 250-720).
function forzaDi(livello, tier, bst, statistiche, limiti = {}) {
    const delLivello = Math.min(1, Math.max(0, (livello - 55) / 45));
    const punti = puntiTier(tier);
    const parti = [[PESI_FORZA.livello, delLivello], [PESI_FORZA.tier, punti === null ? delLivello : (9 - punti) / 9]];
    const limitiBst = limiti.bst || [250, 720];
    if (Number.isFinite(bst) && bst > 0) parti.push([PESI_FORZA.bst, debolezza(bst, limitiBst)]);
    if (Number.isFinite(statistiche) && statistiche > 0 && limiti.statistiche) parti.push([PESI_FORZA.statistiche, debolezza(statistiche, limiti.statistiche)]);
    const peso = parti.reduce((t, [p]) => t + p, 0);
    const media = parti.reduce((t, [p, x]) => t + p * x, 0) / peso;
    return Math.round(media * 100000) - (bst || 0) / 1000;
}

// =====================================================
function creaFanta(PS, { pokedexBase } = {}) {
    const cache = new Map();
    let base = null, indiceBase = null;

    function pokedex() {
        if (!base) {
            const grezzo = pokedexBase || JSON.parse(fs.readFileSync(path.join(cartella, 'pkm-gens', 'pokedex_base.json'), 'utf8'));
            base = FormatoPool.minuscole(grezzo);
            indiceBase = new Map(Object.keys(base).map(k => [id(k), k]));
        }
        return base;
    }

    // Dati, nel Random Battle, di ogni Pokémon che può comparire: il livello (59-100) è la sua forza, più basso = più forte
    function candidatiDi(formatoRandom) {
        const config = FantaPokemon.configDi({ fanta: { formatoRandom } });
        if (cache.has(config.formatoRandom)) return cache.get(config.formatoRandom);
        pokedex();
        const gen = PS.Teams.getGenerator(config.formatoRandom, [1, 2, 3, 4]);
        const dati = config.formatoRandom === 'gen1randombattle' ? gen.randomData : (config.doppio ? gen.randomDoublesSets : gen.randomSets);
        const dexGen = PS.Dex.forGen ? PS.Dex.forGen(config.gen) : PS.Dex;      // le tier di quella generazione
        const elenco = [];
        for (const chiave of Object.keys(dati || {})) {
            if (/gmax$/.test(chiave)) continue;             // le forme Gigamax sono Pokémon normali con una mossa in più: ci sono già
            const specie = PS.Dex.species.get(chiave);
            if (!specie || !specie.exists) continue;
            let set;
            try { set = gen.randomSet(specie, {}, false, config.doppio); } catch (e) { continue; }
            if (!set || typeof set.level !== 'number') continue;
            const specieGen = dexGen.species.get(specie.id);
            const tier = (config.doppio ? specieGen.doublesTier : specieGen.tier) || '';
            const natura = set.nature ? PS.Dex.natures.get(set.nature) : null;
            elenco.push({
                id: specie.id, nome: specie.name, base: id(specie.baseSpecies || specie.name), livello: set.level,
                // la forza (più sotto): livello, tier, BST e statistiche vere al livello del set (nelle generazioni vecchie molti Pokémon hanno lo
                // stesso livello: senza questo le fasce sarebbero molto sbilanciate)
                tier, bst: specie.bst, statistiche: sommaStatistiche(specie.baseStats, set, config.gen, natura),
                mega: !!specie.isMega,
                // la riga di pokedex_base.json con le caratteristiche del Pokémon (le forme che non hanno la loro usano quella della specie base)
                chiaveBase: indiceBase.get(specie.id) || indiceBase.get(id(specie.baseSpecies)) || null
            });
        }
        const limiti = { bst: limitiDelPool(elenco.map(c => c.bst)) || undefined, statistiche: limitiDelPool(elenco.map(c => c.statistiche)) || undefined };
        for (const c of elenco) c.forza = forzaDi(c.livello, c.tier, c.bst, c.statistiche, limiti);
        cache.set(config.formatoRandom, elenco);
        return elenco;
    }

    // Quali candidati rispettano le restrizioni sui Pokémon del formato (come in ogni formato: leggendari, mitici e Mega ci sono, salvo i divieti...).
    // Lo decide formato-pool.js, lo stesso del Team Builder; qui gli si dà come "generazione" l'elenco del Random.
    function ammessiDaRegole(reg, config, candidati, nome) {
        const chiavi = {};
        candidati.forEach(c => { if (c.chiaveBase) chiavi[c.chiaveBase] = { single_tier: 'OU', doubles_tier: 'OU' }; });
        reg = FormatoPool.aggiornaRegolamento(reg);        // (un formato salvato con le regole di prima si legge con quelle di adesso)
        const regolamento = FormatoPool.senzaSameAcross({
            ...reg, strutturaSito: 'custom', genRuleType: 'within', genRuleValue: String(config.gen), baseTier: '',
            battleStyle: config.doppio ? 'doubles' : 'singles', restrizioni: reg.restrizioni || {}
        });
        const consentiMega = FormatoPool.megaAmmesse(reg);
        const pool = FormatoPool.calcolaPool(regolamento, { gens: { [config.gen]: chiavi }, natdex: {}, pokedexBase: pokedex() }, { inizialeNome: nome });
        const chiaviOk = new Set(pool.pokemon.map(p => String(p.id).toLowerCase()));
        return candidati.filter(c => c.chiaveBase && chiaviOk.has(c.chiaveBase) && (consentiMega || !c.mega));
    }

    // Le restrizioni "stesso ... per tutto il team" (stesso tipo, stesso colore...): al giocatore non si chiede di sceglierlo, lo sceglie il
    // sorteggio del pool. Restituisce i temi possibili in ordine casuale, ognuno [{ chiave, valore }]; uno solo vuoto se non ce ne sono.
    function temiPossibili(reg, ammessi, config, rng) {
        const chiavi = FormatoPool.chiaviSameAcross(reg);
        if (!chiavi.length) return [[]];
        const elementi = ammessi.filter(c => c.chiaveBase).map(c => ({ id: c.chiaveBase }));
        const valoriPer = chiavi.map(chiave => {
            const conteggio = FormatoPool.valoriPossibili(pokedex(), elementi, chiave);
            // un tema ha senso solo se ci sono Pokémon a sufficienza per comporre il team
            return Object.keys(conteggio).filter(v => conteggio[v] >= config.squadra).map(valore => ({ chiave, valore }));
        });
        if (valoriPer.some(v => !v.length)) return [];
        let temi = [[]];
        valoriPer.forEach(valori => { temi = temi.flatMap(t => valori.map(v => [...t, v])); });
        for (let i = temi.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [temi[i], temi[j]] = [temi[j], temi[i]]; }
        return temi.slice(0, 40);
    }

    // Il pool di un allenatore. Con lo stesso seme esce sempre lo stesso.
    function creaPool({ reg, nome, seme }) {
        const config = FantaPokemon.configDi(reg);
        const candidati = candidatiDi(config.formatoRandom);
        const restrizioni = (reg && reg.restrizioni) || {};
        const ammessi = ammessiDaRegole(reg || {}, config, candidati, nome);
        const rng = FantaPokemon.creaRng(`${seme}:temi`);
        const temi = temiPossibili(reg || {}, ammessi, config, rng);
        const natura = naturaImposta(restrizioni);
        const mosseVietate = !!(restrizioni.mosse || restrizioni.abilita || restrizioni.strumenti);

        // Prima le fasce sono quelle di tutto il Random Battle (il prezzo dipende dalla forza, non da quali Pokémon il formato ammette); se così nessun tema
        // dà un pool utilizzabile (restrizioni che lasciano solo Pokémon forti) si ripete con le fasce calcolate sui soli Pokémon ammessi.
        for (const fasceSuAmmessi of [false, true]) for (const tema of temi) {
            const idDelTema = new Set(ammessi.filter(c => tema.every(t => c.chiaveBase && FormatoPool.corrispondeAllaScelta(pokedex(), { id: c.chiaveBase }, t.chiave, t.valore))).map(c => c.id));
            const generatore = PS.Teams.getGenerator(config.formatoRandom, [0, 1, 2, 3].map(() => Math.floor(rng() * 65535) + 1));
            const provaVoce = c => {
                const specie = PS.Dex.species.get(c.id);
                for (let tentativo = 0; tentativo < 10; tentativo++) {
                    let set;
                    try { set = generatore.randomSet(specie, {}, false, config.doppio); } catch (e) { return null; }
                    if (!set || !set.species) return null;
                    if (mosseVietate && !setAmmesso(set, restrizioni)) continue;
                    if (natura) set.nature = natura;
                    return {
                        specie: set.species, tipi: specie.types.slice(), livello: set.level,
                        abilita: set.ability || '', strumento: set.item || '', tera: set.teraType || '',
                        mosse: (set.moves || []).map(m => PS.Dex.moves.get(m).name || m),
                        json: JSON.stringify(set)
                    };
                }
                return null;
            };
            const { voci, soglie } = FantaPokemon.costruisciPool(candidati, config, `${seme}:${tema.map(t => t.valore).join(',')}`, {
                ammessa: c => idDelTema.has(c.id), provaVoce, fasceSuAmmessi
            });
            if (FantaPokemon.poolUtilizzabile(voci, config).length) continue;
            return { voci, soglie, tema };
        }
        throw new Error('The rules of this format leave too few Pokémon to build a pool');
    }

    function setAmmesso(set, restrizioni) {
        for (const m of (set.moves || [])) {
            const mossa = PS.Dex.moves.get(m);
            if (mossa && mossa.exists && !mossaAmmessa(mossa, restrizioni)) return false;
        }
        if (set.ability && voceBannata(restrizioni, 'abilita', set.ability)) return false;
        if (set.item && !strumentoAmmesso(PS.Dex.items.get(set.item), restrizioni)) return false;
        return true;
    }

    // Come la vede l'allenatore: quello che serve a mostrare il Pokémon (anche il tooltip con le statistiche: natura, EV e IV); il set completo resta sul server
    const vista = voci => (voci || []).map(v => {
        let set = {};
        try { set = JSON.parse(v.json) || {}; } catch (e) { /* una voce senza set leggibile: si vede lo stesso, senza natura né EV */ }
        const voce = {
            id: v.id, specie: v.specie, tipi: v.tipi || [], livello: v.livello, fascia: v.fascia, prezzo: v.prezzo,
            abilita: v.abilita || '', strumento: v.strumento || '', tera: v.tera || '', mosse: v.mosse || []
        };
        if (set.nature) voce.natura = set.nature;
        if (set.evs && typeof set.evs === 'object') voce.evs = { ...set.evs };
        if (set.ivs && typeof set.ivs === 'object') voce.ivs = { ...set.ivs };
        return voce;
    });

    // Il team scelto, nell'ordine in cui è stato scelto, come lo vuole il simulatore
    function impacchetta(voci, idScelti) {
        const perId = new Map((voci || []).map(v => [v.id, v]));
        const sets = (idScelti || []).map(x => {
            const v = perId.get(x);
            if (!v) throw new Error(`Pokémon ${x} is not in the pool`);
            return JSON.parse(v.json);
        });
        return PS.Teams.pack(sets);
    }

    return { candidatiDi, creaPool, vista, impacchetta, setAmmesso, pokedex };
}

    return { creaFanta, puntiTier, forzaDi, sommaStatistiche, limitiDelPool, PESI_FORZA, voceBannata, mossaAmmessa, strumentoAmmesso, datiStrumento, naturaImposta, confronta };
});
