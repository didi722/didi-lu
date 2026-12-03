// =====================================================
// FANTAPOKÉMON — Poké-Tournament
//
// Un formato "fantapokémon" funziona come un fantacalcio: ogni giocatore riceve gli stessi CREDITI e con quelli deve formare il suo team
// (il "fantateam") pescando da un POOL di Pokémon presi dal pool del formato Random scelto. Ogni Pokémon sta in una FASCIA DI PREZZO
// in base alla sua forza (il livello che gli dà il Random Battle di Showdown, più basso = più forte, la sua tier, il suo BST e le sue statistiche vere a quel livello), e il pool presentato
// a ogni allenatore ha un certo numero di Pokémon per fascia. I crediti non bastano per comprare una squadra tutta della fascia più
// alta: costringono a scegliere.
//
// Il fantateam non si costruisce nel Team Builder ma subito prima del match, vale per tutto il match (tutti i set) e poi si può tenere
// oppure crearne un altro (perdendo il precedente). I team non si salvano: le statistiche sono quelle dei Random (conta l'allenatore,
// non team e Pokémon). Tutte le regole di un formato custom (restrizioni, meccaniche, campo fisso) restano disponibili.
//
// Nel database un formato fantapokémon è un normale regolamento (regolamenti/{id}) con:
//   strutturaSito: 'fanta'
//   fanta: { formatoRandom, crediti, squadra, fasce: [{ prezzo, quota }] }
//          formatoRandom: il Random Battle da cui si pesca ('gen9randombattle'...), crediti: il budget di ognuno,
//          squadra: quanti Pokémon ha il fantateam, fasce: dalla più forte (più cara) alla più debole; quota = quanti Pokémon di quella
//          fascia ci sono nel pool di ogni allenatore
//   genRuleType / genRuleValue / battleStyle: come in un formato custom (qui dati dal Random scelto)
//   restrizioni, generationalMechanics, campoFisso...: le regole del formato custom
//
//   eFanta(regolamento)                    -> true se il regolamento è un formato fantapokémon
//   configDi(regolamento)                  -> la configurazione normalizzata { formatoRandom, gen, doppio, crediti, squadra, fasce }
//   problemiConfig(config)                 -> [] se la configurazione ha senso, altrimenti i motivi (per l'editor dei formati)
//   campiRegolamento(config)               -> i campi da salvare nel regolamento
//   riepilogo(config)                      -> una riga di testo per tooltip e schede ("36 credits · 6 Pokémon · 5 bands")
//   chiaveFormato(categoria)               -> la chiave con cui si ricorda il fantateam di un giocatore per quel formato
//   soglieFasce(forze, n)                  -> i valori massimi della forza di ogni fascia (si divide in n parti di Pokémon quasi uguali)
//   fasciaDi(forza, soglie)                -> la fascia (0 = la più forte) di un Pokémon con quella forza
//   creaRng(seme)                          -> un generatore di numeri casuali ripetibile dal seme (testo)
//   costruisciPool(candidati, config, seme, { ammessa, provaVoce }) -> { voci, soglie } il pool di un allenatore
//   poolUtilizzabile(voci, config)         -> [] se con quel pool si può comporre un fantateam completo entro i crediti
//   validaScelta(voci, idScelti, config)   -> { ok, errori, spesa, rimasti } controlla un fantateam (conta, crediti, doppioni)
//   squadraCasuale(voci, config, seme)     -> gli id di un fantateam scelto a caso dal pool (è come compone il suo la CPU): riempie il budget
//                                             o ne lascia da parte al massimo 2 crediti, e sta sempre nelle regole (validaScelta)
//
// Funziona sia nelle Cloud Functions (require) sia nel browser (self.FantaPokemon).
// ATTENZIONE: questo file esiste in due copie identiche, functions/fantapokemon.js (partite online)
// e docs/fantapokemon.js (pagine). Modificane una e copiala sull'altra.
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica(require('./formato-random'));
    else radice.FantaPokemon = fabbrica(radice.FormatoRandom);
})(typeof self !== 'undefined' ? self : this, function (FormatoRandom) {
    'use strict';

    const STRUTTURA = 'fanta';
    const LIMITI = {
        crediti: [1, 999],      // il budget di ognuno
        squadra: [4, 6],        // Pokémon per fantateam (le partite si giocano 4 su 6, quindi non meno di 4)
        fasce: [2, 8],          // quante fasce di prezzo
        prezzo: [1, 99],        // costo di un Pokémon
        quota: [1, 30],         // Pokémon di una fascia nel pool di un allenatore
        minuti: [1, 60]         // il timer della costruzione del fantateam (se c'è)
    };
    const MINUTI_PREDEFINITI = 5;
    // Le fasce sono dalla più forte (la più cara) alla più debole. Con questi numeri due Pokémon della fascia più alta (24 crediti) lasciano
    // 12 crediti per altri quattro: ci stanno solo i meno costosi.
    const PREDEFINITA = Object.freeze({
        crediti: 36,
        squadra: 6,
        fasce: Object.freeze([
            Object.freeze({ prezzo: 12, quota: 2 }),
            Object.freeze({ prezzo: 8, quota: 3 }),
            Object.freeze({ prezzo: 5, quota: 4 }),
            Object.freeze({ prezzo: 3, quota: 5 }),
            Object.freeze({ prezzo: 1, quota: 6 })
        ])
    });

    const testo = x => String(x == null ? '' : x);
    const eFanta = regolamento => testo(regolamento && regolamento.strutturaSito).toLowerCase().trim() === STRUTTURA;

    // Firebase restituisce gli array come oggetti { 0: ..., 1: ... } quando hanno dei buchi: si leggono comunque in ordine
    function lista(x) {
        if (Array.isArray(x)) return x;
        if (x && typeof x === 'object') return Object.keys(x).sort((a, b) => Number(a) - Number(b)).map(k => x[k]);
        return [];
    }
    const eVero = x => x === true || x === 'true' || x === 1;
    function intero(valore, [min, max], ripiego) {
        const n = Math.round(Number(valore));
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : ripiego;
    }

    // La configurazione di un regolamento, sempre completa e nei limiti (anche se il database ha valori mancanti o strani)
    function configDi(regolamento) {
        const f = (regolamento && regolamento.fanta && typeof regolamento.fanta === 'object') ? regolamento.fanta : {};
        const grezze = lista(f.fasce).filter(x => x && typeof x === 'object').slice(0, LIMITI.fasce[1]);
        const origine = grezze.length >= LIMITI.fasce[0] ? grezze : PREDEFINITA.fasce;
        const fasce = origine.map((x, i) => {
            const ripiego = PREDEFINITA.fasce[Math.min(i, PREDEFINITA.fasce.length - 1)];
            return { prezzo: intero(x.prezzo, LIMITI.prezzo, ripiego.prezzo), quota: intero(x.quota, LIMITI.quota, ripiego.quota) };
        });
        const random = FormatoRandom.trova(f.formatoRandom) || FormatoRandom.PREDEFINITO;
        return {
            formatoRandom: random.id, gen: random.gen, doppio: random.doppio,
            crediti: intero(f.crediti, LIMITI.crediti, PREDEFINITA.crediti),
            squadra: intero(f.squadra, LIMITI.squadra, PREDEFINITA.squadra),
            fasce,
            // il timer: se c'è, il fantateam si compone entro quei minuti, poi i posti vuoti si riempiono a caso
            timer: { attivo: eVero(f.timer && f.timer.attivo), minuti: intero(f.timer && f.timer.minuti, LIMITI.minuti, MINUTI_PREDEFINITI) }
        };
    }

    // Una configurazione ha senso se si può comporre un team completo, ma non uno tutto della fascia più alta: i crediti devono costringere a scegliere
    function problemiConfig(config) {
        const c = config || {};
        const fasce = lista(c.fasce);
        const problemi = [];
        if (fasce.length < LIMITI.fasce[0] || fasce.length > LIMITI.fasce[1]) problemi.push(`Use between ${LIMITI.fasce[0]} and ${LIMITI.fasce[1]} bands`);
        const prezzi = fasce.map(f => Number(f && f.prezzo));
        const quote = fasce.map(f => Number(f && f.quota));
        if (prezzi.some(p => !Number.isInteger(p) || p < LIMITI.prezzo[0] || p > LIMITI.prezzo[1])) problemi.push(`Prices go from ${LIMITI.prezzo[0]} to ${LIMITI.prezzo[1]} credits`);
        if (quote.some(q => !Number.isInteger(q) || q < LIMITI.quota[0] || q > LIMITI.quota[1])) problemi.push(`Each band has between ${LIMITI.quota[0]} and ${LIMITI.quota[1]} Pokémon in the pool`);
        if (prezzi.some((p, i) => i > 0 && !(p < prezzi[i - 1]))) problemi.push('Prices must go down from the strongest band (first) to the weakest (last)');
        const crediti = Number(c.crediti), squadra = Number(c.squadra);
        if (!Number.isInteger(crediti) || crediti < LIMITI.crediti[0] || crediti > LIMITI.crediti[1]) problemi.push(`Credits go from ${LIMITI.crediti[0]} to ${LIMITI.crediti[1]}`);
        if (!Number.isInteger(squadra) || squadra < LIMITI.squadra[0] || squadra > LIMITI.squadra[1]) problemi.push(`A fantateam has between ${LIMITI.squadra[0]} and ${LIMITI.squadra[1]} Pokémon`);
        if (c.timer && eVero(c.timer.attivo)) {
            const minuti = Number(c.timer.minuti);
            if (!Number.isInteger(minuti) || minuti < LIMITI.minuti[0] || minuti > LIMITI.minuti[1]) problemi.push(`The timer goes from ${LIMITI.minuti[0]} to ${LIMITI.minuti[1]} minutes`);
        }
        if (problemi.length) return problemi;

        const piuAlto = Math.max(...prezzi), piuBasso = Math.min(...prezzi);
        if (crediti < squadra * piuBasso) problemi.push(`${crediti} credits are not enough to buy ${squadra} Pokémon even from the cheapest band`);
        if (crediti >= squadra * piuAlto) problemi.push(`${crediti} credits would buy a whole team from the top band: lower the credits or raise the top price`);
        if (quote.reduce((a, b) => a + b, 0) < squadra) problemi.push(`The pool has fewer than ${squadra} Pokémon`);
        // il pool, con le quote scelte, deve permettere di comporre un team intero entro i crediti (i più economici)
        const economici = fasce.flatMap(f => Array(f.quota).fill(f.prezzo)).sort((a, b) => a - b).slice(0, squadra);
        if (economici.length === squadra && economici.reduce((a, b) => a + b, 0) > crediti) problemi.push('With these quotas the cheapest Pokémon in the pool already cost more than the credits');
        return problemi;
    }

    // I campi da salvare in un regolamento fantapokémon (oltre a nome, descrizione e regole del custom). La generazione e lo stile dei formati
    // normali sono quelli del Random scelto: servono a chi li legge senza sapere del fanta, e al simulatore (formatoSimulatore).
    function campiRegolamento(config) {
        const c = configDi({ fanta: config });
        return {
            strutturaSito: STRUTTURA,
            fanta: { formatoRandom: c.formatoRandom, crediti: c.crediti, squadra: c.squadra, fasce: c.fasce.map(f => ({ prezzo: f.prezzo, quota: f.quota })), timer: { attivo: c.timer.attivo, minuti: c.timer.minuti } },
            genRuleType: 'within',
            genRuleValue: String(c.gen),
            battleStyle: c.doppio ? 'doubles' : 'singles'
        };
    }

    function riepilogo(config) {
        const c = configDi({ fanta: config });
        return `${c.crediti} credits · ${c.squadra} Pokémon · ${c.fasce.length} bands (${c.fasce.map(f => f.prezzo).join('/')})${c.timer.attivo ? ` · ${c.timer.minuti} min timer` : ''}`;
    }

    // La chiave del fantateam di un giocatore per un formato: il nome della categoria senza i caratteri che il database non ammette
    const chiaveFormato = categoria => testo(categoria).toLowerCase().replace(/[^a-z0-9]+/g, '') || 'formato';

    // ---------- fasce di forza ----------
    // I Pokémon di un Random Battle hanno un livello (59-100): più è basso, più il Pokémon è forte. Le soglie dividono il pool in n gruppi di
    // Pokémon quasi uguali, senza separare quelli dello stesso livello (non avrebbe senso: costerebbero diversamente a parità di forza).
    // Restituisce n numeri: il livello massimo di ogni fascia, dalla più forte (livelli bassi) alla più debole (l'ultima non ha limite).
    function soglieFasce(livelli, n) {
        const valori = lista(livelli).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
        const fasce = Math.max(1, Math.floor(Number(n) || 1));
        if (!valori.length) return Array.from({ length: fasce }, (_, i) => (i === fasce - 1 ? Infinity : 0));
        const conta = new Map();
        valori.forEach(v => conta.set(v, (conta.get(v) || 0) + 1));
        const distinti = Array.from(conta.keys());
        const cumulati = [];
        distinti.reduce((somma, livello) => { somma += conta.get(livello); cumulati.push(somma); return somma; }, 0);
        const soglie = [];
        let da = 0;                       // primo livello (indice) ancora libero per la soglia successiva
        for (let k = 1; k < fasce; k++) {
            const obiettivo = valori.length * k / fasce;
            // l'ultima soglia di questa fascia lascia almeno un livello a ogni fascia che resta
            const massimo = Math.max(da, distinti.length - 1 - (fasce - k));
            let migliore = Math.min(da, distinti.length - 1);
            for (let i = da; i <= massimo && i < distinti.length; i++) {
                if (Math.abs(cumulati[i] - obiettivo) < Math.abs(cumulati[migliore] - obiettivo)) migliore = i;
            }
            soglie.push(distinti[migliore]);
            da = Math.min(migliore + 1, distinti.length - 1);
        }
        soglie.push(Infinity);
        return soglie;
    }

    function fasciaDi(livello, soglie) {
        const l = Number(livello);
        const s = lista(soglie);
        for (let i = 0; i < s.length; i++) if (l <= s[i]) return i;
        return Math.max(0, s.length - 1);
    }

    // ---------- casualità ripetibile ----------
    // Dal seme (un testo) esce sempre la stessa sequenza: il pool di un allenatore si può rigenerare uguale e controllare nei test.
    function creaRng(seme) {
        let h = 1779033703 ^ testo(seme).length;
        for (const c of testo(seme)) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
        let a = (Math.imul(h ^ (h >>> 16), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function mescola(elenco, rng) {
        const a = elenco.slice();
        for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
        return a;
    }

    // ---------- il pool di un allenatore ----------
    // candidati: [{ id, base, livello, forza? }]: i Pokémon del Random Battle (base = la specie base, per non avere due forme dello stesso Pokémon).
    // La forza è un numero che sale quando il Pokémon è più debole: di solito è il livello, ma chi sa di più può dare un numero più fine
    // (il server combina livello, tier, BST e statistiche vere al livello del set).
    // Le fasce si calcolano su TUTTI i candidati (il prezzo dipende dalla forza, non da quali Pokémon il formato ammette); da ogni fascia si
    // pescano a caso `quota` Pokémon, tra quelli che passano `ammessa(candidato)` (le restrizioni del formato) e per cui `provaVoce(candidato, fascia)`
    // dà un set (null = scartato: si prova col successivo). Una fascia con meno candidati della quota ne dà meno.
    function costruisciPool(candidati, config, seme, opzioni = {}) {
        const c = configDi({ fanta: config });
        const tutti = lista(candidati).filter(x => x && x.id);
        const forza = x => (Number.isFinite(Number(x.forza)) ? Number(x.forza) : Number(x.livello));
        const ammessa = typeof opzioni.ammessa === 'function' ? opzioni.ammessa : () => true;
        // (di solito su tutti; con `fasceSuAmmessi` solo su quelli che il formato ammette: quando le restrizioni lasciano soltanto Pokémon forti, come
        // "solo leggendari", le fasce più economiche altrimenti resterebbero vuote e il pool non si potrebbe usare)
        const soglie = soglieFasce((opzioni.fasceSuAmmessi ? tutti.filter(ammessa) : tutti).map(forza), c.fasce.length);
        const perFascia = c.fasce.map(() => []);
        tutti.forEach(x => perFascia[fasciaDi(forza(x), soglie)].push(x));
        const rng = creaRng(seme);
        const prova = typeof opzioni.provaVoce === 'function' ? opzioni.provaVoce : x => ({ id: x.id, livello: x.livello });
        const usate = new Set();
        const voci = [];
        c.fasce.forEach((fascia, i) => {
            let presi = 0;
            for (const x of mescola(perFascia[i].filter(ammessa), rng)) {
                if (presi >= fascia.quota) break;
                const base = testo(x.base || x.id);
                if (usate.has(base)) continue;
                const voce = prova(x, i, rng);
                if (!voce) continue;
                usate.add(base);
                voci.push({ ...voce, id: x.id, base, livello: x.livello, fascia: i, prezzo: fascia.prezzo });
                presi++;
            }
        });
        return { voci, soglie };
    }

    // Con quel pool si può comporre un team completo entro i crediti? (un pool troppo piccolo o troppo caro non si offre)
    function poolUtilizzabile(voci, config) {
        const c = configDi({ fanta: config });
        const elenco = lista(voci);
        if (elenco.length < c.squadra) return [`The pool has ${elenco.length} Pokémon: ${c.squadra} are needed`];
        const economici = elenco.map(v => Number(v.prezzo)).sort((a, b) => a - b).slice(0, c.squadra).reduce((a, b) => a + b, 0);
        if (economici > c.crediti) return [`The ${c.squadra} cheapest Pokémon in the pool cost ${economici}, more than the ${c.crediti} credits`];
        return [];
    }

    // Controlla un fantateam: i Pokémon scelti sono del pool (senza doppioni), quanti devono essere, e costano meno dei crediti
    function validaScelta(voci, idScelti, config) {
        const c = configDi({ fanta: config });
        const pool = new Map(lista(voci).map(v => [v.id, v]));
        const scelti = lista(idScelti).map(testo);
        const errori = [];
        if (new Set(scelti).size !== scelti.length) errori.push('The same Pokémon was picked twice');
        const sconosciuti = scelti.filter(id => !pool.has(id));
        if (sconosciuti.length) errori.push('Some Pokémon are not in your pool');
        const spesa = scelti.reduce((somma, id) => somma + (pool.has(id) ? Number(pool.get(id).prezzo) : 0), 0);
        if (scelti.length !== c.squadra) errori.push(`Pick exactly ${c.squadra} Pokémon (you have ${scelti.length})`);
        if (spesa > c.crediti) errori.push(`You are ${spesa - c.crediti} credit${spesa - c.crediti === 1 ? '' : 's'} over budget`);
        return { ok: !errori.length, errori, spesa, rimasti: c.crediti - spesa };
    }

    // Un fantateam a caso: ogni Pokémon si pesca a caso tra quelli che ci stanno ancora (dopo, ai posti che restano devono bastare i crediti per i più
    // economici). Si riprova finché avanzano al massimo 2 crediti; se non capita mai (pool strano) vale il tentativo che ne ha lasciati meno.
    // `base`: i Pokémon già scelti (nell'ordine di scelta) da cui partire, se si può: quando il tempo è scaduto si completa il fantateam di chi stava scegliendo.
    // Se con quelli i posti che restano non ci stanno nei crediti (mancano 2 Pokémon e c'è 1 credito) si toglie l'ultimo scelto, poi il penultimo... e si riassegnano a caso.
    function squadraCasuale(voci, config, seme, base = []) {
        const c = configDi({ fanta: config });
        const pool = lista(voci).filter(v => v && v.id);
        const perId = new Map(pool.map(v => [v.id, v]));
        const rng = creaRng(`${seme}:squadra`);
        const iniziali = [];
        for (const id of lista(base).map(testo)) if (perId.has(id) && !iniziali.includes(id) && iniziali.length < c.squadra) iniziali.push(id);
        const costo = id => Number(perId.get(id).prezzo);

        for (let tenuti = iniziali.length; tenuti >= 0; tenuti--) {
            const partenza = iniziali.slice(0, tenuti);
            const spesaBase = partenza.reduce((somma, id) => somma + costo(id), 0);
            const restanti = pool.filter(v => !partenza.includes(v.id));
            const mancano = c.squadra - partenza.length;
            // se i posti che restano non ci stanno nemmeno coi più economici, inutile provare: si toglie l'ultimo scelto
            const economici = restanti.map(v => Number(v.prezzo)).sort((a, b) => a - b).slice(0, mancano);
            if (spesaBase > c.crediti || economici.length < mancano || spesaBase + economici.reduce((a, b) => a + b, 0) > c.crediti) continue;
            let migliore = null;
            for (let tentativo = 0; tentativo < 300; tentativo++) {
                const scelti = partenza.slice();
                let spesa = spesaBase;
                let candidati = mescola(restanti, rng);
                while (scelti.length < c.squadra) {
                    const posti = c.squadra - scelti.length - 1;      // quanti ne restano dopo questo
                    const ok = candidati.filter(v => {
                        const altri = candidati.filter(x => x !== v).map(x => Number(x.prezzo)).sort((a, b) => a - b).slice(0, posti);
                        return altri.length === posti && spesa + Number(v.prezzo) + altri.reduce((a, b) => a + b, 0) <= c.crediti;
                    });
                    if (!ok.length) break;
                    const v = ok[Math.floor(rng() * ok.length)];
                    scelti.push(v.id);
                    spesa += Number(v.prezzo);
                    candidati = candidati.filter(x => x !== v);
                }
                if (scelti.length !== c.squadra) continue;
                const avanzo = c.crediti - spesa;
                if (!migliore || avanzo < migliore.avanzo) migliore = { scelti, avanzo };
                if (avanzo <= 2) break;
            }
            if (migliore) return migliore.scelti;
        }
        return [];
    }

    return {
        STRUTTURA, LIMITI, PREDEFINITA, MINUTI_PREDEFINITI,
        eFanta, configDi, problemiConfig, campiRegolamento, riepilogo, chiaveFormato,
        soglieFasce, fasciaDi, creaRng, costruisciPool, poolUtilizzabile, validaScelta, squadraCasuale
    };
});
