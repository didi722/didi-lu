// =====================================================
// RISULTATI MATCH — logica condivisa
// Usata da matches.html (inserimento manuale) e, in futuro,
// da battle.html (battaglie giocate sul sito).
// Nessun riferimento al DOM, nessun alert: solo dati e Firebase.
// Richiede che la variabile globale `db` sia già definita
// nella pagina che carica questo file.
// =====================================================


// Le CUP (info.tipo === 'cup') non fanno statistica: né allenatore, né team, né Pokémon, né Elo, né serie. Danno solo un trofeo.
// È la stessa regola di tipo-stagione.js (TipoStagione.faStatistica): qui è scritta per intero perché questo file gira anche nelle Cloud
// Functions, senza gli altri moduli del sito (un test controlla che le due regole dicano la stessa cosa).
const eUnaCup = info => String((info && info.tipo) || '').toLowerCase().trim() === 'cup';
const eRandomStagione = info => String((info && info.tipo) || '').toLowerCase().trim() === 'random';


// Punti classifica in base ai set vinti.
// NB: si giocano sempre tutti i set (3 o 5).
function calcolaPuntiMatch(setVinti, isBO3) {
    if (isBO3) {
        if (setVinti >= 2) return 2;
        if (setVinti === 1) return 1;
        return 0;
    }
    if (setVinti === 5) return 3;
    if (setVinti >= 3) return 2;
    if (setVinti === 2) return 1;
    return 0;
}


/**
 * Salva un match e aggiorna tutto ciò che ne dipende:
 * Elo, vincitore dello showdown, chiusura stagione, statistiche.
 *
 * r = {
 *   stagione, showdownId, matchNum,
 *   player1, player2,          // nomi come nello showdown, es. "Didi"
 *   team1, team2,              // nomi dei team
 *   score,                     // es. "3-2" oppure "2-1"
 *   data, categoria,
 *   replays,                   // { set1: { url, vincitore: "1"|"2" }, ... }
 *   setStats                   // (facoltativo) { set1: <analizzaSet() di statistiche-set.js>, ... }
 *                              // dei set giocati sul sito; se manca si tengono quelli già salvati.
 *                              // Si salvano in un nodo a parte: setStats/{stagione}/{showdown}/match{N} (dentro il match pesavano l'84% di una stagione e ogni
 *                              // pagina che leggeva una stagione le scaricava); se quel nodo non si può scrivere (regole del database non ancora aggiornate) si
 *                              // ripiega sul posto di prima, dentro al match
 * }
 *
 * Restituisce { stagioneChiusa, vincitoreStagione, totalDays }
 * così la pagina che chiama decide come mostrarlo.
 */
/** Dopo una scrittura che cambia ciò che mostrano le pagine di statistica: svuota la cache condivisa tra le pagine (db-leggero.js). Sul server non c'è e non fa niente. */
function svuotaCachePagine() {
    try { if (typeof DbLeggero !== 'undefined' && DbLeggero && DbLeggero.svuotaCache) DbLeggero.svuotaCache(); } catch (e) { /* senza cache non c'è niente da svuotare */ }
}

async function registraRisultatoMatch(r) {
    const { stagione, showdownId, matchNum } = r;
    const pathShowdown = `seasons/${stagione}/showdowns/${showdownId}`;
    const pathMatch = `${pathShowdown}/matches/match${matchNum}`;
    const pathSetStats = `setStats/${stagione}/${showdownId}/match${matchNum}`;

    // --- 1. PUNTEGGIO, VINCITORE E PUNTI ---
    const [s1, s2] = r.score.split('-').map(v => parseInt(v) || 0);
    const p1Id = r.player1.toLowerCase().trim();
    const p2Id = r.player2.toLowerCase().trim();
    const winnerId = s1 > s2 ? p1Id : p2Id;
    const isBO3 = (s1 + s2) <= 3;

    const p1points = calcolaPuntiMatch(s1, isBO3);
    const p2points = calcolaPuntiMatch(s2, isBO3);

    // --- 2. ELO ---
    // Non si calcola qui: l'Elo di un match dipende da tutti quelli che lo precedono, quindi dopo il salvataggio si rifà tutto in
    // ordine cronologico (ricalcolaEloGiocatori, più sotto), che scrive anche i delta nel match.
    const matchEsistente = (await db.ref(pathMatch).once('value')).val();

    // --- 3. SALVATAGGIO MATCH ---
    const datiMatch = {
        player1: r.player1,
        player1Id: p1Id,
        player2: r.player2,
        player2Id: p2Id,
        winnerId: winnerId,
        team1: r.team1,
        team2: r.team2,
        score: r.score,
        p1score: s1,
        p2score: s2,
        p1points: p1points,
        p2points: p2points,
        data: r.data,
        categoria: r.categoria,
        replays: r.replays || {},
        lastEdit: new Date().toISOString(),
        showdownId: showdownId
    };
    // L'Elo del match (prima e variazione) resta finché non viene ricalcolato più sotto
    if (matchEsistente && matchEsistente.p1DeltaElo !== undefined) {
        for (const k of ['p1EloAtMatch', 'p2EloAtMatch', 'p1DeltaElo', 'p2DeltaElo']) datiMatch[k] = matchEsistente[k];
    }

    // Statistiche per set (KO, ultimo rimasto...): le calcola il server a fine set.
    // Una modifica fatta a mano non le ha: in quel caso restano quelle già salvate (nel nodo a parte o, se non sono ancora state spostate, dentro al match).
    let setStats = (r.setStats && Object.keys(r.setStats).length) ? r.setStats : null;
    if (!setStats) {
        let salvate = null;
        try { salvate = (await db.ref(pathSetStats).once('value')).val(); } catch (e) { /* non leggibile: restano quelle dentro al match, se ci sono */ }
        setStats = salvate || (matchEsistente && matchEsistente.setStats) || null;
    }
    if (setStats) {
        try {
            await db.ref(pathSetStats).set(setStats);
        } catch (e) {
            console.warn('setStats non scrivibile nel nodo a parte (regole del database da aggiornare): restano dentro al match', e && e.message);
            datiMatch.setStats = setStats;
        }
    }

    await db.ref(pathMatch).set(datiMatch);

    // --- 4. VINCITORE SHOWDOWN ---
    const sdSnap = await db.ref(`${pathShowdown}/matches`).once('value');
    const allMatches = sdSnap.val() || {};
    const matchesArray = Object.values(allMatches);

    const winsRecord = {};
    matchesArray.forEach(m => {
        if (!m.winnerId) return;
        winsRecord[m.winnerId] = (winsRecord[m.winnerId] || 0) + 1;
    });

    let seriesWinnerId = null;
    let maxWins = 0;
    let isTie = false;

    Object.entries(winsRecord).forEach(([id, count]) => {
        if (count > maxWins) {
            maxWins = count;
            seriesWinnerId = id;
            isTie = false;
        } else if (count === maxWins) {
            isTie = true;
        }
    });

    const infoUpdate = {
        punteggioSerie: Object.entries(winsRecord).map(([id, w]) => `${id}: ${w}`).join(' vs '),
        ultimoAggiornamento: new Date().toISOString()
    };

    if (seriesWinnerId && !isTie && matchesArray.length >= 2) {
        infoUpdate.vincitoreShowdown = seriesWinnerId;
    } else {
        await db.ref(`${pathShowdown}/info/vincitoreShowdown`).remove();
    }

    await db.ref(`${pathShowdown}/info`).update(infoUpdate);

    // --- 5. SINCRONIZZAZIONE STATISTICHE ---
    // Prima la classifica della stagione e le statistiche dei due giocatori: poi si decide se la stagione è finita, così il vincitore
    // si calcola su una classifica che comprende anche quest'ultimo match.
    await aggiornaLeaderboard(stagione);
    // una cup non fa statistica: niente Elo e niente statistiche dei giocatori (la classifica serve solo a decidere chi vince la cup)
    const infoStagione = (await db.ref(`seasons/${stagione}/info`).once('value')).val() || {};
    if (!eUnaCup(infoStagione)) {
        await ricalcolaEloGiocatori();        // l'Elo di tutti, in ordine cronologico (la beta non lo cambia), anche se il ricalcolo completo qui sotto va storto
        await ricalcolaStatisticheGlobali(p1Id);
        await ricalcolaStatisticheGlobali(p2Id);
    }

    svuotaCachePagine();      // Stats, Hall of Fame, badge... rileggono i dati nuovi

    // --- 6. CHIUSURA AUTOMATICA STAGIONE ---
    // Quando ogni giocatore ha giocato tutti gli showdown contro tutti gli altri (vedi avanzamentoStagione) la stagione passa a
    // "closed", si calcola il vincitore e si aggiornano i profili (stagioni vinte, storico).
    return chiudiStagioneSeCompleta(stagione);
}


// =====================================================
// FINE DELLA STAGIONE
//
// Una stagione è finita quando OGNI coppia di giocatori iscritti ha giocato TUTTI gli showdown previsti in OGNI formato:
// `showdowns_per_format` (nelle info della stagione) per formato, contro ciascun avversario. Uno showdown conta solo se è
// concluso (i suoi 3 match salvati: stessa regola di sfide.js). Gli showdown solo aperti o in corso non contano.
// Se il numero di showdown per formato non c'è (0 = nessun limite) la stagione non si chiude da sola: lo fa l'amministratore.
// Un formato in cui uno dei due giocatori non ha iscritto nessun team non si può giocare: quella coppia non è richiesta.
// =====================================================
const MATCH_PER_SHOWDOWN_STAGIONE = 3;

const idGiocatoreStagione = t => String(t == null ? '' : t).toLowerCase().trim();
const valoriStagione = x => (x && typeof x === 'object' ? Object.values(x) : []);

function showdownConcluso(sd) {
    if (!sd) return false;
    if (sd.info && sd.info.isCompleted === true) return true;
    return valoriStagione(sd.matches).filter(m => m && m.p1score != null && m.p2score != null).length >= MATCH_PER_SHOWDOWN_STAGIONE;
}

/**
 * Quanto manca alla fine di una stagione.
 *   info, iscritti, showdowns, teamsIscritti: i nodi di Firebase della stagione (`teams_iscritti` può mancare)
 * Restituisce { completa, richiesti, giocati, giocatori, formati, mancanti: [{ a, b, formato, mancano }] }
 */
function avanzamentoStagione(info, iscritti, showdowns, teamsIscritti) {
    info = info || {};
    const perFormato = parseInt(info.showdowns_per_format, 10) || 0;
    const formati = (Array.isArray(info.selected_formats) ? info.selected_formats : valoriStagione(info.selected_formats)).filter(Boolean);
    const nomi = Array.isArray(iscritti) ? iscritti : Object.keys(iscritti || {});
    const giocatori = [...new Set(nomi.map(idGiocatoreStagione).filter(Boolean))].sort();
    const teams = teamsIscritti && typeof teamsIscritti === 'object' && Object.keys(teamsIscritti).length ? teamsIscritti : null;

    const haTeam = (formato, id) => {
        if (!teams) return true;
        const chiave = Object.keys(teams).find(k => idGiocatoreStagione(k) === idGiocatoreStagione(formato));
        const voce = chiave && teams[chiave] ? Object.entries(teams[chiave]).find(([k]) => idGiocatoreStagione(k) === id) : null;
        if (!voce || !voce[1]) return false;
        return Number(voce[1].count) > 0 || valoriStagione(voce[1].datiTeams).length > 0;
    };

    const fatti = {};
    for (const sd of valoriStagione(showdowns)) {
        if (!showdownConcluso(sd)) continue;
        // i giocatori e il formato stanno nelle info dello showdown; i showdown più vecchi li hanno solo nei match
        const i = (sd && sd.info) || {};
        const m = valoriStagione(sd.matches).find(x => x && (x.player1Id || x.player1)) || {};
        const a = idGiocatoreStagione(i.player1Id || i.player1 || m.player1Id || m.player1);
        const b = idGiocatoreStagione(i.player2Id || i.player2 || m.player2Id || m.player2);
        if (!a || !b) continue;
        const chiave = `${[a, b].sort().join('|')}|${idGiocatoreStagione(i.categoria || m.categoria)}`;
        fatti[chiave] = (fatti[chiave] || 0) + 1;
    }

    const esito = { completa: false, richiesti: 0, giocati: 0, giocatori, formati, mancanti: [] };
    if (!perFormato || giocatori.length < 2 || !formati.length) return esito;
    for (let x = 0; x < giocatori.length; x++) {
        for (let y = x + 1; y < giocatori.length; y++) {
            for (const formato of formati) {
                if (!haTeam(formato, giocatori[x]) || !haTeam(formato, giocatori[y])) continue;
                const fattiQui = Math.min(perFormato, fatti[`${giocatori[x]}|${giocatori[y]}|${idGiocatoreStagione(formato)}`] || 0);
                esito.richiesti += perFormato;
                esito.giocati += fattiQui;
                if (fattiQui < perFormato) esito.mancanti.push({ a: giocatori[x], b: giocatori[y], formato, mancano: perFormato - fattiQui });
            }
        }
    }
    esito.completa = esito.richiesti > 0 && esito.mancanti.length === 0;
    return esito;
}

async function leggiStagione(stagione) {
    const base = `seasons/${stagione}`;
    const [i, isc, sd, ti] = await Promise.all([
        db.ref(`${base}/info`).once('value'), db.ref(`${base}/iscritti`).once('value'),
        db.ref(`${base}/showdowns`).once('value'), db.ref(`${base}/teams_iscritti`).once('value')
    ]);
    const info = i.val() || {};
    return { info, avanzamento: avanzamentoStagione(info, isc.val(), sd.val(), ti.val()) };
}

/**
 * Chiude la stagione se è finita: stato "closed", vincitore e profili (salvaVincitoreStagione).
 * Restituisce { stagioneChiusa, vincitoreStagione, totalDays } (totalDays = showdown richiesti in tutto).
 */
async function chiudiStagioneSeCompleta(stagione) {
    const esito = { stagioneChiusa: false, vincitoreStagione: null, totalDays: 0 };
    if (stagione === 'sbeta') return esito;       // la stagione di prova non si chiude da sola
    const { info, avanzamento } = await leggiStagione(stagione);
    esito.totalDays = avanzamento.richiesti;
    const stato = idGiocatoreStagione(info.status);
    const scadutaIscrizione = info.deadline && new Date() >= new Date(info.deadline);
    if (!avanzamento.completa || !(stato === 'playing' || (stato === 'open' && scadutaIscrizione))) return esito;

    // chi arriva per primo chiude: due match salvati insieme non fanno chiudere (e contare i profili) due volte
    const claim = await db.ref(`seasons/${stagione}/info/status`).transaction(cur => {
        if (cur === null) return null;                    // cache vuota: Firebase riprova col valore vero
        const c = idGiocatoreStagione(cur);
        return c === 'playing' || c === 'open' ? 'closed' : undefined;
    });
    if (!claim.committed) return esito;

    await db.ref(`seasons/${stagione}/info`).update({ chiusuraAutomatica: true, chiusaIl: new Date().toISOString() });
    esito.vincitoreStagione = await salvaVincitoreStagione(stagione);
    esito.stagioneChiusa = true;
    console.log(`La stagione ${stagione} è finita (${avanzamento.giocati}/${avanzamento.richiesti} showdown): CLOSED, vince ${esito.vincitoreStagione}.`);
    return esito;
}

/**
 * Dopo aver tolto uno showdown o un match: una stagione chiusa DA SOLA che non è più completa torna "playing" e perde il vincitore.
 * (Una stagione chiusa a mano dall'amministratore non si riapre da sola.) Restituisce true se è stata riaperta.
 */
async function riapriStagioneSeIncompleta(stagione) {
    const { info, avanzamento } = await leggiStagione(stagione);
    if (idGiocatoreStagione(info.status) !== 'closed' || info.chiusuraAutomatica !== true || avanzamento.completa) return false;
    await ritiraVincitoreStagione(stagione);
    await db.ref(`seasons/${stagione}/info`).update({ status: 'playing', chiusuraAutomatica: null, chiusaIl: null, winner: null });
    return true;
}

/**
 * Ordine della classifica di una stagione: punti, poi match vinti, poi set vinti, poi il nome. Lo stesso in matches.html (RANKINGS e LEAGUE TABLE)
 * e per decidere chi ha vinto la stagione. Funziona con { points, won, setW, name } (o `id` al posto di `name`).
 */
function confrontaClassifica(a, b) {
    const n = x => Number(x) || 0;
    return n(b.points) - n(a.points) || n(b.won) - n(a.won) || n(b.setW) - n(a.setW)
        || String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''));
}

/**
 * Classifica finale di una stagione e aggiornamento dei profili: stagioni vinte (players/{id}/stats/seasons/won) e storico
 * (players/{id}/stats/seasons/history/{stagione}). Ordine: punti, match vinti, set vinti (come la classifica in matches.html).
 * Si può rifare quante volte si vuole: il contatore delle stagioni vinte cambia solo se cambia chi ha vinto.
 */
async function salvaVincitoreStagione(seasonId) {
    const seasonRef = db.ref(`seasons/${seasonId}`);
    const snapshot = await seasonRef.once('value');
    const seasonData = snapshot.val();

    if (!seasonData || !seasonData.leaderboard) {
        console.error("Leaderboard non trovata per la stagione:", seasonId);
        return "---";
    }

    const info = seasonData.info || {};
    const lb = seasonData.leaderboard;
    const showdowns = seasonData.showdowns || {};

    // --- A. DATE (inizio e fine, dagli showdown) ---
    let startDate = "N/A";
    let endDate = "N/A";
    const dateShowdown = Object.values(showdowns).map(sd => sd && sd.info && sd.info.data).filter(Boolean);
    if (dateShowdown.length > 0) {
        dateShowdown.sort((a, b) => new Date(String(a).split('/').reverse().join('-')) - new Date(String(b).split('/').reverse().join('-')));
        startDate = dateShowdown[0];
        endDate = dateShowdown[dateShowdown.length - 1];
    }

    // --- B. CLASSIFICA ---
    const classifica = Object.keys(lb).map(name => {
        const d = lb[name] || {};
        return { name, dbPath: name.toLowerCase(), points: Number(d.points || 0), won: Number(d.won || 0), setW: Number(d.setW || 0) };
    }).sort(confrontaClassifica);

    // --- C. PROFILI --- (una cup non fa statistica: niente stagioni vinte e storico nel profilo, solo il vincitore nelle info)
    for (let i = 0; i < classifica.length && !eUnaCup(info); i++) {
        const p = classifica[i];
        const rank = i + 1;
        const isWinner = (rank === 1 && p.points > 0);
        const playerStatsRef = db.ref(`players/${p.dbPath}/stats/seasons`);
        try {
            const historySnap = await playerStatsRef.child(`history/${seasonId}`).once('value');
            const wasAlreadyWinner = historySnap.exists() && historySnap.val().rank === 1;

            await playerStatsRef.child(`history/${seasonId}`).set({ name: info.name || seasonId, startdate: startDate, enddate: endDate, rank });

            if (isWinner && !wasAlreadyWinner) {
                await playerStatsRef.child('won').transaction(current => (current || 0) + 1);
            } else if (!isWinner && wasAlreadyWinner) {
                await playerStatsRef.child('won').transaction(current => Math.max(0, (current || 1) - 1));
            }
        } catch (err) {
            console.error(`Errore nel salvataggio per ${p.dbPath}:`, err);
        }
    }

    const winnerName = classifica[0] && classifica[0].points > 0 ? classifica[0].name : "Nessun Vincitore";
    // il vincitore e la fine della stagione stanno nelle info: i trofei si ricavano da lì (tipo-stagione.js)
    await seasonRef.child('info').update({ winner: winnerName, endDate });
    return winnerName;
}

/** Il contrario di salvaVincitoreStagione: toglie lo storico della stagione ai giocatori e una stagione vinta a chi l'aveva vinta. */
async function ritiraVincitoreStagione(seasonId) {
    const snap = await db.ref('players').once('value');
    const giocatori = snap.val() || {};
    for (const [pid, g] of Object.entries(giocatori)) {
        const storico = g && g.stats && g.stats.seasons && g.stats.seasons.history && g.stats.seasons.history[seasonId];
        if (!storico) continue;
        const ref = db.ref(`players/${pid}/stats/seasons`);
        if (Number(storico.rank) === 1) await ref.child('won').transaction(current => Math.max(0, (current || 1) - 1));
        await ref.child(`history/${seasonId}`).remove();
    }
    // l'MVP si conta dopo la chiusura (mvp.js): riaprendo la stagione il risultato si toglie, i voti restano per la prossima chiusura
    await db.ref(`seasons/${seasonId}/mvp/risultato`).remove();
}


// =====================================================
// FUNZIONI SPOSTATE DA matches.html
// Incolla qui sotto, così come sono, le due funzioni
// tagliate da matches.html:
//   async function ricalcolaStatisticheGlobali(pId) { ... }
//   async function aggiornaLeaderboard(stagione) { ... }
// =====================================================

// =====================================================
// USO REALE DI TIPI E POKÉMON (per i titoli: vedi titoli.js)
//
// Dai set giocati sul sito si sa chi è sceso davvero in campo (statistiche-set.js, campo "sceso"),
// quanti KO ha fatto e chi ha vinto il set. Da lì:
//   - presenze: ogni Pokémon sceso in campo in un set conta una presenza per ciascuno dei suoi tipi
//     (due Pokémon spettro nello stesso set sono 2 presenze spettro);
//   - vittorie: il set vinto conta UNA vittoria per ogni tipo (o specie) che ha partecipato, anche se
//     i Pokémon di quel tipo erano due;
//   - KO: quelli fatti dai Pokémon di quel tipo (o di quella specie).
// I match senza dati di set (inseriti a mano, o giocati prima del simulatore) non dicono chi è sceso in
// campo: per loro si usa la composizione del team, una volta per match (presenza = i Pokémon del team
// di quel tipo, vittoria = il match vinto, nessun KO), così i titoli già guadagnati non spariscono.
// =====================================================
const idSpecieUso = t => String(t == null ? '' : t).toLowerCase().replace(/[^a-z0-9]+/g, '');
// Nel Box un Pokémon con soprannome è salvato come "Soprannome (Specie)"
const specieDaNomeBox = nome => {
    const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(String(nome || '').trim());
    return m ? m[2].trim() : String(nome || '').trim();
};
const valoriUso = x => (x && typeof x === 'object' ? Object.values(x) : []);

// Le chiavi di Firebase non possono contenere . # $ / [ ]: i nomi dei Pokémon ("Mr. Mime") e dei team, usati come chiave, si scrivono con "_"
// al posto di quei caratteri (public.html legge i badge dei Pokémon con la stessa regola)
const chiaveFirebase = nome => String(nome == null ? '' : nome).replace(/[.#$/\[\]]/g, '_') || '_';

// Un match senza team è un match Random: i team li ha dati Showdown e non esistono nel Box dell'allenatore. Conta per l'allenatore
// (punti, vittorie, KO, serie, Elo, showdown), ma non per ciò che riguarda team e Pokémon: uso dei Pokémon e dei tipi (e quindi i
// titoli), statistiche e badge di team e di Pokémon.
const matchSenzaTeam = m => !String((m && m.team) == null ? '' : m.team).trim();

// Chi è sceso davvero in campo. I set salvati prima del campo "sceso" non lo dicono: si riconosce chi
// ha lasciato un segno (titolare, KO fatti, svenuto, ultimo rimasto), il resto è un minimo.
function pokemonSceso(p) {
    if (!p) return false;
    if (p.sceso !== undefined) return p.sceso === true;
    return !!p.portato && !!(p.titolare || p.svenuto || p.ultimo || Number(p.koFatti) > 0);
}

// I set di un match che si possono usare: con il lato richiesto e i suoi Pokémon
function setUtilizzabili(partita) {
    return valoriUso(partita && partita.setStats).filter(st => st && st[partita.lato] && valoriUso(st[partita.lato].pokemon).length);
}

// Specie scese in campo in tutti i set: servono per cercarne i tipi prima del calcolo
function specieSceseInCampo(partite) {
    const specie = new Set();
    for (const m of partite) {
        if (matchSenzaTeam(m)) continue;
        for (const st of setUtilizzabili(m)) {
            valoriUso(st[m.lato].pokemon).filter(pokemonSceso).forEach(p => p.specie && specie.add(p.specie));
        }
    }
    return [...specie];
}

/**
 * @param {Array} partite  i match del player: { vittoria, team, lato: 'p1'|'p2', setStats }
 * @param {(specie: string) => string[]} tipiDi   tipi (minuscoli) di una specie
 * @param {(team: string) => { specie: string[], tipi: string[][] }} teamDi   composizione del team (match senza set)
 * @returns {{ tipi: Object<string, {played, won, ko}>, specie: Object<string, {nome, played, won, ko}> }}
 */
function calcolaUsoPokemon(partite, tipiDi, teamDi) {
    const tipi = {}, specie = {};
    const t = nome => (tipi[nome] ||= { played: 0, won: 0, ko: 0 });
    const s = (id, nome) => (specie[id] ||= { nome, played: 0, won: 0, ko: 0 });

    for (const m of partite) {
        if (matchSenzaTeam(m)) continue;
        const sets = setUtilizzabili(m);

        if (sets.length) {
            for (const st of sets) {
                const vinto = st.vincitore === m.lato;
                const tipiNelSet = new Set(), specieNelSet = new Map();
                for (const p of valoriUso(st[m.lato].pokemon).filter(pokemonSceso)) {
                    const ko = Number(p.koFatti) || 0;
                    for (const tipo of new Set(tipiDi(p.specie) || [])) {
                        t(tipo).played++;
                        t(tipo).ko += ko;
                        tipiNelSet.add(tipo);
                    }
                    const id = idSpecieUso(p.specie);
                    if (!id) continue;
                    s(id, p.specie).played++;
                    s(id, p.specie).ko += ko;
                    specieNelSet.set(id, p.specie);
                }
                if (vinto) {
                    tipiNelSet.forEach(tipo => t(tipo).won++);
                    specieNelSet.forEach((nome, id) => s(id, nome).won++);
                }
            }
            continue;
        }

        // niente dati di set: la composizione del team, una volta per match
        const team = teamDi(m.team) || { specie: [], tipi: [] };
        const conteggio = {};
        (team.tipi || []).forEach(tipiPokemon => new Set(tipiPokemon).forEach(tipo => { conteggio[tipo] = (conteggio[tipo] || 0) + 1; }));
        for (const [tipo, n] of Object.entries(conteggio)) {
            t(tipo).played += n;
            if (m.vittoria) t(tipo).won++;
        }
        const viste = new Map();
        (team.specie || []).forEach(nome => { const sp = specieDaNomeBox(nome); const id = idSpecieUso(sp); if (id) viste.set(id, sp); });
        viste.forEach((nome, id) => { s(id, nome).played++; if (m.vittoria) s(id, nome).won++; });
    }
    return { tipi, specie };
}


// =====================================================
// ELO DEI GIOCATORI
//
// Elo classico, con tre accorgimenti. Il rating è 1000 + la somma delle variazioni dei match ufficiali; la beta "sbeta" non conta.
// Senza nessun match completo ufficiale non ha un Elo: 0 = "unranked" (il primo match parte da 1000).
//
//   Atteso            E = 1 / (1 + 10^((Elo avversario - Elo mio) / 400)), con l'Elo di entrambi PRIMA del match
//   Variazione        round(K x margine x (risultato - E)), risultato 1 = match vinto, 0 = perso
//   K                 ELO_K_INIZIALE (48) per i primi ELO_MATCH_INIZIALI (8) match del giocatore, poi ELO_K (32): all'inizio il
//                     rating si assesta più in fretta
//   Peso random       x 0,66 per i match di una stagione Random (ELO_PESO_RANDOM): meno fortuna da pesare, stesso margine e stesso K
//   Margine           0,7 + 0,3 x (set vinti - set persi) / set giocati. Un match si gioca SEMPRE per intero (3 set, o 5 se la
//                     stagione è al meglio dei 5), quindi: con 3 set un 3-0 vale 1 e un 2-1 vale 0,8; con 5 set un 5-0 vale 1,
//                     un 4-1 0,88 e un 3-2 0,76
//   Struttura         set (una battaglia) -> match (3 o 5 set, tutti giocati) -> showdown (3 match contro lo stesso avversario):
//                     l'Elo si aggiorna a ogni MATCH, quindi uno showdown muove il rating tre volte
//
// I match si processano SEMPRE in ordine cronologico (data, poi stagione, showdown, numero del match), tutti insieme: l'Elo non dipende
// da quando o in che ordine sono stati inseriti, e modificare o cancellare un match vecchio aggiusta tutti i successivi. Le variazioni
// calcolate si scrivono nei match (p1EloAtMatch, p1DeltaElo, ...: li leggono statistiche e pagina pubblica) e il rating nei profili.
// La beta ha una classifica a parte (tutti da 1000), che non tocca i profili.
// =====================================================
const ELO_BASE = 1000;
const ELO_K = 32;
const ELO_K_INIZIALE = 48;
const ELO_MATCH_INIZIALI = 8;
const ELO_MARGINE_MIN = 0.7;
const ELO_PESO_RANDOM = 0.66;        // una stagione Random (team dati da Showdown, più fortuna) muove l'Elo un terzo in meno di una normale

function moltiplicatoreMargine(setVinti, setPersi) {
    const totale = setVinti + setPersi;
    if (!(totale > 0)) return 1;
    return ELO_MARGINE_MIN + (1 - ELO_MARGINE_MIN) * Math.abs(setVinti - setPersi) / totale;
}

// La data di un match come numero, per l'ordine: "2026-10-03" (campo data) o "3/10/2026" (giorno/mese/anno); senza data vale 0
function dataPerElo(testo) {
    const t = String(testo == null ? '' : testo).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
    const d = Date.parse(t);
    return Number.isFinite(d) ? d : 0;
}

/**
 * @param {Object} seasons   il nodo `seasons`
 * @returns {{ match: Object<string, {p1EloAtMatch, p2EloAtMatch, p1DeltaElo, p2DeltaElo}>, elo: Object<string, number> }}
 *   match: per percorso ("s1/showdowns/d1/matches/match2") per TUTTI i match completi, beta compresa (con la sua classifica);
 *   elo: per giocatore (id in minuscolo) solo per chi ha almeno un match ufficiale
 */
function calcolaEloCronologico(seasons) {
    const elenco = [];
    for (const [sId, stagione] of Object.entries(seasons || {})) {
        if (eUnaCup(stagione && stagione.info)) continue;                 // le cup non fanno Elo
        for (const [sdId, sd] of Object.entries((stagione && stagione.showdowns) || {})) {
            const infoData = sd && sd.info && (sd.info.data || sd.info.lastEdit);
            for (const [mKey, m] of Object.entries((sd && sd.matches) || {})) {
                if (!m || m.p1score == null || m.p2score == null) continue;           // match non completo
                const p1 = String(m.player1Id || '').toLowerCase().trim(), p2 = String(m.player2Id || '').toLowerCase().trim();
                if (!p1 || !p2 || p1 === p2) continue;
                elenco.push({
                    percorso: `${sId}/showdowns/${sdId}/matches/${mKey}`, beta: sId === 'sbeta', random: eRandomStagione(stagione && stagione.info), stagione: sId, showdown: sdId,
                    numero: parseInt(String(mKey).replace(/\D/g, ''), 10) || 0, data: dataPerElo(m.data || infoData),
                    p1, p2, s1: Number(m.p1score) || 0, s2: Number(m.p2score) || 0, vincitore: String(m.winnerId || '').toLowerCase().trim()
                });
            }
        }
    }
    const confronta = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    elenco.sort((a, b) => (a.data - b.data) || confronta(a.stagione, b.stagione) || confronta(a.showdown, b.showdown) || (a.numero - b.numero));

    const classifiche = { ufficiale: { somma: {}, giocati: {} }, beta: { somma: {}, giocati: {} } };
    const match = {};
    for (const m of elenco) {
        const c = m.beta ? classifiche.beta : classifiche.ufficiale;
        const elo = id => ELO_BASE + (c.somma[id] || 0);
        const k = id => ((c.giocati[id] || 0) < ELO_MATCH_INIZIALI ? ELO_K_INIZIALE : ELO_K);
        const pre1 = elo(m.p1), pre2 = elo(m.p2);
        const pari = m.vincitore !== m.p1 && m.vincitore !== m.p2 && m.s1 === m.s2;
        const vince1 = m.vincitore === m.p1 || (m.vincitore !== m.p2 && m.s1 > m.s2);
        const risultato1 = pari ? 0.5 : vince1 ? 1 : 0;
        const atteso1 = 1 / (1 + Math.pow(10, (pre2 - pre1) / 400));
        const margine = moltiplicatoreMargine(Math.max(m.s1, m.s2), Math.min(m.s1, m.s2)) * (m.random ? ELO_PESO_RANDOM : 1);
        const d1 = Math.round(k(m.p1) * margine * (risultato1 - atteso1));
        const d2 = Math.round(k(m.p2) * margine * ((1 - risultato1) - (1 - atteso1)));
        match[m.percorso] = { p1EloAtMatch: pre1, p2EloAtMatch: pre2, p1DeltaElo: d1, p2DeltaElo: d2 };
        c.somma[m.p1] = (c.somma[m.p1] || 0) + d1;
        c.somma[m.p2] = (c.somma[m.p2] || 0) + d2;
        c.giocati[m.p1] = (c.giocati[m.p1] || 0) + 1;
        c.giocati[m.p2] = (c.giocati[m.p2] || 0) + 1;
    }
    const elo = {};
    for (const [id, n] of Object.entries(classifiche.ufficiale.giocati)) if (n > 0) elo[id] = ELO_BASE + classifiche.ufficiale.somma[id];
    return { match, elo };
}

// Rifà l'Elo di TUTTI: i match (prima e variazione, solo dove cambiano) e i profili (0 = unranked). Si usa a ogni match salvato e dopo
// ogni modifica o cancellazione di stagioni, showdown e match, così nessun valore vecchio resta (la stagione di prova cancellata che
// lascia 983 a uno e 1000 a un altro). Un cambiamento sposta anche gli avversari successivi: per questo il ricalcolo è sempre completo
// (l'elenco `idDaToccare` degli usi precedenti è ignorato).
// Restituisce { id: elo } per tutti i profili esistenti.
async function ricalcolaEloGiocatori(idDaToccare = null) {
    const [snapStagioni, snapGiocatori] = await Promise.all([db.ref('seasons').once('value'), db.ref('players').once('value')]);
    const stagioni = snapStagioni.val() || {};
    const profili = Object.keys(snapGiocatori.val() || {});
    const { match, elo } = calcolaEloCronologico(stagioni);

    // i match: solo i campi che cambiano
    for (const [percorso, nuovo] of Object.entries(match)) {
        const [sId, , sdId, , mKey] = percorso.split('/');
        const attuale = ((((stagioni[sId] || {}).showdowns || {})[sdId] || {}).matches || {})[mKey] || {};
        const cambiati = {};
        for (const campo of Object.keys(nuovo)) if (attuale[campo] !== nuovo[campo]) cambiati[campo] = nuovo[campo];
        if (Object.keys(cambiati).length) await db.ref(`seasons/${percorso}`).update(cambiati);
    }

    const out = {};
    for (const chiave of profili) {
        const valore = elo[String(chiave).toLowerCase().trim()] || 0;
        await db.ref(`players/${chiave}/stats/individual-stats`).update({ ranking: valore });
        out[chiave] = valore;
    }
    return out;
}

async function ricalcolaStatisticheGlobali(pId) {
    try {
        const seasonsSnap = await db.ref(`seasons`).once('value');
        const seasons = seasonsSnap.val() || {};
        // le statistiche dei set stanno in un nodo a parte (setStats/{stagione}/{showdown}/match{N}); quelle ancora dentro al match (dati non spostati) valgono come prima
        let setStatsNodo = {};
        try { setStatsNodo = (await db.ref('setStats').once('value')).val() || {}; } catch (e) { /* senza, restano quelle dentro ai match */ }
        
        const playerSnap = await db.ref(`players/${pId}`).once('value');
        const playerData = playerSnap.val() || {};
        
        const teamCompositionMap = {};
        const teamTypesMap = {}; 

        // --- 1A. CONFIGURAZIONE CACHE E FUNZIONE LOCALE POKEAPI ---
        const pokemonTypesCache = {};

        async function ottieniTipiDaPokeAPI(nomePokemon) {
            if (!nomePokemon) return [];
            if (/^\d+$/.test(nomePokemon.trim())) {
                console.warn(`⚠️ Saltato nome Pokémon non valido (ID numerico): "${nomePokemon}"`);
                return [];
            }
            let nomeClean = nomePokemon.toLowerCase().trim()
                .replace(/\s+/g, '-')      
                .replace(/[^a-z0-9-]/g, ''); 

            const dizionarioEccezioni = {
                "darmanitan-galar": "darmanitan-galar-standard",
                "darmanitan-galar-zen": "darmanitan-galar-zen",
                "meloetta": "meloetta-aria",
                "meowstic": "meowstic-male",
                "aegislash": "aegislash-shield",
                "indeedee" : "indeedee-male",
                "tapufini" : "tapu-fini",
                "kommoo": "kommo-o",
                "pumpkaboo": "pumpkaboo-average",
                "gourgeist": "gourgeist-average",
                "mimikyu": "mimikyu-disguised",
                "toxtricity": "toxtricity-amped",
                "eiscue": "eiscue-ice",
                "morpeko": "morpeko-full-belly",
                "urshifu": "urshifu-single-strike",
                "urshifu-rapidstrike" : "urshifu-rapid-strike",
                "tornadus" : "tornadus-incarnate",
                "basculegion": "basculegion-male",
                "enamorus": "enamorus-incarnate",
                "mrmime": "mr-mime",
                "keldeo": "keldeo-ordinary",
                "lycanroc": "lycanroc-midday",
                "wishiwashi": "wishiwashi-solo",
                "minior": "minior-red-meteor"
            };

            if (dizionarioEccezioni[nomeClean]) {
                nomeClean = dizionarioEccezioni[nomeClean];
            }
            if (pokemonTypesCache[nomeClean]) {
                return pokemonTypesCache[nomeClean];
            }

            try {
                const response = await fetch(`https://pokeapi.co/api/v2/pokemon/${nomeClean}`);
                if (!response.ok) throw new Error(`Pokémon ${nomeClean} not found`);
                const data = await response.json();
                const types = data.types.map(t => t.type.name.toLowerCase());
                pokemonTypesCache[nomeClean] = types;
                return types;
            } catch (err) {
                console.warn(`⚠️ Impossibile recuperare i tipi per "${nomePokemon}" (Provato come: ${nomeClean}):`, err.message);
                return []; 
            }
        }

        if (playerData.teams) {
            for (const t of Object.values(playerData.teams)) {
                teamCompositionMap[t.nome] = (t.pokemon || []).map(p => p.nome);
                const promesseTipi = (t.pokemon || []).map(p => ottieniTipiDaPokeAPI(p.nome));
                teamTypesMap[t.nome] = await Promise.all(promesseTipi);
            }
        }

        let cronologiaMatchPiatta = [];
        let listaShowdownPartecipati = [];
        let statsLeaderboard = { won: 0, lost: 0, setW: 0, setL: 0, points: 0, formats: {} };
        
        // Struttura di supporto temporanea per tracciare gli Showdown per ciascun formato
        const sdStatsPerFormato = {};
        
        // 🌟 CONTATORI GLOBALI PER GLI SHOWDOWN DELL'ALLENATORE
        let globalShowdownsPlayed = 0;
        let globalShowdownsWon = 0;
        let globalShowdownsLost = 0;

        // Le CUP non fanno statistica (né Elo, né team, né Pokémon, né serie): contano SOLO nella classifica del formato (Formats › Ranking).
        const formatiCup = {};
        const contaCupNelFormato = stagione => {
            Object.values((stagione && stagione.showdowns) || {}).forEach(sd => {
                const infoSD = (sd && sd.info) || {};
                const cat = infoSD.categoria || 'Standard';
                let haGiocato = false;
                Object.values((sd && sd.matches) || {}).forEach(m => {
                    const isP1 = m.player1Id === pId, isP2 = m.player2Id === pId;
                    if (!isP1 && !isP2) return;
                    haGiocato = true;
                    const f = formatiCup[cat] || (formatiCup[cat] = { played: 0, won: 0, lost: 0, setW: 0, setL: 0, points: 0, showdownsPlayed: 0, showdownsWon: 0, showdownsLost: 0 });
                    const vince = m.winnerId === pId;
                    f.played++;
                    if (vince) f.won++; else f.lost++;
                    f.setW += Number(isP1 ? m.p1score : m.p2score) || 0;
                    f.setL += Number(isP1 ? m.p2score : m.p1score) || 0;
                    f.points += Number(isP1 ? m.p1points : m.p2points) || 0;
                });
                if (!haGiocato) return;
                const f = formatiCup[cat];
                f.showdownsPlayed++;
                if (infoSD.vincitoreShowdown === pId) { f.showdownsWon++; f.points++; } else f.showdownsLost++;
            });
        };

        // 1. ESTRAZIONE DATI
        Object.entries(seasons).forEach(([sId, stagione]) => {
            // 🚫 ESCLUSIONE STAGIONE BETA e CUP (non fanno statistica)
            if (sId === 'sbeta') return;
            if (eUnaCup(stagione && stagione.info)) { contaCupNelFormato(stagione); return; }

            if (stagione.leaderboard && stagione.leaderboard[pId]) {
                const s = stagione.leaderboard[pId];
                statsLeaderboard.won += (s.won || 0);
                statsLeaderboard.lost += (s.lost || 0);
                statsLeaderboard.setW += (s.setW || 0);
                statsLeaderboard.setL += (s.setL || 0);
            }

            const showdowns = stagione.showdowns || {};
            Object.entries(showdowns).forEach(([sdId, sd]) => {
                const infoSD = sd.info || {};
                const dataSD = infoSD.data || infoSD.lastEdit || "2000-01-01";
                // due showdown dello stesso giorno non si mescolano: prima tutti i match di quello giocato prima (come nella lista di matches.html)
                const quandoSD = Object.values(sd.matches || {}).reduce((max, mm) => Math.max(max, Date.parse(mm && mm.lastEdit) || 0), 0);
                const categoria = infoSD.categoria || "Standard";
                let haGiocatoInQuestoSD = false;
                let lastTeamInSD = null;

                const matchesNodo = sd.matches || {};
                Object.entries(matchesNodo).forEach(([mKey, mData]) => {
                    const isP1 = mData.player1Id === pId;
                    const isP2 = mData.player2Id === pId;

                    if (isP1 || isP2) {
                        haGiocatoInQuestoSD = true;
                        const vinceMatch = (mData.winnerId === pId);
                        const scoreAvversario = isP1 ? Number(mData.p2score || 0) : Number(mData.p1score || 0);
                        const teamUsato = isP1 ? mData.team1 : mData.team2;
                        const matchPoints = isP1 ? Number(mData.p1points || 0) : Number(mData.p2points || 0);
                        lastTeamInSD = teamUsato;

                        const matchNumber = parseInt(mKey.replace(/\D/g, '')) || 0;

                        cronologiaMatchPiatta.push({
                            data: dataSD,
                            quandoSD,
                            sdId,
                            ordineInterno: matchNumber,
                            vittoria: vinceMatch,
                            punteggioAvversario: scoreAvversario,
                            team: teamUsato,
                            categoria: categoria,
                            deltaElo: isP1 ? Number(mData.p1DeltaElo || 0) : Number(mData.p2DeltaElo || 0),
                            points: matchPoints,
                            setW: isP1 ? Number(mData.p1score || 0) : Number(mData.p2score || 0),
                            setL: isP1 ? Number(mData.p2score || 0) : Number(mData.p1score || 0),
                            lato: isP1 ? 'p1' : 'p2',
                            setStats: ((setStatsNodo[sId] || {})[sdId] || {})[mKey] || mData.setStats || null
                        });

                        if (!statsLeaderboard.formats[categoria]) {
                            statsLeaderboard.formats[categoria] = { won: 0, lost: 0 };
                        }
                        if (vinceMatch) {
                            statsLeaderboard.formats[categoria].won++;
                        } else {
                            statsLeaderboard.formats[categoria].lost++;
                        }
                    }
                });

                // anche uno showdown Random (senza team) conta per l'allenatore: nelle liste per team e per Pokémon non corrisponde a nulla
                if (haGiocatoInQuestoSD) {
                    const haVintoSD = (infoSD.vincitoreShowdown === pId);

                    listaShowdownPartecipati.push({
                        data: dataSD,
                        quandoSD,
                        sdId,
                        vintoTorneo: haVintoSD,
                        team: lastTeamInSD || '',
                        pokemon: [...new Set(teamCompositionMap[lastTeamInSD] || [])]
                    });

                    // Aggiornamento contatori Showdown globali dell'allenatore
                    globalShowdownsPlayed += 1;
                    if (haVintoSD) {
                        globalShowdownsWon += 1;
                    } else {
                        globalShowdownsLost += 1;
                    }

                    // Inizializza e traccia le statistiche dello Showdown divise per formato
                    if (!sdStatsPerFormato[categoria]) {
                        sdStatsPerFormato[categoria] = { showdownsPlayed: 0, showdownsWon: 0, showdownsLost: 0 };
                    }
                    sdStatsPerFormato[categoria].showdownsPlayed += 1;
                    if (haVintoSD) {
                        sdStatsPerFormato[categoria].showdownsWon += 1;
                    } else {
                        sdStatsPerFormato[categoria].showdownsLost += 1;
                    }
                }
            });
        });

        // 2. ORDINAMENTO
        // giorno, poi lo showdown giocato prima, poi il numero del match: la serie (clean, vittorie) si spezza alla prima sconfitta,
        // quindi l'ordine deve essere quello vero anche tra showdown dello stesso giorno
        const ordineShowdown = (a, b) => (dataPerElo(a.data) - dataPerElo(b.data)) || (a.quandoSD - b.quandoSD) || String(a.sdId).localeCompare(String(b.sdId), undefined, { numeric: true });
        cronologiaMatchPiatta.sort((a, b) => ordineShowdown(a, b) || (a.ordineInterno - b.ordineInterno));

        listaShowdownPartecipati.sort(ordineShowdown);

        // 3. FUNZIONE CALCOLO BADGE
        const calcolaParametriBadge = (matchList, showdownList, filtro = null, tipoFiltro = 'global') => {
            let matches = matchList;
            if (tipoFiltro === 'team') matches = matchList.filter(m => m.team === filtro);
            if (tipoFiltro === 'pokemon') matches = matchList.filter(m => teamCompositionMap[m.team]?.includes(filtro));
            
            let curWS = 0, maxWS = 0, maxWSD = "-";
            let curCS = 0, maxCS = 0, maxCSD = "-";

            matches.forEach(m => {
                if (m.vittoria) {
                    curWS++;
                    if (curWS > maxWS) { maxWS = curWS; maxWSD = m.data; }
                    if (m.punteggioAvversario === 0) {
                        curCS++;
                        if (curCS > maxCS) { maxCS = curCS; maxCSD = m.data; }
                    } else { curCS = 0; }
                } else { curWS = 0; curCS = 0; }
            });

            let sds = showdownList;
            if (tipoFiltro === 'team') sds = showdownList.filter(s => s.team === filtro);
            if (tipoFiltro === 'pokemon') sds = showdownList.filter(s => s.pokemon.includes(filtro));
            
            let curSS = 0, maxSS = 0, maxSSD = "-";
            sds.forEach(s => {
                if (s.vintoTorneo) {
                    curSS++;
                    if (curSS > maxSS) { maxSS = curSS; maxSSD = s.data; }
                } else { curSS = 0; }
            });

            return {
                wonstrike: curWS, maxwonstrike: maxWS, maxwonstrikedate: maxWSD,
                cleanstrike: curCS, maxcleanstrike: maxCS, maxcleanstrikedate: maxCSD,
                showdownstrike: curSS, maxshowdownstrike: maxSS, maxshowdownstrikedate: maxSSD,
                played: matches.length
            };
        };

        // 4. CALCOLO RANKING E TOTALIZZAZIONE PUNTI ASSOLUTI
        // Senza nessun match completo ufficiale l'allenatore non ha un Elo (0 = unranked); dal primo match parte da 1000
        let ranking = 1000;
        let totalPointsCalculated = 0;
        cronologiaMatchPiatta.forEach(m => {
            ranking += m.deltaElo;
            totalPointsCalculated += m.points; 
        });
        if (cronologiaMatchPiatta.length === 0) ranking = 0;

        // 5. SALVATAGGIO E ANALISI TEAM
        const badgeGlobali = calcolaParametriBadge(cronologiaMatchPiatta, listaShowdownPartecipati);

        let bestTeamData = { name: "-", played: 0, won: 0, lose: 0, setW: 0, setL: 0, points: 0 };
        let mostUsedData = { name: "-", played: 0 };
        let maxWinsRecord = -1;
        let maxPlayedRecord = -1;

        if (playerData.teams) {
            for (const [tId, tObj] of Object.entries(playerData.teams)) {
                const bTeam = calcolaParametriBadge(cronologiaMatchPiatta, listaShowdownPartecipati, tObj.nome, 'team');
                
                const matchDelTeam = cronologiaMatchPiatta.filter(m => m.team === tObj.nome);
                const winT = matchDelTeam.filter(m => m.vittoria).length;
                const lostT = bTeam.played - winT;
                
                const sW = matchDelTeam.reduce((acc, curr) => acc + Number(curr.setW || 0), 0);
                const sL = matchDelTeam.reduce((acc, curr) => acc + Number(curr.setL || 0), 0);
                const ptsT = matchDelTeam.reduce((acc, curr) => acc + Number(curr.points || 0), 0);

                await db.ref(`players/${pId}/teams/${tId}/stats`).update({ 
                    played: bTeam.played, 
                    won: winT, 
                    lost: lostT,
                    setW: sW,
                    setL: sL,
                    points: ptsT
                });
                
                await db.ref(`players/${pId}/teams/${tId}/badges`).set(bTeam);

                if (winT > maxWinsRecord) {
                    maxWinsRecord = winT;
                    bestTeamData = { 
                        name: tObj.nome, 
                        played: bTeam.played, 
                        won: winT, 
                        lose: lostT, 
                        setW: sW, 
                        setL: sL, 
                        points: ptsT 
                    };
                }

                if (bTeam.played > maxPlayedRecord) {
                    maxPlayedRecord = bTeam.played;
                    mostUsedData = { name: tObj.nome, played: bTeam.played };
                }
            }
        }

        // --- 5B. USO REALE DI TIPI E POKÉMON (per i titoli) ---
        // Tipi delle specie scese in campo nei set giocati sul sito (una ricerca per specie, poi in cache)
        const tipiSpecie = {};
        await Promise.all(specieSceseInCampo(cronologiaMatchPiatta).map(async specie => {
            tipiSpecie[specie] = await ottieniTipiDaPokeAPI(specie);
        }));
        const uso = calcolaUsoPokemon(
            cronologiaMatchPiatta,
            specie => tipiSpecie[specie] || [],
            team => ({ specie: teamCompositionMap[team] || [], tipi: teamTypesMap[team] || [] })
        );
        const typeUsage = uso.tipi;
        const pokemonUsage = uso.specie;

        // --- AGGREGAZIONE PARAMETRI PER SINGOLO FORMATO ---
        const formatsStats = {};

        cronologiaMatchPiatta.forEach(m => {
            const cat = m.categoria || "Standard";
            
            if (!formatsStats[cat]) {
                formatsStats[cat] = { 
                    played: 0, won: 0, lost: 0, setW: 0, setL: 0, points: 0,
                    showdownsPlayed: 0, showdownsWon: 0, showdownsLost: 0 
                };
            }

            formatsStats[cat].played += 1;
            formatsStats[cat].won += (m.vittoria ? 1 : 0);
            formatsStats[cat].lost += (m.vittoria ? 0 : 1);
            formatsStats[cat].setW += Number(m.setW || 0);
            formatsStats[cat].setL += Number(m.setL || 0);
            formatsStats[cat].points += Number(m.points || 0);
        });

        // Iniettiamo i conteggi degli Showdown calcolati al punto 1 nel rispettivo formato dentro formatsStats
        Object.entries(sdStatsPerFormato).forEach(([cat, sdData]) => {
            if (formatsStats[cat]) {
                formatsStats[cat].showdownsPlayed = sdData.showdownsPlayed;
                formatsStats[cat].showdownsWon = sdData.showdownsWon;
                formatsStats[cat].showdownsLost = sdData.showdownsLost;
                // il punto bonus per ogni showdown vinto (come nei punti totali e nella classifica della stagione): senza, la classifica del formato in Formats era più bassa
                formatsStats[cat].points += sdData.showdownsWon;
            }
        });

        // le Cup si sommano al formato (solo qui)
        Object.entries(formatiCup).forEach(([cat, c]) => {
            const f = formatsStats[cat] || (formatsStats[cat] = { played: 0, won: 0, lost: 0, setW: 0, setL: 0, points: 0, showdownsPlayed: 0, showdownsWon: 0, showdownsLost: 0 });
            Object.keys(c).forEach(k => { f[k] = (f[k] || 0) + c[k]; });
        });

        // Calcolo Pokemon Badges
        const allPokemon = [...new Set(Object.values(teamCompositionMap).flat())];
        const pkmBadges = {};
        allPokemon.forEach(pkm => {
            pkmBadges[chiaveFirebase(pkm)] = calcolaParametriBadge(cronologiaMatchPiatta, listaShowdownPartecipati, pkm, 'pokemon');
        });
        // un problema nei badge dei Pokémon non deve fermare il resto (punti, vittorie, statistiche dei team)
        try {
            await db.ref(`players/${pId}/pokemon-badges`).set(pkmBadges);
        } catch (e) {
            console.error(`⚠️ Badge dei Pokémon non salvati per ${pId}:`, e.message);
        }

        // Calcolo Best Format e caricamento dei relativi Showdown vinti/giocati/persi
        let bestFormatName = "-";
        let bestFormatWon = 0;
        let bestFormatLose = 0;
        let maxWinsF = -1;
        
        let bestFormatSDPlayed = 0;
        let bestFormatSDWon = 0;
        let bestFormatSDLost = 0;

        Object.entries(statsLeaderboard.formats).forEach(([fName, fStats]) => { 
            if (fStats.won > maxWinsF) { 
                maxWinsF = fStats.won; 
                bestFormatName = fName;
                bestFormatWon = fStats.won;
                bestFormatLose = fStats.lost;
                
                const fSD = sdStatsPerFormato[fName] || {};
                bestFormatSDPlayed = fSD.showdownsPlayed || 0;
                bestFormatSDWon = fSD.showdownsWon || 0;
                bestFormatSDLost = fSD.showdownsLost || 0;
            } 
        });

        // 6. SALVATAGGIO FINALE STATS GLOBALI
        await db.ref(`players/${pId}/stats`).update({
            'formats-stats': formatsStats, 
            'individual-stats': {
                played: statsLeaderboard.won + statsLeaderboard.lost,
                won: statsLeaderboard.won,
                lost: statsLeaderboard.lost,
                setW: statsLeaderboard.setW,
                setL: statsLeaderboard.setL,
                points: totalPointsCalculated + globalShowdownsWon,
                ranking: ranking,
                showdownsPlayed: globalShowdownsPlayed,
                showdownsWon: globalShowdownsWon,
                showdownsLost: globalShowdownsLost,
                format: { 
                    'format-name': bestFormatName,
                    'format-won': bestFormatWon,
                    'format-lose': bestFormatLose,
                    'format-showdownsPlayed': bestFormatSDPlayed,
                    'format-showdownsWon': bestFormatSDWon,
                    'format-showdownsLost': bestFormatSDLost
                }
            },
            'team-stats': {
                bestteam: bestTeamData,
                mostusedteam: mostUsedData,
                typeusage: typeUsage,
                pokemonusage: pokemonUsage
            },
            'badges': badgeGlobali
        });

        console.log(`✅ Recalculation completed for ${pId} with Showdown data per format (excluding beta).`);
        svuotaCachePagine();

    } catch (err) {
        console.error("❌ Critical error in recalculation:", err);
    }
}

async function aggiornaLeaderboard(stagione) {
    try {
        // 1. Recupero dati necessari
        const showdownsSnap = await db.ref(`seasons/${stagione}/showdowns`).once('value');
        const showdowns = showdownsSnap.val() || {};
        
        const playersRegistrySnap = await db.ref(`players`).once('value');
        const playersRegistry = playersRegistrySnap.val() || {};

        const stats = {}; 

        // 2. Iteriamo attraverso ogni showdown
        Object.values(showdowns).forEach(sd => {
            const matches = sd.matches || {};
            const infoSD = sd.info || {};
            const vincitoreSerieID = infoSD.vincitoreShowdown;

            // Identifichiamo i due player dello showdown per assegnare S: W/L
            // Usiamo un Set per estrarre gli ID unici dai match di questo showdown
            const playerIdsInShowdown = new Set();

            // --- A. Processamento Match Singoli ---
            Object.values(matches).forEach(m => {
                if (m.player1Id) playerIdsInShowdown.add(m.player1Id);
                if (m.player2Id) playerIdsInShowdown.add(m.player2Id);

                const pData = [
                    { id: m.player1Id, teamNomeMatch: m.team1, score: m.p1score, oppScore: m.p2score, points: m.p1points },
                    { id: m.player2Id, teamNomeMatch: m.team2, score: m.p2score, oppScore: m.p1score, points: m.p2points }
                ];

                pData.forEach(p => {
                    if (!p.id) return;
                    
                    // Inizializzazione stats estesa con sdWon e sdLost
                    if (!stats[p.id]) {
                        stats[p.id] = { 
                            won: 0, lost: 0, setW: 0, setL: 0, points: 0,
                            sdWon: 0, sdLost: 0, // <--- NUOVI CAMPI
                            teams: {}, 
                            pkmnCounter: {}, 
                            records: {
                                mostUsedTeam: { name: "", presence: 0, won: 0, lost: 0, setW: 0, setL: 0 },
                                mostUsedPokemon: { name: "-", count: 0 },
                                mvpPokemon: { name: "-", wins: 0, played: 0, lose: 0, setW: 0, setL: 0 }
                            }
                        };
                    }

                    const s = stats[p.id];
                    const isWinner = p.score > p.oppScore;

                    s.won += isWinner ? 1 : 0;
                    s.lost += isWinner ? 0 : 1;
                    s.setW += (p.score || 0);
                    s.setL += (p.oppScore || 0);
                    s.points += (p.points || 0);

                    // Stats Team e Pokemon (Logica invariata)
                    const tNome = p.teamNomeMatch;
                    if (tNome) {
                        if (!s.teams[tNome]) s.teams[tNome] = { played: 0, won: 0, lost: 0, setW: 0, setL: 0 };
                        const st = s.teams[tNome];
                        st.played += 1;
                        st.won += isWinner ? 1 : 0;
                        st.lost += isWinner ? 0 : 1;
                        st.setW += (p.score || 0);
                        st.setL += (p.oppScore || 0);
                    }

                    const playerEntry = playersRegistry[p.id];
                    if (playerEntry && playerEntry.teams && tNome) {
                        const teamTrovato = Object.values(playerEntry.teams).find(t => t.nome === tNome);
                        if (teamTrovato && teamTrovato.pokemon) {
                            const nomiUnici = new Set();
                            Object.values(teamTrovato.pokemon).forEach(pObj => {
                                if (pObj && pObj.nome) nomiUnici.add(pObj.nome);
                            });
                            nomiUnici.forEach(nPkmn => {
                                if (!s.pkmnCounter[nPkmn]) s.pkmnCounter[nPkmn] = { count: 0, wins: 0, setW: 0, setL: 0 };
                                s.pkmnCounter[nPkmn].count += 1;
                                if (isWinner) s.pkmnCounter[nPkmn].wins += 1;
                                s.pkmnCounter[nPkmn].setW += (p.score || 0);
                                s.pkmnCounter[nPkmn].setL += (p.oppScore || 0);
                            });
                        }
                    }
                });
            });

            // --- B. Assegnazione S: W/L (Showdown Vinti/Persi) ---
            if (vincitoreSerieID && playerIdsInShowdown.has(vincitoreSerieID)) {
                // Chi ha vinto lo showdown
                if (stats[vincitoreSerieID]) {
                    stats[vincitoreSerieID].points += 1; // Punto bonus
                    stats[vincitoreSerieID].sdWon += 1;  // Vittoria Showdown
                }

                // Chi ha perso lo showdown
                playerIdsInShowdown.forEach(pid => {
                    if (pid !== vincitoreSerieID && stats[pid]) {
                        stats[pid].sdLost += 1; // Sconfitta Showdown
                    }
                });
            }
        });

        // 3. Elaborazione Record Finali (Invariata)
        for (const pid in stats) {
            const s = stats[pid];
            const getWinRate = (w, tot) => tot > 0 ? (w / tot) : 0;

            let bestT = { name: "", presence: -1, winRate: -1 };
            for (const [tn, td] of Object.entries(s.teams)) {
                const wr = getWinRate(td.won, td.played);
                if (td.played > bestT.presence || (td.played === bestT.presence && wr > bestT.winRate)) {
                    bestT = { name: tn, presence: td.played, winRate: wr };
                }
            }
            if (bestT.name) {
                const b = s.teams[bestT.name];
                s.records.mostUsedTeam = { name: bestT.name, presence: b.played, won: b.won, lost: b.lost, setW: b.setW, setL: b.setL };
            }

            let topPk = { name: "-", count: -1, winRate: -1 };
            let topMv = { name: "-", wins: -1, winRate: -1, data: null, setRate: -1 };
            for (const [pkName, pkData] of Object.entries(s.pkmnCounter)) {
                const wr = getWinRate(pkData.wins, pkData.count);
                const sr = getWinRate(pkData.setW, (pkData.setW + pkData.setL));
                if (pkData.count > topPk.count || (pkData.count === topPk.count && wr > topPk.winRate)) {
                    topPk = { name: pkName, count: pkData.count, winRate: wr };
                }
                if (pkData.wins > topMv.wins || (pkData.wins === topMv.wins && wr > topMv.winRate) || (pkData.wins === topMv.wins && wr === topMv.winRate && sr > topMv.setRate)) {
                    topMv = { name: pkName, wins: pkData.wins, winRate: wr, setRate: sr, data: pkData };
                }
            }
            s.records.mostUsedPokemon = { name: topPk.name, count: topPk.count };
            if (topMv.data) {
                s.records.mvpPokemon = { 
                    name: topMv.name, wins: topMv.wins, played: topMv.data.count,
                    lose: topMv.data.count - topMv.data.wins, setW: topMv.data.setW, setL: topMv.data.setL
                };
            }
            delete s.pkmnCounter; 
            // i team sono salvati con il nome come chiave: senza i caratteri che Firebase non accetta
            s.teams = Object.fromEntries(Object.entries(s.teams).map(([nome, dati]) => [chiaveFirebase(nome), dati]));
        }

        // 4. Salvataggio finale
        await db.ref(`seasons/${stagione}/leaderboard`).set(stats);
        console.log(`Leaderboard aggiornata con Bonus e SD W/L per: ${stagione}`);

    } catch (e) {
        console.error("Error recalculation leaderboard:", e);
    }
}