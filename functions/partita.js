'use strict';
// =====================================================
// PARTITA ONLINE — logica del server
// Usa il pacchetto ufficiale "pokemon-showdown" (Smogon, Zarel):
// lo stesso codice che gira su play.pokemonshowdown.com.
//
// Idea di fondo: il server non tiene la battaglia in memoria.
// Salva seed, team e l'elenco delle scelte già giocate, e a ogni
// passo ricostruisce la battaglia da capo. Il simulatore è
// deterministico, quindi il risultato è sempre identico.
// =====================================================

const crypto = require('crypto');
const PS = require('pokemon-showdown');
const { creaReplayHtml } = require('./replay-sito');
const { analizzaSet } = require('./statistiche-set');
const { nomiUnici } = require('./nomi-unici');
const { ritiraScelta } = require('./ritira-scelta');
const EsitoSet = require('./esito-set');
const DatiGen = require('./dati-gen');
const ControlloTeam = require('./controllo-team');
const FormatoRandom = require('./formato-random');
const FantaPokemon = require('./fantapokemon');      // il formato fantapokémon: crediti, fasce di prezzo, scelte (copia di docs/fantapokemon.js)
const FormatoPool = require('./formato-pool');       // (copia di docs/formato-pool.js) per leggere i formati salvati con le regole di prima
const { creaFanta } = require('./fanta-server');     // il pool di un allenatore, con i set del Random Battle
const Palestra = require('./palestra');     // gli effetti di campo fissi di un formato (copia di docs/palestra.js)
const monete = require('./monete');
const fs = require('fs');
const path = require('path');

class ErroreUtente extends Error {}


// -----------------------------------------------------
// 1. REGOLE DEL SITO (le stesse di team-sito.js)
// -----------------------------------------------------
function generazioneFormato(reg) {
    return parseInt(reg.genRuleValue, 10) ||
        parseInt(String(reg.vgcGen || '').replace(/\D/g, ''), 10) || 9;
}

function livelloFormato(reg) {
    const struttura = String(reg.strutturaSito || 'custom').toLowerCase().trim();
    if (struttura === 'vgc') return 50;
    return String(reg.baseTier || '').toUpperCase() === 'LC' ? 5 : 100;
}

function meccanicheAttive(reg) {
    // un fantapokémon segue le regole del Random Battle: Dynamax e Teracristal ci sono dove Showdown li ammette
    return reg.generationalMechanics === true || String(reg.strutturaSito || '').toLowerCase().trim() === 'fanta';
}

function formatoSimulatore(reg) {
    if (FormatoRandom.eRandom(reg)) return FormatoRandom.idSimulatore(reg);   // il Random Battle di Showdown, com'è
    if (reg.formatoSimulatore) return reg.formatoSimulatore;
    const struttura = String(reg.strutturaSito || 'custom').toLowerCase().trim();
    const gen = generazioneFormato(reg);
    let doppio = struttura === 'vgc'
        ? !String(reg.vgcFormat || 'doubles').toLowerCase().startsWith('singles')
        : reg.battleStyle === 'doubles';
    if (gen < 3) doppio = false;

    // "Scegli 4 su 6" richiede l'anteprima squadre: dalla quinta generazione c'è già, prima va chiesta a parte.
    // "HP Percentage Mod" nelle prime tre generazioni è già nel formato (aggiungerlo di nuovo dà errore).
    const regole = [];
    if (gen < 5) regole.push('Team Preview');
    regole.push('Picked Team Size = 4');
    if (gen >= 4) regole.push('HP Percentage Mod');
    if (struttura === 'custom' || struttura === 'fanta') regole.push('Sleep Clause Mod', 'Endless Battle Clause');
    if (!meccanicheAttive(reg)) {
        if (gen === 8) regole.push('Dynamax Clause');
        if (gen === 9) regole.push('Terastal Clause');
    }
    return `gen${gen}${doppio ? 'doubles' : ''}customgame@@@${regole.join(',')}`;
}

// Modalità libera delle partite amichevoli: ognuno porta un suo team di qualunque formato, tutti a livello 50. Si gioca nella generazione
// più recente tra i due team, con le regole di sempre (anteprima, 4 su 6, clausole standard) e senza vietare le meccaniche di generazione.
const LIVELLO_LIBERO = 50;
function formatoLibero(gen, doppio) {
    if (gen < 3) doppio = false;   // il doppio esiste dalla Gen 3
    const regole = [];
    if (gen < 5) regole.push('Team Preview');
    regole.push('Picked Team Size = 4');
    if (gen >= 4) regole.push('HP Percentage Mod');
    regole.push('Sleep Clause Mod', 'Endless Battle Clause');
    return `gen${gen}${doppio ? 'doubles' : ''}customgame@@@${regole.join(',')}`;
}

function trovaRegolamento(regolamenti, categoria) {
    return Object.values(regolamenti || {}).find(r =>
        r && r.categoria && String(r.categoria).toLowerCase() === String(categoria).toLowerCase()) || null;
}

function nomeTeam(t) {
    if (!t) return '';
    return typeof t.nome === 'object' && t.nome ? (t.nome.valore || '') : (t.nome || '');
}

// Team senza testo originale (salvati prima degli aggiornamenti del Box)
function testoShowdownDaTeam(team, livello) {
    if (team.testoShowdown && String(team.testoShowdown).trim()) return String(team.testoShowdown).trim();
    const lista = Array.isArray(team.pokemon) ? team.pokemon : Object.values(team.pokemon || {});
    return lista.filter(p => p && p.nome).map(p => {
        const righe = [];
        const strumento = String(p.strumento || '').trim();
        const sesso = p.sesso === 'M' || p.sesso === 'F' ? ` (${p.sesso})` : '';
        righe.push(strumento && strumento !== 'None' ? `${p.nome}${sesso} @ ${strumento}` : `${p.nome}${sesso}`);
        if (p.abilita) righe.push(`Ability: ${p.abilita}`);
        righe.push(`Level: ${p.livello || livello}`);
        if (p.shiny) righe.push('Shiny: Yes');
        if (Number.isInteger(p.felicita) && p.felicita !== 255) righe.push(`Happiness: ${p.felicita}`);
        if (Number.isInteger(p.livelloDynamax) && p.livelloDynamax !== 10) righe.push(`Dynamax Level: ${p.livelloDynamax}`);
        if (p.gigantamax) righe.push('Gigantamax: Yes');
        if (p.tera) righe.push(`Tera Type: ${p.tera}`);
        if (p.evs && p.evs !== '-') righe.push(`EVs: ${p.evs}`);
        if (p.natura) righe.push(`${p.natura} Nature`);
        if (p.ivs) righe.push(`IVs: ${p.ivs}`);
        (p.mosse || []).filter(m => m && String(m).trim() && m !== '-').forEach(m => righe.push(`- ${String(m).trim()}`));
        return righe.join('\n');
    }).join('\n\n');
}


// -----------------------------------------------------
// 2. TEAM: IMPORTAZIONE E CONTROLLI
// -----------------------------------------------------
// Teams.import ufficiale non legge la riga "Dynamax Level": la leggiamo noi.
// I soprannomi doppi (Calyrex-Ice e Calyrex-Shadow, entrambi "Calyrex") si distinguono: vedi nomi-unici.js
function importaTeam(testo) {
    const sets = nomiUnici(PS.Teams.import(testo) || [], specie => PS.Dex.species.get(specie).baseSpecies);
    const blocchi = String(testo).trim().split(/\n\s*\n/)
        .map(b => b.split('\n').map(r => r.trim()).filter(Boolean))
        .filter(righe => righe.length >= 2);
    blocchi.forEach((righe, i) => {
        const riga = righe.find(r => /^Dynamax Level:/i.test(r));
        if (riga && sets[i]) sets[i].dynamaxLevel = Math.max(0, Math.min(10, parseInt(riga.split(':')[1], 10) || 10));
    });
    return sets;
}

// I dati per generazione (functions/pkm-gens/, gli stessi del Box): le abilità delle specie di allora, i tipi...
const deltaDi = gen => DatiGen.carica(gen, url => JSON.parse(fs.readFileSync(path.join(__dirname, url), 'utf8'))).catch(() => null);

// Il server non corregge i team: se non sono conformi, non si gioca.
// Il controllo è lo STESSO del Box e del simulatore sul sito (controllo-team.js): un team che il Box salva non viene rifiutato qui.
// `eccezione`: team già creato prima del controllo del movepool (ControlloTeam.eccezioneMosse): le sue mosse non si controllano.
async function controllaTeam(testo, reg, eccezione = false) {
    const sets = importaTeam(testo);
    if (!sets.length) return ['Il team è vuoto o illeggibile'];
    const gen = generazioneFormato(reg);
    const regole = {
        gen, livello: livelloFormato(reg), meccaniche: meccanicheAttive(reg),
        controllaSpecie: String(reg.strutturaSito || 'custom').toLowerCase().trim() !== 'anything_goes',
        controllaMosse: !eccezione,
        delta: await deltaDi(gen)
    };
    return ControlloTeam.problemiDeiSetShowdown(sets, regole, PS.Dex);
}


// -----------------------------------------------------
// 3. BATTAGLIA
// -----------------------------------------------------
function creaBattaglia(stato, teams, send) {
    const b = new PS.Battle({ formatid: stato.formato, seed: stato.seed, send });
    Palestra.agganciaCampoFormato(b, stato.campoFisso);      // i campi fissi del formato (meteo, terreno, Trick Room): al turno 1, prima di ogni scelta
    b.setPlayer('p1', { name: stato.nomi.p1, team: teams.p1 });
    b.setPlayer('p2', { name: stato.nomi.p2, team: teams.p2 });
    for (const passo of (stato.scelte || [])) {
        if (!b.choose(passo.l, passo.s)) throw new Error(`Scelta non riproducibile: ${passo.l} ${passo.s}`);
    }
    return b;
}

// Un team dei formati Random: lo compone il generatore di Showdown (lo stesso del Random Battle ufficiale), impacchettato come gli altri
function generaTeamRandom(formato) {
    return PS.Teams.pack(PS.Teams.generate(formato, { seed: PS.PRNG.generateSeed() }));
}

// Il pool dei fantapokémon (Pokémon e set del Random Battle, fasce di prezzo, regole del formato custom): vedi fanta-server.js
const fantaSimulatore = creaFanta(PS);
// Cosa lo rende "lo stesso formato": se l'amministratore cambia crediti, fasce, Random di partenza o restrizioni, i pool già dati non valgono più
function firmaFanta(reg) {
    const { timer, ...config } = FantaPokemon.configDi(reg);      // il timer non cambia il pool: ritoccarlo non butta i fantateam di nessuno
    return crypto.createHash('sha1').update(JSON.stringify([config, FormatoPool.aggiornaRegolamento(reg).restrizioni || null])).digest('hex').slice(0, 16);
}

// Righe che può vedere chiunque. Le "custom game" di Showdown mostrano la
// salute esatta anche all'avversario e aggiungono righe di debug: qui si
// riportano alla forma dei formati ufficiali (salute in percentuale).
// Showdown, nell'anteprima dei team, toglie ", shiny" da ogni "|poke|" (per non rivelarlo all'avversario): qui lo shiny è un cosmetico comprato e si vede anche lì.
// `b` è la battaglia: i "|poke|" di un lato escono nell'ordine del suo team (side.team, l'ordine di partenza, non quello cambiato dagli scambi).
function conShinyInAnteprima(riga, b, contatori) {
    const m = /^\|poke\|(p[1-4])\|([^|]*)\|/.exec(riga);
    if (!m || !b || !Array.isArray(b.sides)) return riga;
    const indice = contatori[m[1]] = (contatori[m[1]] || 0);
    contatori[m[1]]++;
    const lato = b.sides.find(x => x && x.id === m[1]);
    const set = lato && Array.isArray(lato.team) ? lato.team[indice] : null;
    if (!set || !set.shiny || /, shiny(,|$)/.test(m[2])) return riga;
    return `|poke|${m[1]}|${m[2]}, shiny|${riga.slice(m[0].length)}`;
}
function righePubbliche(log, b) {
    const out = [];
    const contatori = {};
    for (let i = 0; i < log.length; i++) {
        let riga = log[i];
        if (b && riga.startsWith('|clearpoke')) { for (const k of Object.keys(contatori)) contatori[k] = 0; }
        if (b && riga.startsWith('|poke|')) riga = conShinyInAnteprima(riga, b, contatori);
        if (riga.startsWith('|split|')) {
            out.push(inPercentuale(log[i + 2]));   // [i+1] = versione segreta, [i+2] = versione pubblica
            i += 2;
            continue;
        }
        if (riga.startsWith('|debug|')) continue;
        out.push(riga);
    }
    // i pareggi non esistono: "|tie" diventa la vittoria di chi è caduto per ultimo (esito-set.js)
    return EsitoSet.risolviPareggio(out);
}

function inPercentuale(riga) {
    return riga.split('|').map(campo => {
        const m = campo.match(/^(\d+)\/(\d+)((?: \w+)?)$/);
        if (!m) return campo;
        const [, hp, max, resto] = m;
        let pct = Math.ceil(100 * Number(hp) / Number(max));
        if (pct === 100 && Number(hp) < Number(max)) pct = 99;
        return `${pct}/100${resto}`;
    }).join('|');
}

// Chiave che identifica il momento in cui un giocatore deve scegliere
function chiavePasso(stato) {
    return `${stato.set}:${(stato.scelte || []).length}`;
}

function latiCheDevonoScegliere(b) {
    return ['p1', 'p2'].filter(l => {
        const r = b[l].activeRequest;
        return r && !r.wait && !b.ended;
    });
}


// -----------------------------------------------------
// 4. REPLAY
// -----------------------------------------------------
// Il file del replay ha l'estetica del simulatore del sito: lo costruisce
// creaReplayHtml() di replay-sito.js (motore grafico di Showdown, schermo nostro).


// -----------------------------------------------------
// 5. CIFRATURA DELLE SCELTE IN ATTESA
// -----------------------------------------------------
// La scelta di chi ha già deciso resta cifrata finché l'avversario non sceglie.
function creaCifratura(segreto) {
    const chiave = crypto.createHash('sha256').update(String(segreto || '')).digest();
    return {
        cifra(testo) {
            const iv = crypto.randomBytes(12);
            const c = crypto.createCipheriv('aes-256-gcm', chiave, iv);
            const dati = Buffer.concat([c.update(testo, 'utf8'), c.final()]);
            return [iv, c.getAuthTag(), dati].map(x => x.toString('base64')).join('.');
        },
        decifra(pacchetto) {
            const [iv, tag, dati] = pacchetto.split('.').map(x => Buffer.from(x, 'base64'));
            const d = crypto.createDecipheriv('aes-256-gcm', chiave, iv);
            d.setAuthTag(tag);
            return Buffer.concat([d.update(dati), d.final()]).toString('utf8');
        }
    };
}


// -----------------------------------------------------
// 6. SERVIZIO
// -----------------------------------------------------
const PERCORSO_SFIDE = 'sfide/amichevoli';                    // le sfide amichevoli (una "stagione" che non è una stagione)
const idPartitaAmichevole = idSfida => `amichevole__${idSfida}`;
const DURATA_SFIDA = 24 * 3600 * 1000;                        // una sfida senza risposta scade dopo un giorno
const DURATA_DATI = 6 * 3600 * 1000;                          // sfide e partite finite restano 6 ore: il tempo di vedere l'esito
const MASSIMO_SFIDE_IN_ATTESA = 5;                            // per chi sfida
const SERIE_AMMESSE = [1, 3, 5, 7];                           // una partita sola, o al meglio dei 3, 5 o 7 set
const serieDi = n => (SERIE_AMMESSE.includes(Number(n)) ? Number(n) : 1);
const vittorieNecessarie = serie => Math.floor(serie / 2) + 1;

// db: database Admin; salvaReplay(percorso, html) -> url;
// registraRisultato(r) -> registraRisultatoMatch di risultati-match.js
// sito: indirizzo del sito, per gli avatar salvati con un percorso relativo
function creaServizio({ db, salvaReplay, registraRisultato, segreto, sito = '', ora = () => Date.now() }) {
    const { cifra, decifra } = creaCifratura(segreto);
    const leggi = async percorso => (await db.ref(percorso).once('value')).val();

    function latoDi(info, uid) {
        if (uid && info.p1 && uid === info.p1.uid) return 'p1';
        if (uid && info.p2 && uid === info.p2.uid) return 'p2';
        return null;
    }

    async function teamIscritti(info, lato) {
        const g = info[lato];
        const [iscritti, box] = await Promise.all([
            leggi(`seasons/${info.stagione}/teams_iscritti/${info.categoria}/${g.id}/datiTeams`),
            leggi(`players/${g.id}/teams`)
        ]);
        const dalBox = Object.values(box || {});
        return Object.values(iscritti || {}).map(t => {
            const nome = nomeTeam(t);
            const b = dalBox.find(x => nomeTeam(x).toLowerCase() === nome.toLowerCase());
            const sorgente = t && t.pokemon ? t : (b || {});
            const testoSalvato = (t && t.testoShowdown) || (b && b.testoShowdown) || '';
            return { nome, testo: testoShowdownDaTeam({ ...sorgente, testoShowdown: testoSalvato }, info.livello), eccezione: ControlloTeam.eccezioneMosse(b || t, info.categoria) };
        }).filter(t => t.nome && t.testo);
    }

    // --- apertura (crea la partita la prima volta) ---
    async function apriPartita(uid, parametri = {}) {
        if (parametri.amichevole) return apriAmichevole(uid, parametri.amichevole);
        const { stagione, showdown, match } = parametri;
        const valido = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(x);
        if (!valido(stagione) || !valido(showdown) || !['1', '2', '3'].includes(String(match))) {
            throw new ErroreUtente('Parametri della partita non validi');
        }
        const id = `${stagione}__${showdown}__m${match}`;
        let info = await leggi(`partite/${id}/info`);

        if (!info) {
            const sd = await leggi(`seasons/${stagione}/showdowns/${showdown}/info`);
            if (!sd) throw new ErroreUtente('Showdown non trovato');
            const [stag, regolamenti, utenti] = await Promise.all([
                leggi(`seasons/${stagione}/info`), leggi('regolamenti'), leggi('users')
            ]);
            const reg = trovaRegolamento(regolamenti, sd.categoria);
            if (!reg) throw new ErroreUtente(`Regolamento "${sd.categoria}" non trovato`);

            const uidDi = nome => Object.keys(utenti || {}).find(u =>
                String(utenti[u]?.name || '').toLowerCase().trim() === String(nome).toLowerCase().trim()) || '';
            const giocatore = nome => ({ nome, id: String(nome).toLowerCase().trim(), uid: uidDi(nome) });

            const nuovo = {
                stagione, showdown, match: Number(match),
                categoria: sd.categoria,
                formato: formatoSimulatore(reg),
                livello: livelloFormato(reg),
                bestOf: parseInt(stag?.best_of, 10) === 5 ? 5 : 3,
                data: sd.data || new Date(ora()).toISOString().slice(0, 10),
                p1: giocatore(sd.player1),
                p2: giocatore(sd.player2),
                creata: ora()
            };
            // formato Random (nelle stagioni come nelle amichevoli): nessun team da portare, a ogni set due team nuovi di Showdown
            if (FormatoRandom.eRandom(reg)) nuovo.random = true;
            // fantapokémon: il team non è del Box ma si compone subito prima del match, dal pool che il server dà a ognuno (fantaPartita)
            if (FantaPokemon.eFanta(reg)) nuovo.fanta = true;
            const campi = Palestra.campiDelRegolamento(reg);       // meteo, terreno o Trick Room fissi per tutta la partita (campoFisso del regolamento)
            if (campi.length) nuovo.campoFisso = campi;
            const esito = await db.ref(`partite/${id}/info`).transaction(cur => cur || nuovo);
            info = esito.snapshot.val();
            await db.ref(`partite/${id}/stato`).transaction(cur => cur || 'lobby');
        }

        const matchSalvato = await leggi(`seasons/${stagione}/showdowns/${showdown}/matches/match${match}`);
        return { id, lato: latoDi(info, uid), info, giaSalvato: !!(matchSalvato && matchSalvato.score) };
    }

    // --- scelta del team e "pronto" ---
    async function pronto(uid, parametri = {}) {
        const { id, team } = parametri;
        const info = await leggi(`partite/${id}/info`);
        if (!info) throw new ErroreUtente('Partita inesistente');
        const lato = latoDi(info, uid);
        if (!lato) throw new ErroreUtente('Non sei uno dei due giocatori di questo match');
        const statoPrima = await leggi(`partite/${id}/stato`);
        // nelle amichevoli con team cambiabili i team si scelgono anche tra un set e l'altro
        if (statoPrima !== 'lobby' && !(info.amichevole && statoPrima === 'tra_set')) throw new ErroreUtente('Il match è già iniziato');
        // un formato Random non ha team da iscrivere (li dà Showdown, nuovi a ogni set), un fantapokémon li compone il giocatore subito prima
        // del match; le amichevoli portano i team dal Box
        if (info.amichevole || info.random || info.fanta) return prontoLobby(parametri, info, lato, statoPrima);

        if (!team) {   // annulla il "pronto"
            await db.ref(`partite/${id}/pronti/${lato}`).set(false);
            return { ok: true };
        }

        const reg = trovaRegolamento(await leggi('regolamenti'), info.categoria);
        const scelto = (await teamIscritti(info, lato)).find(t => t.nome === team);
        if (!scelto) throw new ErroreUtente(`Il team "${team}" non è tra i tuoi iscritti in ${info.categoria}`);
        const problemi = await controllaTeam(scelto.testo, reg, scelto.eccezione);
        if (problemi.length) throw new ErroreUtente(`Team non conforme: ${problemi.join('; ')}`);

        await db.ref(`partiteServer/${id}/team/${lato}`).set({
            nome: scelto.nome,
            testo: scelto.testo,
            packed: PS.Teams.pack(importaTeam(scelto.testo))
        });
        await db.ref(`partite/${id}/pronti/${lato}`).set(true);

        const pronti = await leggi(`partite/${id}/pronti`) || {};
        if (pronti.p1 && pronti.p2) {
            const esito = await db.ref(`partite/${id}/stato`).transaction(cur =>
                cur === null ? null : (cur === 'lobby' ? 'in_corso' : undefined));
            if (esito.committed && esito.snapshot.val() === 'in_corso') {
                const t = await leggi(`partiteServer/${id}/team`);
                await db.ref(`partite/${id}/team`).set({ p1: t.p1.nome, p2: t.p2.nome });
                await avviaSet(id, info, 1);
            }
        }
        return { ok: true };
    }

    // --- avvio di un set ---
    async function avviaSet(id, info, n) {
        let teams;
        if (info.random) {
            // formato Random: a ogni set due team nuovi, composti da Showdown e tenuti solo sul server (nessuno li vede prima)
            teams = { p1: generaTeamRandom(info.formato), p2: generaTeamRandom(info.formato) };
            await db.ref(`partiteServer/${id}/team`).set({ p1: { packed: teams.p1 }, p2: { packed: teams.p2 } });
        } else {
            const t = await leggi(`partiteServer/${id}/team`);
            teams = { p1: t.p1.packed, p2: t.p2.packed };
        }
        const stato = {
            set: n,
            formato: info.formato,
            seed: PS.PRNG.generateSeed(),
            nomi: { p1: info.p1.nome, p2: info.p2.nome },
            scelte: [],
            righe: 0
        };
        if (Array.isArray(info.campoFisso) && info.campoFisso.length) stato.campoFisso = info.campoFisso;      // i campi fissi del formato valgono per ogni set
        const b = creaBattaglia(stato, teams);
        await pubblica(id, stato, b);
    }

    // --- scrive log pubblico e richieste private ---
    async function pubblica(id, stato, b) {
        const pubbliche = righePubbliche(b.log, b);
        const nuove = pubbliche.slice(stato.righe || 0);
        stato.righe = pubbliche.length;

        const agg = {};
        agg[`partiteServer/${id}/corrente`] = stato;
        agg[`partiteServer/${id}/inAttesa`] = null;
        agg[`partite/${id}/haScelto`] = null;
        agg[`partite/${id}/setCorrente`] = stato.set;
        if (nuove.length) {
            const chiave = db.ref(`partite/${id}/log/set${stato.set}`).push().key;
            agg[`partite/${id}/log/set${stato.set}/${chiave}`] = nuove.join('\n');
        }
        const passo = chiavePasso(stato);
        for (const lato of ['p1', 'p2']) {
            const r = b[lato].activeRequest;
            agg[`partite/${id}/privato/${lato}/richiesta`] = (r && !b.ended)
                ? { set: stato.set, passo, json: JSON.stringify(r) }
                : null;
        }
        await db.ref().update(agg);
    }

    // --- scelta di un giocatore ---
    async function inviaScelta(uid, { id, passo, scelta }) {
        const info = await leggi(`partite/${id}/info`);
        if (!info) throw new ErroreUtente('Partita inesistente');
        const lato = latoDi(info, uid);
        if (!lato) throw new ErroreUtente('Non sei uno dei due giocatori di questo match');
        if (typeof scelta !== 'string' || !scelta.trim() || scelta.length > 300) throw new ErroreUtente('Scelta non valida');

        const [stato, t] = await Promise.all([leggi(`partiteServer/${id}/corrente`), leggi(`partiteServer/${id}/team`)]);
        if (!stato) throw new ErroreUtente('Il match non è ancora iniziato');
        if (chiavePasso(stato) !== passo) throw new ErroreUtente('Questa richiesta è scaduta: la pagina si aggiorna da sola');

        const teams = { p1: t.p1.packed, p2: t.p2.packed };
        const b = creaBattaglia(stato, teams);
        if (!latiCheDevonoScegliere(b).includes(lato)) throw new ErroreUtente('Ora non devi scegliere nulla');

        // Si prova la scelta su una copia: così un errore torna subito al giocatore
        const errori = [];
        const prova = creaBattaglia(stato, teams, (tipo, dati) => {
            if (tipo === 'sideupdate') {
                const r = String(dati).split('\n').find(x => x.startsWith('|error|'));
                if (r) errori.push(r.slice(7));
            }
        });
        if (!prova.choose(lato, scelta)) throw new ErroreUtente(errori[0] || 'Scelta non valida');

        await db.ref(`partiteServer/${id}/inAttesa/${lato}`).set({ passo, scelta: cifra(scelta), n: ora() });
        await db.ref(`partite/${id}/haScelto/${lato}`).set(passo);   // solo "ha scelto", mai cosa
        await elabora(id, info, teams);
        return { ok: true };
    }

    // --- ritirare la propria scelta, finché l'avversario non ha scelto ---
    async function annullaScelta(uid, { id, passo }) {
        const info = await leggi(`partite/${id}/info`);
        if (!info) throw new ErroreUtente('Partita inesistente');
        const lato = latoDi(info, uid);
        if (!lato) throw new ErroreUtente('Non sei uno dei due giocatori di questo match');
        const stato = await leggi(`partiteServer/${id}/corrente`);
        if (!stato) throw new ErroreUtente('Il match non è ancora iniziato');
        if (chiavePasso(stato) !== passo) throw new ErroreUtente('Questa richiesta è scaduta: la pagina si aggiorna da sola');

        const esito = await ritiraScelta(db, id, lato, passo);
        if (esito === 'tardi') throw new ErroreUtente("Troppo tardi: l'avversario ha già scelto");
        if (esito === 'nessuna') throw new ErroreUtente('Non c\'è nessuna scelta da annullare');
        return { ok: true };
    }

    // --- quando tutti hanno scelto, il turno si gioca (una sola volta) ---
    async function elabora(id, info, teams) {
        const [stato, attesa] = await Promise.all([leggi(`partiteServer/${id}/corrente`), leggi(`partiteServer/${id}/inAttesa`)]);
        const b = creaBattaglia(stato, teams);
        const servono = latiCheDevonoScegliere(b);
        const passo = chiavePasso(stato);
        if (!servono.length || !servono.every(l => attesa && attesa[l] && attesa[l].passo === passo)) return;

        const nuove = servono.map(l => ({ l, s: decifra(attesa[l].scelta) }));
        const versione = (stato.scelte || []).length;

        const esito = await db.ref(`partiteServer/${id}/corrente`).transaction(cur => {
            if (cur === null) return null;
            if ((cur.scelte || []).length !== versione || cur.set !== stato.set) return;   // già giocato
            return { ...cur, scelte: [...(cur.scelte || []), ...nuove] };
        });
        if (!esito.committed || !esito.snapshot.val()) return;

        const nuovoStato = esito.snapshot.val();
        for (const { l, s } of nuove) b.choose(l, s);
        await pubblica(id, nuovoStato, b);
        if (b.ended) await fineSet(id, info, nuovoStato, b);
    }

    // Le monete di un set (monete.js): a chi ha giocato, una volta sola per set. Un errore qui non deve mai fermare la partita.
    async function premiaSetConcluso(id, info, stato, vincitore, ufficiale) {
        try {
            await monete.premiaSet({ db, uids: { p1: info.p1 && info.p1.uid, p2: info.p2 && info.p2.uid }, vincitore, ufficiale, id, set: stato.set });
        } catch (e) { console.error('Monete non accreditate', id, stato.set, e); }
    }

    // --- fine di un set ---
    async function fineSet(id, info, stato, b) {
        if (info.amichevole) return fineSetAmichevole(id, info, stato, b);
        const righe = righePubbliche(b.log, b);
        // chi vince lo dice il log già senza pareggi; se il log non basta, il motore
        const vincitore = EsitoSet.vincitoreDelLog(righe).lato
            || (b.winner === b.p1.name ? 'p1' : (b.winner === b.p2.name ? 'p2' : ''));

        // Statistiche del set (KO, ultimo rimasto...). Se qualcosa va storto il set si salva lo stesso.
        let stats = null;
        try {
            const portati = lato => b[lato].pokemon.filter(p => p.set && p.set.species).map(p => ({ specie: p.set.species, nome: p.set.name || '' }));
            // i soprannomi nell'ordine del team: con due Pokémon della stessa specie dicono quale dei due è sceso in campo
            const nomi = lato => (b[lato].team || []).map(s => s.name || s.species);
            stats = analizzaSet(righe, { portati: { p1: portati('p1'), p2: portati('p2') }, nomi: { p1: nomi('p1'), p2: nomi('p2') } });
        } catch (e) {
            console.error('Statistiche del set non calcolate', id, stato.set, e);
        }

        let url = '';
        try {
            // Colore e avatar come nel resto del sito: players/{id}/info
            const [anag1, anag2] = await Promise.all([
                leggi(`players/${info.p1.id}/info`).catch(() => null),
                leggi(`players/${info.p2.id}/info`).catch(() => null)
            ]);
            const giocatore = (g, anag) => ({ nome: g.nome, colore: anag?.color || '', avatar: anag?.avatar || '' });
            const html = creaReplayHtml({
                log: righe,
                p1: giocatore(info.p1, anag1),
                p2: giocatore(info.p2, anag2),
                etichetta: info.categoria,
                match: info.match,
                set: stato.set,
                sito
            });
            url = await salvaReplay(`replays/${info.showdown}/match${info.match}/set${stato.set}.html`, html);
        } catch (e) {
            console.error('Replay non salvato', id, stato.set, e);
        }
        const risultato = { vincitore, url, turni: b.turn };
        if (stats) risultato.stats = stats;
        await db.ref(`partite/${id}/risultati/set${stato.set}`).set(risultato);
        await premiaSetConcluso(id, info, stato, vincitore, true);

        if (stato.set < info.bestOf) await avviaSet(id, info, stato.set + 1);
        else await db.ref(`partite/${id}/stato`).set('da_salvare');
    }

    // --- salvataggio del match concluso (stessi dati dell'inserimento manuale) ---
    async function salvaPartita(id) {
        const esito = await db.ref(`partite/${id}/stato`).transaction(cur =>
            cur === null ? null : (cur === 'da_salvare' ? 'salvataggio' : undefined));
        if (!esito.committed || esito.snapshot.val() !== 'salvataggio') return;

        try {
            const [info, risultati, team] = await Promise.all([
                leggi(`partite/${id}/info`), leggi(`partite/${id}/risultati`), leggi(`partite/${id}/team`)
            ]);
            let s1 = 0, s2 = 0;
            const replays = {};
            const setStats = {};
            for (let n = 1; n <= info.bestOf; n++) {
                const r = (risultati || {})[`set${n}`] || {};
                let vincitore = r.vincitore;
                if (vincitore !== 'p1' && vincitore !== 'p2') {
                    // un set chiuso in pareggio prima di questa regola: il vincitore si ricava dal suo log
                    const blocchi = await leggi(`partite/${id}/log/set${n}`);
                    const righe = Object.values(blocchi || {}).join('\n').split('\n').filter(Boolean);
                    vincitore = EsitoSet.vincitoreDelLog(righe).lato;
                    if (vincitore && r.stats) r.stats.vincitore = vincitore;
                }
                if (vincitore === 'p1') s1++;
                if (vincitore === 'p2') s2++;
                replays[`set${n}`] = { url: r.url || '', vincitore: vincitore === 'p1' ? '1' : (vincitore === 'p2' ? '2' : '') };
                if (r.stats) setStats[`set${n}`] = r.stats;
            }
            await registraRisultato({
                stagione: info.stagione,
                showdownId: info.showdown,
                matchNum: info.match,
                player1: info.p1.nome,
                player2: info.p2.nome,
                // nei Random non ci sono team da registrare (e quindi niente statistiche di team e di Pokémon: contano il match e l'Elo)
                team1: (team && team.p1) || '',
                team2: (team && team.p2) || '',
                score: `${s1}-${s2}`,
                data: info.data,
                categoria: info.categoria,
                replays,
                setStats
            });
            await db.ref(`partite/${id}`).update({ stato: 'salvata', errore: null });
        } catch (e) {
            console.error('Salvataggio fallito', id, e);
            await db.ref(`partite/${id}`).update({ stato: 'errore_salvataggio', errore: String(e.message || e) });
        }
    }

    // =================================================
    // PARTITE AMICHEVOLI
    // =================================================
    // Una sfida amichevole non c'entra con le stagioni: niente punti, niente statistiche, niente replay, niente storico.
    // La sfida vive in sfide/amichevoli/{id}. Quando l'altro accetta nasce la partita partite/amichevole__{id}, con la stessa struttura
    // di quelle ufficiali (lobby, set, richieste private): la pagina di battaglia è la stessa. A fine partita non si salva nulla: i
    // dati restano poche ore (il tempo di vedere l'esito) e poi li cancella pulisciAmichevoli().
    //
    // Tre modi di sfidare:
    //   - un formato dell'elenco: ognuno gioca con un team del proprio Box fatto per quel formato;
    //   - un formato Random: nessun team da scegliere, ne dà uno Showdown a ognuno (nuovo a ogni set);
    //   - la modalità libera: ognuno sceglie un team qualunque del proprio Box, tutti i Pokémon a livello 50.
    // La serie è una partita sola o al meglio dei 3, 5, 7 set. In una serie i team possono essere fissi (si sceglie all'inizio e si tiene)
    // oppure cambiabili dopo ogni set (stato 'tra_set': si resta nello stesso formato, tranne in modalità libera, dove cambia anche
    // quello); nei Random i team cambiano sempre da soli. A fine partita (anche di una serie) ciascuno può offrire la rivincita: è una
    // sfida nuova, con lo stesso avversario e lo stesso formato, dove si sceglie di nuovo la serie e i team.
    async function chiSono(uid) {
        const nome = await leggi(`users/${uid}/name`);
        if (!nome) throw new ErroreUtente('Your profile has no name on the site');
        return { uid, nome, id: String(nome).toLowerCase().trim() };
    }

    async function giocatorePerNome(nome) {
        const cercato = String(nome || '').trim().toLowerCase();
        if (!cercato || cercato.length > 60) throw new ErroreUtente('Choose a trainer to challenge');
        const utenti = await leggi('users') || {};
        const uidTrovato = Object.keys(utenti).find(u => String(utenti[u]?.name || '').trim().toLowerCase() === cercato);
        if (!uidTrovato) throw new ErroreUtente(`Trainer "${String(nome).trim()}" not found`);
        const trovato = String(utenti[uidTrovato].name);
        return { uid: uidTrovato, nome: trovato, id: trovato.toLowerCase().trim() };
    }

    // I team del Box di un giocatore, con i loro problemi per questa partita:
    // [{ nome, categoria, testo, problemi }]. Per un formato dell'elenco solo i team fatti per quel formato (con i controlli di quel
    // formato); in modalità libera tutti, controllando solo che si leggano.
    async function teamUtilizzabili(idGiocatore, { libera, categoria }, regolamenti) {
        const box = Object.values(await leggi(`players/${idGiocatore}/teams`) || {}).filter(t => t);
        const risultato = [];
        for (const t of box) {
            const nome = nomeTeam(t);
            const cat = String(t.categoria || t.category || '').trim();
            const reg = trovaRegolamento(regolamenti, cat);
            const testo = testoShowdownDaTeam(t, reg ? livelloFormato(reg) : 100);
            if (!nome || !testo) continue;
            if (!libera) {
                if (cat.toLowerCase() !== String(categoria).toLowerCase()) continue;
                const regFormato = trovaRegolamento(regolamenti, categoria);
                risultato.push({ nome, categoria: cat, testo, problemi: regFormato ? await controllaTeam(testo, regFormato, ControlloTeam.eccezioneMosse(t, categoria)) : ['The format of this team no longer exists'] });
                continue;
            }
            let problemi = [];
            try {
                const sets = importaTeam(testo);
                const sconosciuti = sets.filter(x => !PS.Dex.species.get(x.species || x.name).exists);
                const mosseStrane = sets.flatMap(x => (x.moves || []).filter(m => !PS.Dex.moves.get(m).exists));
                if (!sets.length) problemi = ['The team is empty or unreadable'];
                else if (sets.length > 6) problemi = ['A team has at most 6 Pokémon'];
                else if (sconosciuti.length) problemi = [`Unknown Pokémon: ${sconosciuti.map(x => x.species || x.name).join(', ')}`];
                else if (mosseStrane.length) problemi = [`Unknown moves: ${mosseStrane.join(', ')}`];
            } catch (e) { problemi = ['The team is unreadable']; }
            risultato.push({ nome, categoria: cat, testo, problemi });
        }
        return risultato;
    }

    const eRandomSfida = reg => FormatoRandom.eRandom(reg);

    // La sfida cambia stato solo se è ancora in attesa (due risposte insieme: vince la prima)
    async function cambiaStatoSfida(id, nuovo) {
        const esito = await db.ref(`${PERCORSO_SFIDE}/${id}`).transaction(cur => {
            if (cur === null) return null;
            if (cur.stato !== 'in_attesa') return;
            return { ...cur, stato: nuovo, risposta: ora() };
        });
        if (!esito.committed) throw new ErroreUtente('This challenge was already answered');
        await segnaRivincita(esito.snapshot.val(), id, nuovo);
        return { ok: true };
    }

    // Una rivincita è una sfida nuova (stesso avversario e stesso formato) offerta a fine partita: la partita appena finita ne tiene lo
    // stato (partite/{id}/rivincita), perché i due che sono ancora lì lo vedano e rispondano senza uscire dalla pagina
    async function segnaRivincita(sfida, idSfida, stato, extra = {}) {
        if (!sfida || !sfida.rivincitaDi) return;
        const percorso = `partite/${idPartitaAmichevole(sfida.rivincitaDi)}/rivincita`;
        const attuale = await leggi(percorso);
        if (!attuale || attuale.sfida !== idSfida) return;      // la partita vecchia è già stata pulita, o c'è un'offerta più recente
        await db.ref(percorso).update({ stato, ...extra });
    }

    // Cancella le sfide e le partite amichevoli vecchie: nulla di una partita amichevole resta nel database
    async function pulisciAmichevoli() {
        const sfide = await leggi(PERCORSO_SFIDE) || {};
        const adesso = ora();
        const aggiornamento = {};
        for (const [k, sf] of Object.entries(sfide)) {
            if (!sf) { aggiornamento[`${PERCORSO_SFIDE}/${k}`] = null; continue; }
            const finita = ['conclusa', 'rifiutata', 'annullata', 'scaduta'].includes(sf.stato);
            const riferimento = sf.risposta || sf.creata || 0;
            const durata = finita ? DURATA_DATI : DURATA_SFIDA;
            if (adesso - riferimento <= durata) continue;
            aggiornamento[`${PERCORSO_SFIDE}/${k}`] = null;
            aggiornamento[`partite/${idPartitaAmichevole(k)}`] = null;
            aggiornamento[`partiteServer/${idPartitaAmichevole(k)}`] = null;
        }
        if (Object.keys(aggiornamento).length) await db.ref().update(aggiornamento);
    }

    // --- lanciare una sfida ---
    // { a: nome dell'avversario, tipo: 'formato' | 'libera', categoria (formato), stile ('singles' | 'doubles', libera),
    //   bestOf (1, 3, 5 o 7), cambioTeam (si può cambiare team dopo ogni set della serie; nei Random i team cambiano sempre da soli),
    //   rivincita: id della sfida appena conclusa (a fine partita: stesso avversario e stesso formato, serie nuova) }
    async function sfidaAmichevole(uid, { a, tipo, categoria, stile, bestOf, cambioTeam, rivincita } = {}) {
        await pulisciAmichevoli().catch(e => console.error('Pulizia amichevoli', e));
        const io = await chiSono(uid);

        // una rivincita ripete avversario e formato della partita appena finita: chi la offre sceglie solo la serie
        let precedente = null;
        if (rivincita !== undefined && rivincita !== null && rivincita !== '') {
            if (typeof rivincita !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(rivincita)) throw new ErroreUtente('Invalid challenge');
            const p = await leggi(`${PERCORSO_SFIDE}/${rivincita}`);
            if (!p) throw new ErroreUtente('This friendly match is no longer available');
            if (p.daUid !== uid && p.aUid !== uid) throw new ErroreUtente('This friendly match is not yours');
            if (p.stato !== 'conclusa') throw new ErroreUtente('This friendly match is not over yet');
            precedente = { ...p, id: rivincita };
            a = p.daUid === uid ? p.a : p.da;
            tipo = p.tipo;
            categoria = p.libera ? undefined : p.categoria;
            stile = p.stile;
        }

        const lui = await giocatorePerNome(a);
        if (lui.uid === uid || lui.id === io.id) throw new ErroreUtente("You can't challenge yourself");
        if (tipo !== 'formato' && tipo !== 'libera') throw new ErroreUtente('Pick a format, or the free mode');
        const serie = serieDi(bestOf);

        const regolamenti = await leggi('regolamenti') || {};
        let reg = null;
        if (tipo === 'formato') {
            reg = trovaRegolamento(regolamenti, categoria);
            if (!reg) throw new ErroreUtente(`Format "${String(categoria || '')}" not found`);
        }
        const random = !!reg && eRandomSfida(reg);
        const fanta = !!reg && FantaPokemon.eFanta(reg);

        // chi sfida deve poter giocare: almeno un team utilizzabile (non nei Random, dove i team li dà Showdown, né nei fantapokémon, dove si compongono prima del match)
        if (!random && !fanta) {
            const miei = await teamUtilizzabili(io.id, { libera: tipo === 'libera', categoria: reg && reg.categoria }, regolamenti);
            if (!miei.some(t => !t.problemi.length)) {
                throw new ErroreUtente(tipo === 'libera'
                    ? 'You have no usable team in your Box'
                    : `You have no usable team for ${reg.categoria}: build one in the Box first`);
            }
        }

        const sfide = await leggi(PERCORSO_SFIDE) || {};
        const attive = Object.entries(sfide).filter(([, x]) => x && x.stato === 'in_attesa');
        const traNoi = attive.filter(([, x]) => (x.daUid === uid && x.aUid === lui.uid) || (x.daUid === lui.uid && x.aUid === uid));
        if (traNoi.length) {
            // se l'altro ha offerto la rivincita nello stesso momento, offrirla a propria volta vuol dire accettare la sua
            const sua = precedente && traNoi.find(([, x]) => x.daUid === lui.uid && x.rivincitaDi === precedente.id);
            if (sua) {
                const r = await rispondiAmichevole(uid, { id: sua[0], risposta: 'accetta' });
                return { ...r, accettata: true };
            }
            throw new ErroreUtente(`There is already a pending friendly challenge between you and ${lui.nome}`);
        }
        if (attive.filter(([, x]) => x.daUid === uid).length >= MASSIMO_SFIDE_IN_ATTESA) {
            throw new ErroreUtente('You have too many friendly challenges waiting for an answer');
        }

        const id = db.ref(PERCORSO_SFIDE).push().key;
        const sfida = {
            da: io.nome, daId: io.id, daUid: uid,
            a: lui.nome, aId: lui.id, aUid: lui.uid,
            tipo, libera: tipo === 'libera', random, ...(fanta ? { fanta: true } : {}),
            categoria: tipo === 'libera' ? 'Free battle' : reg.categoria,
            stile: tipo === 'libera' && stile === 'doubles' ? 'doubles' : 'singles',
            bestOf: serie,
            // team cambiabili tra un set e l'altro: ha senso solo in una serie, e non nei Random (lì cambiano comunque a ogni set) né nei fantapokémon (il fantateam vale per tutto il match)
            cambioTeam: serie > 1 && !random && !fanta && cambioTeam === true,
            stato: 'in_attesa',
            creata: ora()
        };
        if (precedente) sfida.rivincitaDi = precedente.id;
        await db.ref(`${PERCORSO_SFIDE}/${id}`).set(sfida);
        if (precedente) {
            // la partita appena finita ricorda l'offerta: chi è ancora lì la vede e risponde senza uscire dalla pagina
            const percorso = `partite/${idPartitaAmichevole(precedente.id)}/rivincita`;
            if (await leggi(`partite/${idPartitaAmichevole(precedente.id)}/info`)) {
                await db.ref(percorso).set({ sfida: id, daUid: uid, da: io.nome, bestOf: serie, cambioTeam: sfida.cambioTeam, stato: 'in_attesa', creata: ora() });
            }
        }
        return { ok: true, id };
    }

    // --- rispondere: 'accetta' | 'rifiuta' (chi è sfidato) o 'ritira' (chi ha sfidato) ---
    async function rispondiAmichevole(uid, { id, risposta } = {}) {
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new ErroreUtente('Invalid challenge');
        const sf = await leggi(`${PERCORSO_SFIDE}/${id}`);
        if (!sf) throw new ErroreUtente('This challenge no longer exists');

        if (risposta === 'ritira') {
            if (sf.daUid !== uid) throw new ErroreUtente('Only who sent the challenge can withdraw it');
            return cambiaStatoSfida(id, 'annullata');
        }
        if (risposta === 'chiudi') {
            // un'amichevole accettata e non finita (per sbaglio, o abbandonata): una delle due persone la chiude, e per tutte e due è finita
            if (sf.daUid !== uid && sf.aUid !== uid) throw new ErroreUtente('This challenge is not yours');
            const idP = sf.partita || idPartitaAmichevole(id);
            const esito = await db.ref(`${PERCORSO_SFIDE}/${id}`).transaction(cur => {
                if (cur === null) return null;
                if (cur.stato !== 'accettata') return;
                return { ...cur, stato: 'annullata', risposta: ora() };
            });
            if (!esito.committed) throw new ErroreUtente('Only a friendly match in progress can be closed');
            await db.ref(`partite/${idP}/stato`).set('conclusa');
            await db.ref(`partite/${idP}/annullata`).set(true);
            await db.ref(`partiteServer/${idP}`).remove();
            return { ok: true };
        }
        if (sf.aUid !== uid) throw new ErroreUtente('This challenge is not for you');
        if (risposta === 'rifiuta') return cambiaStatoSfida(id, 'rifiutata');
        if (risposta !== 'accetta') throw new ErroreUtente('Unknown answer');

        if (sf.stato === 'accettata' && sf.partita) return { ok: true, partita: sf.partita, id };      // già accettata: si riapre
        if (sf.stato !== 'in_attesa') throw new ErroreUtente('This challenge is no longer available');
        if (ora() - (sf.creata || 0) > DURATA_SFIDA) {
            await cambiaStatoSfida(id, 'scaduta').catch(() => {});
            throw new ErroreUtente('This challenge has expired');
        }

        const regolamenti = await leggi('regolamenti') || {};
        const reg = sf.libera ? null : trovaRegolamento(regolamenti, sf.categoria);
        if (!sf.libera && !reg) throw new ErroreUtente(`The format "${sf.categoria}" no longer exists`);
        // chi accetta deve poter giocare (nei Random i team li dà Showdown, nei fantapokémon si compongono prima del match)
        if (!sf.random && !sf.fanta) {
            const miei = await teamUtilizzabili(sf.aId, { libera: !!sf.libera, categoria: sf.categoria }, regolamenti);
            if (!miei.some(t => !t.problemi.length)) {
                throw new ErroreUtente(sf.libera
                    ? 'You have no usable team in your Box'
                    : `You have no usable team for ${sf.categoria}: build one in the Box first`);
            }
        }

        const idPartita = idPartitaAmichevole(id);
        const esito = await db.ref(`${PERCORSO_SFIDE}/${id}`).transaction(cur => {
            if (cur === null) return null;
            if (cur.stato !== 'in_attesa') return;
            return { ...cur, stato: 'accettata', risposta: ora(), partita: idPartita };
        });
        if (!esito.committed) throw new ErroreUtente('This challenge was already answered');

        const adesso = new Date(ora());
        const info = {
            amichevole: true, sfida: id,
            categoria: sf.categoria,
            libera: !!sf.libera, random: !!sf.random, ...(sf.fanta ? { fanta: true } : {}),
            stile: sf.stile || 'singles',
            // in modalità libera la generazione si sa solo quando i due hanno scelto il team: finché non si sa, quella di oggi
            formato: sf.libera ? formatoLibero(9, sf.stile === 'doubles') : formatoSimulatore(reg),
            livello: sf.libera ? LIVELLO_LIBERO : livelloFormato(reg),
            bestOf: serieDi(sf.bestOf),
            cambioTeam: !!sf.cambioTeam && !sf.random && !sf.fanta,       // si sceglie il team anche tra un set e l'altro
            ...(reg && Palestra.campiDelRegolamento(reg).length ? { campoFisso: Palestra.campiDelRegolamento(reg) } : {}),
            match: 1,
            data: `${adesso.getFullYear()}-${String(adesso.getMonth() + 1).padStart(2, '0')}-${String(adesso.getDate()).padStart(2, '0')}`,
            p1: { nome: sf.da, id: sf.daId, uid: sf.daUid },
            p2: { nome: sf.a, id: sf.aId, uid: sf.aUid },
            creata: ora()
        };
        await db.ref(`partite/${idPartita}/info`).set(info);
        await db.ref(`partite/${idPartita}/stato`).set('lobby');
        await segnaRivincita(sf, id, 'accettata', { partita: idPartita });
        return { ok: true, partita: idPartita, id };
    }

    // --- aprire la partita amichevole (di chi gioca, o di chi guarda) ---
    async function apriAmichevole(uid, idSfida) {
        if (typeof idSfida !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(idSfida)) throw new ErroreUtente('Invalid challenge');
        const sf = await leggi(`${PERCORSO_SFIDE}/${idSfida}`);
        if (!sf || !sf.partita) throw new ErroreUtente('This friendly match is not available (not accepted yet, or too old)');
        const info = await leggi(`partite/${sf.partita}/info`);
        if (!info) throw new ErroreUtente('This friendly match is no longer available');
        return { id: sf.partita, lato: latoDi(info, uid), info, giaSalvato: false };
    }

    // --- team scelto e "pronto" (amichevoli, e Random delle stagioni) ---
    // parametri: { id, team } (nome del team del Box), oppure { id, pronto } nei Random (nessun team da scegliere: li dà Showdown).
    // Nelle amichevoli con team cambiabili si torna qui anche tra un set e l'altro (statoPrima = 'tra_set'): quando i due sono pronti
    // parte il set successivo, con i team che hanno scelto (anche gli stessi).
    async function prontoLobby(parametri, info, lato, statoPrima = 'lobby') {
        const { id, team } = parametri;
        // nei Random e nei fantapokémon non si sceglie un team del Box: basta dire "pronto" (nel fanta il team lo ha già confermato fantaPartita)
        const vuolePartire = (info.random || info.fanta) ? parametri.pronto !== false : !!team;
        if (!vuolePartire) {
            await db.ref(`partite/${id}/pronti/${lato}`).set(false);
            if (info.fanta) await riprendiTimerFanta(info, lato);
            return { ok: true };
        }

        const regolamenti = await leggi('regolamenti') || {};
        if (info.fanta) {
            const mio = await leggi(`partiteServer/${id}/team/${lato}`);
            if (!mio || !mio.packed) throw new ErroreUtente('Build your fantateam first');
        } else if (!info.random) {
            const mioId = info[lato].id;
            const usabili = await teamUtilizzabili(mioId, { libera: !!info.libera, categoria: info.categoria }, regolamenti);
            const scelto = usabili.find(t => t.nome === team);
            if (!scelto) throw new ErroreUtente(`"${team}" is not one of your ${info.libera ? '' : info.categoria + ' '}teams`);
            if (scelto.problemi.length) throw new ErroreUtente(`This team can't be used: ${scelto.problemi.join('; ')}`);
            const sets = importaTeam(scelto.testo);
            if (info.libera) sets.forEach(x => { x.level = LIVELLO_LIBERO; });
            await db.ref(`partiteServer/${id}/team/${lato}`).set({ nome: scelto.nome, categoria: scelto.categoria, packed: PS.Teams.pack(sets) });
        }
        await db.ref(`partite/${id}/pronti/${lato}`).set(true);

        const pronti = await leggi(`partite/${id}/pronti`) || {};
        if (!(pronti.p1 && pronti.p2)) return { ok: true };
        const esito = await db.ref(`partite/${id}/stato`).transaction(cur =>
            cur === null ? null : (cur === statoPrima ? 'in_corso' : undefined));
        if (!esito.committed || esito.snapshot.val() !== 'in_corso') return { ok: true };

        const t = await leggi(`partiteServer/${id}/team`) || {};
        let partita = info;
        if (info.libera) {
            // la generazione è la più recente tra i due team (quella del formato per cui sono stati fatti): se i team cambiano
            // tra un set e l'altro può cambiare anche lei
            const gen = Math.max(...['p1', 'p2'].map(l => {
                const r = trovaRegolamento(regolamenti, t[l] && t[l].categoria);
                return r ? generazioneFormato(r) : 9;
            }));
            partita = { ...info, formato: formatoLibero(gen, info.stile === 'doubles') };
            await db.ref(`partite/${id}/info/formato`).set(partita.formato);
        }
        // nei Random e nei fantapokémon non ci sono team del Box: niente nomi, e quindi niente statistiche di team (contano il match e l'Elo)
        if (!info.random && !info.fanta) await db.ref(`partite/${id}/team`).set({ p1: t.p1.nome, p2: t.p2.nome });
        if (info.fanta) await segnaFantaGiocata(info);
        const set = statoPrima === 'tra_set' ? (Number(await leggi(`partite/${id}/setProssimo`)) || 1) : 1;
        await avviaSet(id, partita, set);
        return { ok: true };
    }

    // =================================================
    // FANTAPOKÉMON
    // =================================================
    // Il fantateam non si fa nel Team Builder: si compone subito prima del match, con i crediti del formato, scegliendo dal pool che il server dà a
    // ogni allenatore (Pokémon del Random Battle del formato, divisi in fasce di prezzo in base alla forza). Il pool e il team stanno sul server, nel
    // nodo chiuso fantaSquadre/{uid}/{formato} (o {formato}__amichevole) = { firma, seme, config, soglie, tema, voci, scelti, giocata }: non si vedono dal sito (solo da qui,
    // per mezzo di fantaPartita) e non sono nei team del Box. Il team vale per un match (tutti i suoi set): quando il match inizia `giocata` diventa
    // vero e al match successivo chi lo ha giocato lo tiene oppure ne chiede un altro (nuovo pool: perde quello vecchio). Finché non l'ha giocato non
    // si può chiedere un pool nuovo (si può solo cambiare la scelta dallo stesso pool), così non si "pesca" finché non esce il pool giusto.
    // In partita il team è come tutti gli altri (impacchettato in partiteServer/{id}/team/{lato}), ma senza nome: come nei Random, il match conta per
    // l'allenatore e per l'Elo, non per team e Pokémon.
    // (le amichevoli hanno il loro fantateam, a parte: allenarsi con un amico non cambia quello delle stagioni, e non serve a ripescare un pool migliore)
    const percorsoFanta = (uid, info) => `fantaSquadre/${uid}/${FantaPokemon.chiaveFormato(info.categoria)}${info.amichevole ? '__amichevole' : ''}`;

    // Come lo vede chi sta componendo il team
    function descriviFanta(stato, timer) {
        const c = stato.config;
        const scelti = Array.isArray(stato.scelti) ? stato.scelti : [];
        const esito = FantaPokemon.validaScelta(stato.voci, scelti, c);
        const fase = stato.giocata && scelti.length ? 'scelta' : 'costruzione';     // 'scelta' = tenere il fantateam o chiederne un altro
        const risposta = {
            ok: true,
            fase,
            crediti: c.crediti, squadra: c.squadra,
            fasce: c.fasce.map(f => ({ prezzo: f.prezzo, quota: f.quota })),
            tema: stato.tema || [],
            voci: fantaSimulatore.vista(stato.voci),
            scelti, spesa: esito.spesa, valida: esito.ok
        };
        // il timer (della costruzione, o della scelta tra tenere il fantateam e cambiarlo): i millisecondi che restano (contati dal server, così l'orologio di chi gioca non conta); a zero il client chiede "scadenza"
        if (timer && timer.attivo && stato.inizio) {
            risposta.timer = { minuti: timer.minuti, restano: Math.max(0, stato.inizio + timer.minuti * 60000 - ora()) };
        }
        return risposta;
    }

    // Un pool nuovo per questo allenatore (dal nome dipendono le regole "iniziale del nome")
    async function nuovoStatoFanta(reg, info, lato) {
        const config = FantaPokemon.configDi(reg);
        const seme = crypto.randomBytes(8).toString('hex');
        let pool;
        try { pool = fantaSimulatore.creaPool({ reg, nome: info[lato].nome, seme }); }
        catch (e) { throw new ErroreUtente(`This format can't build a pool right now: ${e.message}`); }
        return {
            categoria: info.categoria, firma: firmaFanta(reg), seme, creato: ora(),
            config: { crediti: config.crediti, squadra: config.squadra, fasce: config.fasce },
            soglie: pool.soglie.filter(Number.isFinite), tema: pool.tema, voci: pool.voci,
            scelti: null, giocata: false
        };
    }

    // Chi annulla il "Ready" riprende il timer da dove si era fermato (quando ha detto Ready), con almeno 15 secondi: senza, il tempo passato ad aspettare l'avversario
    // lo farebbe scadere subito e il fantateam si confermerebbe da solo di nuovo
    async function riprendiTimerFanta(info, lato) {
        const uid = info[lato] && info[lato].uid;
        if (!uid) return;
        const reg = trovaRegolamento(await leggi('regolamenti'), info.categoria);
        const timer = reg && FantaPokemon.eFanta(reg) ? FantaPokemon.configDi(reg).timer : null;
        if (!timer || !timer.attivo) return;
        const percorso = percorsoFanta(uid, info);
        const stato = await leggi(percorso);
        if (!stato || !stato.inizio || !stato.prontoDa) return;
        const durata = timer.minuti * 60000;
        const passato = Math.min(Math.max(0, stato.prontoDa - stato.inizio), durata - 15000);
        await db.ref(`${percorso}/inizio`).set(ora() - passato);
        await db.ref(`${percorso}/prontoDa`).remove();
    }

    // Il match inizia: i due fantateam hanno "giocato" (al prossimo match si tengono o si cambiano)
    async function segnaFantaGiocata(info) {
        for (const lato of ['p1', 'p2']) {
            const uid = info[lato] && info[lato].uid;
            if (!uid) continue;
            await db.ref(`${percorsoFanta(uid, info)}/giocata`).set(true);
            await db.ref(`${percorsoFanta(uid, info)}/inizio`).remove();       // il timer del prossimo match (tieni/cambia) riparte da capo
        }
    }

    // parametri: { id, azione }
    //   'stato' (o niente): il pool, il team scelto e i crediti (se è la prima volta, il pool nasce adesso)
    //   'conferma' + scelti: si controlla il team (quanti, crediti, solo Pokémon del pool) e si dice "pronto"
    //   'tieni': si tiene il fantateam del match precedente (tutto controllato di nuovo) e si dice "pronto"
    //   'nuova': si butta il fantateam che ha già giocato e si riceve un pool nuovo
    async function fantaPartita(uid, parametri = {}) {
        let { azione } = parametri;
        const { id } = parametri;
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new ErroreUtente('Invalid match');
        const info = await leggi(`partite/${id}/info`);
        if (!info) throw new ErroreUtente('Partita inesistente');
        if (!info.fanta) throw new ErroreUtente('This match is not a fantapokémon');
        const lato = latoDi(info, uid);
        if (!lato) throw new ErroreUtente('Non sei uno dei due giocatori di questo match');
        if ((await leggi(`partite/${id}/stato`)) !== 'lobby') throw new ErroreUtente('Il match è già iniziato');
        const reg = trovaRegolamento(await leggi('regolamenti'), info.categoria);
        if (!reg || !FantaPokemon.eFanta(reg)) throw new ErroreUtente(`The format "${info.categoria}" is no longer a fantapokémon`);

        const percorso = percorsoFanta(uid, info);
        let stato = await leggi(percorso);
        let inizioPrima = 0;
        const valido = !!stato && stato.firma === firmaFanta(reg) && Array.isArray(stato.voci) && stato.voci.length;
        if (azione === 'nuova') {
            if (valido && !stato.giocata) throw new ErroreUtente('You can ask for a new pool only after playing a match with your fantateam: until then, change your picks from the same pool');
            // il timer è uno solo, dalla scelta tieni/cambia: chiedere un pool nuovo non lo riporta a zero
            inizioPrima = stato && stato.inizio;
            stato = null;
        }
        if (!valido || !stato) {
            stato = await nuovoStatoFanta(reg, info, lato);
            if (inizioPrima) stato.inizio = inizioPrima;
            await db.ref(percorso).set(stato);
            // un pool nuovo non ha team: se c'era un "pronto" di prima, non vale più
            await db.ref(`partite/${id}/pronti/${lato}`).set(false);
        }

        // il timer parte la prima volta che il giocatore vede il suo pool, o la scelta tra tenere il fantateam e cambiarlo (dopo un match): ricaricare la pagina non
        // lo rimette a zero, e nemmeno chiedere un pool nuovo (parte con il match: segnaFantaGiocata lo azzera)
        const timer = FantaPokemon.configDi(reg).timer;
        const inCostruzione = !(stato.giocata && Array.isArray(stato.scelti) && stato.scelti.length);
        if (timer.attivo && !stato.inizio) {
            stato = { ...stato, inizio: ora() };
            await db.ref(`${percorso}/inizio`).set(stato.inizio);
        }

        if (azione === 'scadenza') {
            // il tempo è finito: si completa il fantateam che il giocatore stava componendo (a caso, cercando di finire i crediti) e vale come "Ready";
            // se doveva scegliere tra tenere il fantateam e cambiarlo, si tiene
            if (!timer.attivo) throw new ErroreUtente('This format has no timer running');
            if (stato.inizio + timer.minuti * 60000 - ora() > 3000) throw new ErroreUtente('The time is not over yet');
            if (!inCostruzione) azione = 'tieni';
            const parziali = Array.isArray(parametri.scelti) ? parametri.scelti.slice(0, 12).map(String) : [];
            if (inCostruzione) {
                const completo = FantaPokemon.squadraCasuale(stato.voci, stato.config, crypto.randomBytes(8).toString('hex'), parziali);
                if (!completo.length) throw new ErroreUtente('No fantateam could be completed');
                parametri = { ...parametri, scelti: completo };
            }
        }

        if (azione === 'conferma' || azione === 'tieni' || azione === 'scadenza') {
            if (timer.attivo && stato.inizio) await db.ref(`${percorso}/prontoDa`).set(ora());       // il timer si ferma finché è pronto
            const haTeam = Array.isArray(stato.scelti) && stato.scelti.length > 0;
            if (azione === 'tieni' && !haTeam) throw new ErroreUtente('You have no fantateam to keep: build one');
            if (azione !== 'tieni' && stato.giocata && haTeam) throw new ErroreUtente('You already have a fantateam: keep it or ask for a new one');
            const scelti = azione === 'tieni' ? stato.scelti : (Array.isArray(parametri.scelti) ? parametri.scelti.slice(0, 12).map(String) : []);
            const esito = FantaPokemon.validaScelta(stato.voci, scelti, stato.config);
            if (!esito.ok) throw new ErroreUtente(esito.errori[0]);
            await db.ref(`partiteServer/${id}/team/${lato}`).set({ nome: '', packed: fantaSimulatore.impacchetta(stato.voci, scelti) });
            await db.ref(`${percorso}/scelti`).set(scelti);
            stato = { ...stato, scelti };
            await prontoLobby({ id, pronto: true }, info, lato);
        } else if (azione !== undefined && azione !== 'stato' && azione !== 'nuova') {
            throw new ErroreUtente('Unknown action');
        }
        return descriviFanta(stato, timer);
    }

    // --- fine di un set di una partita amichevole: si decide se continuare, e non si salva nulla ---
    async function fineSetAmichevole(id, info, stato, b) {
        const righe = righePubbliche(b.log, b);
        const vincitore = EsitoSet.vincitoreDelLog(righe).lato
            || (b.winner === b.p1.name ? 'p1' : (b.winner === b.p2.name ? 'p2' : ''));
        await db.ref(`partite/${id}/risultati/set${stato.set}`).set({ vincitore, turni: b.turn });
        await premiaSetConcluso(id, info, stato, vincitore, false);

        const risultati = await leggi(`partite/${id}/risultati`) || {};
        const vinti = { p1: 0, p2: 0 };
        for (const r of Object.values(risultati)) if (r && vinti[r.vincitore] !== undefined) vinti[r.vincitore]++;
        const servono = vittorieNecessarie(info.bestOf);
        const finita = vinti.p1 >= servono || vinti.p2 >= servono || stato.set >= info.bestOf;
        if (!finita) {
            if (info.cambioTeam && !info.random) {
                // team cambiabili: prima del set successivo ognuno sceglie il suo (può tenere lo stesso) e preme "pronto"
                await db.ref().update({
                    [`partite/${id}/stato`]: 'tra_set',
                    [`partite/${id}/pronti`]: null,
                    [`partite/${id}/setProssimo`]: stato.set + 1
                });
                return;
            }
            return avviaSet(id, info, stato.set + 1);
        }

        await db.ref(`partite/${id}/stato`).set('conclusa');
        if (info.sfida) await db.ref(`${PERCORSO_SFIDE}/${info.sfida}`).update({ stato: 'conclusa', risposta: ora() });
        // i team e le scelte restano sul server solo finché servono
        await db.ref(`partiteServer/${id}`).remove();
    }

    return { apriPartita, pronto, inviaScelta, annullaScelta, salvaPartita, fantaPartita, sfidaAmichevole, rispondiAmichevole, pulisciAmichevoli };
}

module.exports = {
    creaServizio, ErroreUtente,
    // esportate per i test
    formatoSimulatore, formatoLibero, livelloFormato, controllaTeam, importaTeam, righePubbliche, creaReplayHtml, creaCifratura, EsitoSet,
    generaTeamRandom
};
