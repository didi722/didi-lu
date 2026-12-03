// =====================================================
// PALESTRA — Poké-Tournament
//
// La palestra di un allenatore: tre format, un team del suo Box per ognuno, l'ordine in cui si affrontano e un vantaggio per format
// che si attiva a inizio partita. Chi la sfida porta un suo team per ogni format e li affronta di fila contro la CPU (che gioca i team
// della palestra): se perde una partita si ricomincia da capo. Le battaglie sono sempre doppie, portando 6 e scegliendo 4.
//
// Dati (players/<id>/info/palestra):  { tappe: [ { formato: <chiave del regolamento>, categoria: <nome del format>, team: <id del team nel Box>, vantaggio: <id>, personalita?: <id> } x3 ] }
// (in ordine: la prima tappa si affronta per prima). I team seguono il Box: se si modificano, cambia anche la palestra. `personalita` (facoltativa) è lo stile con cui la CPU gioca
// quella tappa (cpu-personalita.js); senza, la CPU sceglie da sola quello che somiglia di più a come l'hai allenata.
//
//   Palestra.VANTAGGI                      il catalogo dei vantaggi: { id, tipo: 'campo' | 'boost', nome, descr, gen (generazione minima) ... }
//   Palestra.vantaggiPer(gen)              quelli che esistono in quella generazione
//   Palestra.perId(id)
//   Palestra.eDoppio(regolamento)          il format si gioca in doppio? (la palestra ammette solo quelli)
//   Palestra.tappeDi(config)               le tre tappe in ordine, anche se Firebase le ha date come oggetto (con `personalita` solo se il capopalestra ne ha scelta una)
//   Palestra.problemi(config, { regolamenti, teams })   cosa non va nella configurazione ([] se è a posto)
//   Palestra.pianoAllenamento(bozza, salvata, progressoDi)   l'allenamento della CPU tappa per tappa per il pannello "Train CPU": { tappe: [{ i, team, percento, livello, allenabile, perche }], totale, prossima }
//   Palestra.urlAllenamento(tappa, team)   l'indirizzo della partita di allenamento di una tappa (battle.html?cpu=1&allenamento=<tappa>&team=<id>)
//   Palestra.nuovaSfida(squadre) / avanza(sfida) / azzera(sfida) / finita(sfida)   lo stato di chi sfida (puro)
//   Palestra.chiaveSfida / leggiSfida / salvaSfida   i progressi di chi sfida, nel suo browser (localStorage passato da fuori)
//   Palestra.applica(battle, vantaggio)    applica il vantaggio a una battaglia del simulatore appena iniziata (prima del turno 1), annunciandolo nel log
//   Palestra.proteggi(battle, vantaggio)   i boost del vantaggio non si abbassano per abilità (da chiamare appena creata la partita)
//   Palestra.testoAnnuncio(vantaggio, gen) il testo che avvisa chi sfida del vantaggio
//   Palestra.temaPalestra(aspetto, PaginaPubblica, Cosmetici)   colori, sfondo ed effetti della palestra in battaglia (dalla pagina pubblica del capopalestra)
//   Palestra.aspettoCapo(info, shiny)      l'aspetto del capopalestra (colore, avatar, pagina, aura, effetti, compagno, canzone) da players/<id>/info: lo stesso per la scelta dei team (palestra.html) e il simulatore
//   Palestra.urlMusica(url)                l'indirizzo di una canzone, solo se è sicuro (https://, http:// o un percorso del sito); altrimenti ''
//
// Niente DOM, niente Firebase: si prova in Node (test/palestra.test.js).
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica();
    else radice.Palestra = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const TAPPE = 3;

    // Un vantaggio di campo vale per TUTTA la partita: nessuno lo può togliere né sostituire (Drizzle non spegne il sole, un altro Trick Room non annulla il primo, Psychic Surge non
    // cancella il campo erboso...). Uno di boost alza le statistiche dei due Pokémon in campo all'inizio e le abilità (Intimidate...) non le possono abbassare, le mosse sì.
    // `cond`: l'id della condizione del simulatore; `dove`: 'meteo' | 'terreno' | 'campo' (effetto che vale per tutti) | 'lato' (solo per la palestra); `gen`: generazione minima.
    const VANTAGGI = [
        { id: 'tailwind', tipo: 'campo', icona: '🌪️', nome: 'Tailwind', descr: 'Tailwind on the gym side, all battle long', annuncio: "A roaring tailwind blows behind the gym's team for the whole battle: its Pokémon are twice as fast, and nothing can stop it!", cond: 'tailwind', dove: 'lato', gen: 4 },
        { id: 'rain', tipo: 'campo', icona: '🌧️', nome: 'Rain', descr: 'Rain all battle long', annuncio: 'Rain pours over the arena for the whole battle. Water moves get stronger, Fire moves get soaked, and nobody can change the weather!', cond: 'raindance', dove: 'meteo', gen: 2 },
        { id: 'sun', tipo: 'campo', icona: '☀️', nome: 'Sun', descr: 'Harsh sunlight all battle long', annuncio: 'The sun blazes over the arena for the whole battle. Fire moves get stronger, Water moves fizzle, and nobody can change the weather!', cond: 'sunnyday', dove: 'meteo', gen: 2 },
        { id: 'sand', tipo: 'campo', icona: '🏜️', nome: 'Sandstorm', descr: 'A sandstorm all battle long', annuncio: 'A sandstorm sweeps the arena for the whole battle. Everyone except Rock, Ground and Steel gets battered every turn, and nobody can change the weather!', cond: 'sandstorm', dove: 'meteo', gen: 2 },
        { id: 'snow', tipo: 'campo', icona: '❄️', nome: 'Snow / Hail', descr: 'Snow (Hail before Gen 9) all battle long', annuncio: 'A blizzard rolls over the arena for the whole battle. Ice types toughen up, Blizzard never misses, and nobody can change the weather!', annuncioAntica: 'A hailstorm pelts the arena for the whole battle. Everyone except Ice types gets battered every turn, Blizzard never misses, and nobody can change the weather!', cond: 'snowscape', condAntica: 'hail', dove: 'meteo', gen: 3 },
        { id: 'electric', tipo: 'campo', icona: '⚡', nome: 'Electric Terrain', descr: 'Electric Terrain all battle long', annuncio: 'The floor crackles with Electric Terrain for the whole battle: grounded Electric moves hit harder, nobody can fall asleep, and no other terrain can take its place!', cond: 'electricterrain', dove: 'terreno', gen: 6 },
        { id: 'grassy', tipo: 'campo', icona: '🌿', nome: 'Grassy Terrain', descr: 'Grassy Terrain all battle long', annuncio: 'Grass sprouts across the arena for the whole battle: grounded Grass moves hit harder, grounded Pokémon heal a little each turn, and no other terrain can take its place!', cond: 'grassyterrain', dove: 'terreno', gen: 6 },
        { id: 'psychic', tipo: 'campo', icona: '🔮', nome: 'Psychic Terrain', descr: 'Psychic Terrain all battle long', annuncio: 'A strange aura fills the arena for the whole battle: grounded Psychic moves hit harder, priority moves are blocked, and no other terrain can take its place!', cond: 'psychicterrain', dove: 'terreno', gen: 7 },
        { id: 'misty', tipo: 'campo', icona: '🌫️', nome: 'Misty Terrain', descr: 'Misty Terrain all battle long', annuncio: 'A soft mist covers the arena for the whole battle: grounded Pokémon cannot be put into a status condition, Dragon moves are weakened, and no other terrain can take its place!', cond: 'mistyterrain', dove: 'terreno', gen: 6 },
        { id: 'trickroom', tipo: 'campo', icona: '🌀', nome: 'Trick Room', descr: 'Trick Room all battle long', annuncio: 'The arena twists into a Trick Room for the whole battle: the slowest Pokémon move first, and using Trick Room again will not undo it!', cond: 'trickroom', dove: 'campo', gen: 4 },
        { id: 'boost-att', tipo: 'boost', icona: '🗡️', nome: '+2 Attack & Sp. Atk', descr: '+2 Attack and Special Attack to the gym leads', annuncio: "The gym's lead Pokémon step in fired up: +2 Attack and +2 Sp. Atk from the very first turn. Abilities like Intimidate can't bring them down!", boost: { atk: 2, spa: 2 }, gen: 1 },
        { id: 'boost-dif', tipo: 'boost', icona: '🛡️', nome: '+2 Defense & Sp. Def', descr: '+2 Defense and Special Defense to the gym leads', annuncio: "The gym's lead Pokémon step in armoured up: +2 Defense and +2 Sp. Def from the very first turn. Abilities can't bring them down!", boost: { def: 2, spd: 2 }, gen: 1 },
        { id: 'boost-vel', tipo: 'boost', icona: '💨', nome: '+2 Speed', descr: '+2 Speed to the gym leads', annuncio: "The gym's lead Pokémon step in at full tilt: +2 Speed from the very first turn. Abilities can't slow them down!", boost: { spe: 2 }, gen: 1 }
    ];
    const perId = id => VANTAGGI.find(v => v.id === id) || null;
    const vantaggiPer = gen => VANTAGGI.filter(v => v.gen <= (Number(gen) || 9));

    /** Il testo che avvisa chi sfida del vantaggio (`gen`: la generazione del format, per la neve che prima era grandine) */
    function testoAnnuncio(vantaggio, gen) {
        const v = typeof vantaggio === 'string' ? perId(vantaggio) : vantaggio;
        if (!v) return '';
        return v.annuncioAntica && (Number(gen) || 9) < 9 ? v.annuncioAntica : v.annuncio;
    }

    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

    /** La generazione di un regolamento, come la legge il sito (team-sito.js, generazioneFormato): genRuleValue, o vgcGen ("Gen 8"), o 9 */
    function generazioneDi(r) {
        const c = r || {};
        return parseInt(c.genRuleValue, 10) || parseInt(String(c.vgcGen || '').replace(/\D/g, ''), 10) || 9;
    }

    /** Il format si gioca in doppio? (stessa regola di formatoSimulatore in team-sito.js: il doppio esiste dalla Gen 3; il Random non conta) */
    function eDoppio(regolamento) {
        const r = regolamento || {};
        if (/random/i.test(String(r.categoria || r.nome || ''))) return false;
        const struttura = String(r.strutturaSito || 'custom').toLowerCase().trim();
        if (struttura === 'fanta') return false;      // il fantateam si compone prima del match: la palestra ha i team del Box
        const doppio = struttura === 'vgc'
            ? !String(r.vgcFormat || 'doubles').toLowerCase().startsWith('singles')
            : r.battleStyle === 'doubles';
        return !!doppio && generazioneDi(r) >= 3;
    }

    const valori = x => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.keys(x).sort((a, b) => num(a) - num(b)).map(k => x[k]) : []);

    /** Le tre tappe in ordine: [{ formato, categoria, team, vantaggio, personalita? }] (anche se Firebase ha dato un oggetto) */
    function tappeDi(config) {
        return valori(config && config.tappe).filter(t => t && typeof t === 'object').slice(0, TAPPE).map(t => ({
            formato: String(t.formato || ''), categoria: String(t.categoria || ''), team: String(t.team || ''), vantaggio: String(t.vantaggio || ''),
            ...(t.personalita ? { personalita: String(t.personalita) } : {})
        }));
    }

    /**
     * Quanto è allenata la CPU della palestra, tappa per tappa (i dati sono quelli del copione di ogni team: cpu-copione.js). `bozza`: le tre tappe come le sta modificando chi la costruisce;
     * `salvata`: la palestra com'è salvata (config); `progressoDi(idTeam)`: { percento, livello } di quel team (o null se non si sa). Una tappa si può allenare se ha un team e la palestra
     * salvata ha lo stesso team nella stessa tappa (la partita di allenamento parte da lì); `perche` dice cosa manca: 'pick-team' o 'save-first'. `totale` è la media delle tappe,
     * `prossima` la tappa allenabile più indietro (-1 se nessuna): è quella che parte con il tasto grande.
     */
    function pianoAllenamento(bozza, salvata, progressoDi) {
        const salvate = tappeDi(salvata);
        const tappe = Array.from({ length: TAPPE }, (_, i) => {
            const t = (bozza && bozza[i]) || {};
            const team = t.team ? String(t.team) : '';
            const p = team && typeof progressoDi === 'function' ? progressoDi(team) : null;
            const percento = p && Number.isFinite(p.percento) ? Math.max(0, Math.min(100, Math.round(p.percento))) : 0;
            const salvato = !!team && !!salvate[i] && salvate[i].team === team;
            return { i, team, percento, livello: (p && p.livello) || 'nuova', allenabile: salvato, perche: !team ? 'pick-team' : salvato ? '' : 'save-first' };
        });
        const totale = Math.round(tappe.reduce((s, x) => s + x.percento, 0) / TAPPE);
        const da = tappe.filter(x => x.allenabile).sort((a, b) => a.percento - b.percento || a.i - b.i)[0];
        return { tappe, totale, prossima: da ? da.i : -1 };
    }

    /** La partita di allenamento di una tappa (battle-ui.js: preparaAllenamento): il tuo team contro la CPU, che guarda come lo giochi */
    const urlAllenamento = (tappa, team) => `battle.html?cpu=1&allenamento=${Math.max(0, Math.floor(Number(tappa)) || 0)}&team=${encodeURIComponent(String(team || ''))}`;

    /**
     * Cosa non va in una configurazione (testi per chi la imposta); [] se è a posto.
     * `regolamenti`: l'oggetto regolamenti di Firebase; `teams`: l'oggetto o l'elenco dei team del Box di chi la imposta (con id).
     */
    function problemi(config, { regolamenti = {}, teams = {} } = {}) {
        const out = [];
        const tappe = tappeDi(config);
        if (tappe.length !== TAPPE) return [`The gym needs ${TAPPE} formats, one team and one advantage for each.`];
        const elencoTeam = Array.isArray(teams) ? teams : Object.entries(teams || {}).map(([id, t]) => ({ id, ...(t || {}) }));
        const visti = new Set();
        tappe.forEach((t, i) => {
            const n = i + 1;
            const r = regolamenti && regolamenti[t.formato];
            if (!r) { out.push(`Stage ${n}: pick a format.`); return; }
            if (visti.has(t.formato)) out.push(`Stage ${n}: this format is already in the gym.`);
            visti.add(t.formato);
            if (!eDoppio(r)) out.push(`Stage ${n}: only doubles formats are allowed.`);
            const team = elencoTeam.find(x => x && x.id === t.team);
            if (!team) out.push(`Stage ${n}: pick a team from your Box.`);
            else if (String(team.categoria || team.category || '').toLowerCase().trim() !== String(r.categoria || '').toLowerCase().trim()) out.push(`Stage ${n}: that team is not for this format.`);
            const v = perId(t.vantaggio);
            if (!v) out.push(`Stage ${n}: pick an advantage.`);
            else if (v.gen > generazioneDi(r)) out.push(`Stage ${n}: ${v.nome} doesn't exist in this format's generation.`);
        });
        return out;
    }

    // ---- lo stato di chi sfida ------------------------------------------------------------------
    /** Una sfida nuova: i team che lo sfidante porta (uno per tappa) e nessuna tappa vinta */
    const nuovaSfida = squadre => ({ squadre: (squadre || []).slice(0, TAPPE).map(String), vinte: 0 });
    const finita = sfida => !!sfida && sfida.vinte >= TAPPE;
    /** Vinta una tappa: si passa alla prossima */
    const avanza = sfida => ({ ...sfida, vinte: Math.min(TAPPE, (sfida.vinte || 0) + 1) });
    /** Persa (o pareggiata) una tappa: da capo, con gli stessi team */
    const azzera = sfida => ({ ...sfida, vinte: 0 });

    /** Dove chi sfida tiene i progressi (nel suo browser): una sfida per ogni coppia sfidante/palestra */
    const chiaveSfida = (sfidante, palestra) => `palestra:${String(sfidante).toLowerCase().trim()}:${String(palestra).toLowerCase().trim()}`;
    function leggiSfida(storage, chiave) {
        try {
            const j = JSON.parse(storage.getItem(chiave));
            if (j && Array.isArray(j.squadre)) return { squadre: j.squadre.slice(0, TAPPE).map(String), vinte: Math.max(0, Math.min(TAPPE, num(j.vinte))) };
        } catch (e) { /* nessuna sfida salvata */ }
        return null;
    }
    function salvaSfida(storage, chiave, sfida) { try { storage.setItem(chiave, JSON.stringify(sfida)); } catch (e) { /* senza: si riparte dalla prima tappa */ } }

    // ---- l'aspetto della palestra in battaglia -------------------------------------------------------
    /**
     * Come deve sembrare la palestra di un allenatore nel simulatore: i colori, lo sfondo e gli effetti della sua pagina pubblica (players/<id>/info: color, pagina, aura,
     * effettoNome, effettoPalco). `PaginaPubblica` e `Cosmetici` sono i moduli del sito (passati da fuori: questo file non dipende da loro). Ritorna
     *   { variabili: { '--pp-*': ..., '--pal-*': ... } (da scrivere sul <html>), colore, avatar, aura: {id, colore} | null, effettoNome, effettoPalco, scritta (testo del nome gigante o ''), scorre,
     *     font (il nome del suo carattere su Google Fonts, da caricare: uno della lista di PaginaPubblica.FONT) }
     * Qualunque cosa ci sia nel database passa dalle liste di scelte ammesse di PaginaPubblica.normalizza e dal catalogo dei cosmetici: niente testo libero arriva al CSS.
     */
    function temaPalestra(aspetto, PaginaPubblica, Cosmetici) {
        const a = aspetto || {};
        const P = PaginaPubblica;
        const colore = P.esadecimale(a.colore, '#ff7b6b');
        const config = P.normalizza(a.pagina);
        const sf = P.sfondoCss(config.sfondo, colore);
        const variabili = Object.assign({}, P.variabiliCss(config, colore), {
            '--pal-colore': colore,
            '--pal-colore-ink': P.inchiostroSu(colore),
            '--pal-cielo-a': P.mescola(sf.colore, P.luminanza(sf.colore) < 0.3 ? 0.14 : -0.1),
            '--pal-cielo-b': P.mescola(sf.colore, P.luminanza(sf.colore) < 0.3 ? 0.3 : 0.55),
            '--pal-pavimento-a': P.mescola(sf.colore, P.luminanza(sf.colore) < 0.3 ? 0.12 : -0.2),
            '--pal-pavimento-b': P.mescola(sf.colore, P.luminanza(sf.colore) < 0.3 ? -0.2 : -0.5)
        });
        const cosmetico = (id, tipo) => { const c = Cosmetici && Cosmetici.perId ? Cosmetici.perId(id) : null; return c && c.tipo === tipo ? c : null; };
        const aura = cosmetico(a.aura, 'aura');
        const nome = cosmetico(a.effettoNome, 'nome');
        const palco = cosmetico(a.effettoPalco, 'palco');
        const carattere = P.FONT && P.FONT[config.carta.font];
        return {
            variabili, colore,
            font: carattere && carattere.nome ? carattere.nome : '',
            avatar: typeof a.avatar === 'string' ? a.avatar : '',
            aura: aura ? { id: aura.id, colore: aura.colore || colore } : null,
            effettoNome: nome ? nome.id : null,
            effettoPalco: palco ? palco.id : null,
            scritta: config.sfondo.scritta ? 'on' : '',
            scorre: !!config.sfondo.animato && sf.periodo > 0,
            inchiostro: P.inchiostroSu(sf.colore)
        };
    }

    /**
     * L'indirizzo di una canzone (players/<id>/info/musicaPreferita) buono da dare a un <audio>: un indirizzo http(s) o un percorso del sito, mai javascript:, data: o testo con virgolette
     * e spazi. Il valore lo scrive il server, ma passa dal database: nel dubbio si tace.
     */
    function urlMusica(url) {
        if (typeof url !== 'string') return '';
        const u = url.trim();
        if (!u || u.length > 600 || /[\s<>"'`\\]/.test(u)) return '';
        if (/^https?:\/\/[^/]/i.test(u)) return u;
        if (/^[a-z0-9_\-./%()]+$/i.test(u) && !/^[a-z][a-z0-9+.-]*:/i.test(u) && !u.includes('..') && !u.startsWith('/')) return u;
        return '';
    }

    /**
     * Com'è fatto il capopalestra, da players/<id>/info: colore, avatar, pagina pubblica, aura, effetti del nome e del palco, il Pokémon compagno (shiny se `shiny`) e la sua canzone
     * ({ url, nome } o null). La scelta dei team (palestra.html) e il simulatore (team-sito.js) lo leggono da qui, così la palestra si vede e si sente uguale. temaPalestra ne ricava i colori.
     */
    function aspettoCapo(info, shiny) {
        const i = info || {};
        const url = urlMusica(i.musicaPreferita);
        return {
            colore: i.color, avatar: i.avatar, pagina: i.pagina, aura: i.aura, effettoNome: i.effettoNome, effettoPalco: i.effettoPalco,
            compagno: i.pkmPreferito ? { nome: String(i.pkmPreferito), shiny: !!shiny } : null,
            musica: url ? { url, nome: String(i.musicName || '').slice(0, 80) } : null
        };
    }

    // ---- il simulatore -----------------------------------------------------------------------------
    /** Gli id delle condizioni del simulatore che un vantaggio di campo tiene fisse (per scrivere "all battle" invece dei turni che restano) */
    function condizioniFisse(vantaggio) {
        const v = typeof vantaggio === 'string' ? perId(vantaggio) : vantaggio;
        return v && v.tipo === 'campo' ? [v.cond, v.condAntica].filter(Boolean) : [];
    }

    /**
     * Applica il vantaggio a una battaglia del simulatore (Battle di @pkmn/sim) i cui Pokémon sono già in campo ma il turno 1 non è ancora cominciato.
     * Il lato della palestra è `lato` ('p2' di solito). Ritorna { ok } (ok: false se il vantaggio non esiste in quella generazione).
     * Gli effetti di campo partono come se nessuno li avesse attivati, durano tutta la partita (durata 0 = infinita) e non si possono più togliere né sostituire; i boost vanno ai
     * Pokémon in campo della palestra e le abilità (Intimidate...) non possono abbassarli, le mosse sì.
     * Prima dell'effetto scrive nel log una riga che lo annuncia ("GYM ADVANTAGE: ..."), così chi sfida non se lo perde: `nome` è il nome della palestra.
     */
    function applica(battle, vantaggio, lato = 'p2', nome = '', opzioni = {}) {
        const v = typeof vantaggio === 'string' ? perId(vantaggio) : vantaggio;
        if (!battle || !v) return { ok: false };
        const side = battle.sides.find(s => s.id === lato);
        const attivi = side ? side.active.filter(p => p && !p.fainted) : [];
        const fonte = attivi[0];
        if (!fonte) return { ok: false };
        // `opzioni.formato`: l'effetto è una regola del formato (vale per tutti, in ogni partita di quel formato), non un vantaggio di una palestra
        const annuncia = () => battle.add('-message', opzioni.formato
            ? `${v.icona || '🏟️'} FORMAT RULE: ${v.nome}! ${testoAnnuncio(v, battle.gen)}`
            : `${v.icona || '🏟️'} GYM ADVANTAGE${nome ? ` · ${String(nome).replace(/[|\r\n]+/g, ' ')}'s gym` : ''}: ${v.nome}! ${testoAnnuncio(v, battle.gen)}`);
        if (v.tipo === 'boost') {
            // i boost arrivano a ogni Pokémon della palestra che entra in campo (proteggi li installa); qui, se non c'era ancora, ai due d'apertura
            if (!battle.gymBoostAttivo) { proteggi(battle, v, lato, nome); battle.gymAnnuncia(); for (const p of attivi) boostaIngresso(battle, v, p); }
            return { ok: true };
        }
        const gen = battle.gen || 9;
        if (v.gen > gen && !opzioni.formato) return { ok: false };       // il simulatore ha i dati di tutte le generazioni, ma l'effetto in quella non esisteva (nei formati custom la scelta è libera)
        const cond = v.condAntica && gen < 9 && !opzioni.formato ? v.condAntica : v.cond;
        const esiste = battle.dex.conditions.get(cond);
        if (!esiste || !esiste.exists) return { ok: false };
        annuncia();
        const field = battle.field;
        if (v.dove === 'meteo') {
            field.setWeather(cond, fonte);
            if (field.weatherState) field.weatherState.duration = 0;
            // niente più cambi di meteo (Drizzle, Rain Dance, Sunny Day...) né fine anticipata
            field.setWeather = () => false;
            field.clearWeather = () => false;
            // nemmeno un'abilità (Air Lock, Cloud Nine) lo mette a tacere: il meteo fisso agisce sempre (il simulatore lo ferma con suppressingWeather)
            field.suppressingWeather = () => false;
        } else if (v.dove === 'terreno') {
            field.setTerrain(cond, fonte);
            if (field.terrainState) field.terrainState.duration = 0;
            field.setTerrain = () => false;
            field.clearTerrain = () => false;
        } else if (v.dove === 'campo') {
            field.addPseudoWeather(cond, fonte);
            const st = field.pseudoWeather && field.pseudoWeather[cond];
            if (st) st.duration = 0;
            // un secondo Trick Room di solito annulla il primo: qui non succede
            const togli = field.removePseudoWeather.bind(field);
            field.removePseudoWeather = id => (String(id).replace(/[^a-z0-9]/gi, '').toLowerCase() === cond ? false : togli(id));
        } else {
            side.addSideCondition(cond, fonte);
            const st = side.sideConditions && side.sideConditions[cond];
            if (st) st.duration = 0;
            const togli = side.removeSideCondition.bind(side);
            side.removeSideCondition = id => (String(id).replace(/[^a-z0-9]/gi, '').toLowerCase() === cond ? false : togli(id));
        }
        return { ok: true };
    }

    // ---------------------------------------------------------------- gli effetti di campo come regola di un formato
    // Un formato custom (regolamenti/<id>.campoFisso: lista di id) può tenere fisso per tutta la partita un meteo, un terreno e/o il Trick Room: gli stessi effetti dei vantaggi
    // di campo della palestra, ma per tutti e due i lati e in ogni partita di quel formato (online, amichevoli, contro la CPU). Il Tailwind (di un lato solo) e i boost non ci sono.
    // Qui la generazione del formato non conta: Neve (Snowscape) e Grandine (Hail) sono due scelte a parte, sempre disponibili.
    const CAMPI_FORMATO = [
        ...VANTAGGI.filter(v => v.tipo === 'campo' && v.dove !== 'lato' && v.id !== 'snow'),
        { id: 'snow', tipo: 'campo', icona: '❄️', nome: 'Snow', descr: 'Snow (Snowscape) all battle long', annuncio: VANTAGGI.find(v => v.id === 'snow').annuncio, cond: 'snowscape', dove: 'meteo', gen: 1 },
        { id: 'hail', tipo: 'campo', icona: '🧊', nome: 'Hail', descr: 'Hail all battle long', annuncio: VANTAGGI.find(v => v.id === 'snow').annuncioAntica, cond: 'hail', dove: 'meteo', gen: 1 }
    ];
    const ORDINE_CAMPO = ['meteo', 'terreno', 'campo'];
    const campoFormatoPerId = id => CAMPI_FORMATO.find(c => c.id === String(id)) || null;

    /** Gli id validi di `regolamento.campoFisso` (lista o oggetto di Firebase), al massimo uno per meteo, uno per terreno e il Trick Room, in quest'ordine */
    function campiDelRegolamento(regolamento) {
        const grezzo = regolamento && regolamento.campoFisso;
        const lista = Array.isArray(grezzo) ? grezzo : (grezzo && typeof grezzo === 'object' ? Object.values(grezzo) : (typeof grezzo === 'string' ? [grezzo] : []));
        const scelti = {};
        for (const id of lista) {
            const v = campoFormatoPerId(id);
            if (v && !scelti[v.dove]) scelti[v.dove] = v.id;
        }
        return ORDINE_CAMPO.map(d => scelti[d]).filter(Boolean);
    }

    /**
     * Da chiamare su una Battle appena creata, prima che entrino i giocatori: al turno 1 (a Pokémon in campo) applica i campi fissi del formato. Vale uguale sul server
     * (che ricostruisce la partita a ogni scelta) e nel simulatore del browser. Con la lista vuota non fa niente.
     */
    function agganciaCampoFormato(battle, ids) {
        const lista = Array.isArray(ids) ? ids.map(campoFormatoPerId).filter(Boolean) : [];
        if (!battle || !lista.length || typeof battle.endTurn !== 'function') return;
        const originale = battle.endTurn.bind(battle);
        let fatto = false;
        battle.endTurn = function () {
            if (!fatto && this.turn === 0) {
                fatto = true;
                for (const v of lista) {
                    try { applica(this, v, 'p1', '', { formato: true }); } catch (errore) { /* un effetto che non parte non ferma la partita */ }
                }
            }
            return originale();
        };
    }

    /**
     * Da chiamare appena la partita è creata (i Pokémon d'apertura, con Intimidate, entrano in campo prima che il vantaggio parta): da lì le abilità avversarie non abbassano
     * le statistiche che il vantaggio di boost alza. Per gli altri vantaggi non fa niente. Si può chiamare più volte.
     */
    function proteggi(battle, vantaggio, lato = 'p2', nome = '') {
        const v = typeof vantaggio === 'string' ? perId(vantaggio) : vantaggio;
        if (!battle || !v || v.tipo !== 'boost' || battle.gymProtetto) return false;
        const side = battle.sides.find(s => s.id === lato);
        if (!side) return false;
        battle.gymProtetto = true;
        proteggiBoost(battle, side, Object.keys(v.boost));
        // ogni volta che un Pokémon della palestra entra in campo prende il boost (non si sommano: quando esce lo perde)
        battle.gymBoostAttivo = true;
        const host = battle.actions && typeof battle.actions.switchIn === 'function' ? battle.actions : battle;      // nelle versioni nuove del simulatore sta in battle.actions
        const entra = host.switchIn.bind(host);
        let annunciato = false;
        battle.gymAnnuncia = () => {
            if (annunciato) return;
            annunciato = true;
            battle.add('-message', `${v.icona || '🏟️'} GYM ADVANTAGE${nome ? ` · ${String(nome).replace(/[|\r\n]+/g, ' ')}'s gym` : ''}: ${v.nome}! ${testoAnnuncio(v, battle.gen)}`);
        };
        host.switchIn = function (pokemon, ...resto) {
            const esito = entra(pokemon, ...resto);
            if (pokemon && pokemon.side === side && esito !== false && !pokemon.fainted) {
                battle.gymAnnuncia();
                boostaIngresso(battle, v, pokemon);
            }
            return esito;
        };
        return true;
    }

    function boostaIngresso(battle, v, pokemon) { battle.boost(v.boost, pokemon, pokemon, null, true, true); }

    /** Le statistiche alzate dal vantaggio non scendono per colpa di un'abilità avversaria (Intimidate...): sono le abilità a contare, le mosse (Parting Shot...) le abbassano lo stesso */
    function proteggiBoost(battle, side, stat) {
        const originale = battle.boost.bind(battle);
        battle.boost = function (boost, target, source, effect, ...resto) {
            const bersaglio = target || (this.event && this.event.target);
            const chi = source || (this.event && this.event.source);
            const causa = effect || this.effect;
            if (bersaglio && bersaglio.side === side && chi && chi !== bersaglio && causa && causa.effectType === 'Ability' && boost) {
                const resta = {};
                let tolto = false;
                for (const [k, n] of Object.entries(boost)) {
                    if (n < 0 && stat.includes(k)) tolto = true;
                    else resta[k] = n;
                }
                if (tolto) {
                    this.add('-message', `${bersaglio.name}'s gym boost can't be shaken by abilities!`);
                    if (!Object.keys(resta).length) return false;
                    boost = resta;
                }
            }
            return originale(boost, target, source, effect, ...resto);
        };
    }

    return { TAPPE, VANTAGGI, CAMPI_FORMATO, campoFormatoPerId, campiDelRegolamento, agganciaCampoFormato, perId, vantaggiPer, generazioneDi, eDoppio, tappeDi, pianoAllenamento, urlAllenamento, problemi, nuovaSfida, avanza, azzera, finita, chiaveSfida, leggiSfida, salvaSfida, applica, proteggi, condizioniFisse, testoAnnuncio, temaPalestra, aspettoCapo, urlMusica };
});
