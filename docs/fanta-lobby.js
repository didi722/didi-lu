// =====================================================
// FANTAPOKÉMON — la lobby (battle.html)
//
// La fase in cui si compone il fantateam, subito prima del match. Sono due pezzi, uno sopra e uno sotto lo schermo:
//   - pannello(): lo schermo. Le regole, i crediti e il pool diviso in fasce di prezzo: dei Pokémon si vedono solo le GIF, le informazioni (mosse,
//     statistiche, EV...) stanno nel tooltip. Se il fantateam ha già giocato un match, invece, si sceglie se tenerlo o se crearne un altro;
//   - barra(): la fascia bianca sotto lo schermo (quella dove in battaglia ci sono le mosse). Qui si popola il fantateam man mano che si sceglie, e in
//     basso ci sono i tasti: indietro di una scelta, Clear (si ricomincia da capo) e Ready.
// Il pool e i controlli veri sono del server (functions/fanta-server.js, fantaPartita): qui si disegna e si conta, niente di più.
//
//   FantaLobby.conto(dati, selezione)    -> { spesa, rimasti, scelti, completa, errori } della scelta fatta finora
//   FantaLobby.acquistabile(dati, selezione, voce) -> si può comprare questo Pokémon (crediti e posti rimasti)?
//   FantaLobby.fasceDelPool(dati)        -> [{ indice, prezzo, quota, voci: [...] }] il pool diviso in fasce, i più forti prima
//   FantaLobby.setDaVoce(voce, gen)      -> il set del Pokémon come lo vuole il tooltip di Showdown ({ species, item, ability, nature, evs, ivs, level, moves, teraType })
//   FantaLobby.formattaTempo(ms)         -> "4:07" (il countdown del timer)
//   FantaLobby.statoTimer(ms)            -> '' | 'poco' (cifre rosse) | 'ultimi' (rosse e tremano): quanto manca alla scadenza
//   FantaLobby.testata(doc, opzioni)     -> i crediti che restano e il timer: due specchietti che stanno FUORI dal rettangolo di scelta
//   FantaLobby.pannello(doc, opzioni)    -> l'elemento da mostrare sullo schermo (con `conTestata: false` senza la testata: nel browser sta sopra il rettangolo)
//   FantaLobby.barra(doc, opzioni)       -> l'elemento da mostrare nella fascia dei comandi
//        opzioni: { dati (la risposta di fantaPartita), selezione ([id], nell'ordine in cui si è scelto), pronto, occupato, errore, nuovaArmata,
//                   timer ({ restano: ms } se il formato ha il timer: lo specchietto col countdown; poi lo aggiorna chi chiama, cercando .fanta-timer-valore),
//                   sprite(specie) -> nodo (la GIF),
//                   azioni: { scegli(id), indietro(), svuota(), conferma(), annulla(), tieni(), armaNuova(), disarmaNuova(), nuova() } }
//
// Funziona nel browser (self.FantaLobby, dopo fantapokemon.js) e in Node (test/fantapokemon-lobby.test.js).
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica(require('./fantapokemon'), require('./medaglione-pkm'));
    else radice.FantaLobby = fabbrica(radice.FantaPokemon, radice.MedaglionePkm);
})(typeof self !== 'undefined' ? self : this, function (FantaPokemon, Medaglione) {
    'use strict';

    const config = dati => ({ crediti: dati.crediti, squadra: dati.squadra, fasce: dati.fasce });

    function conto(dati, selezione) {
        const esito = FantaPokemon.validaScelta(dati.voci, selezione, config(dati));
        return { spesa: esito.spesa, rimasti: esito.rimasti, scelti: selezione.length, completa: esito.ok, errori: esito.errori };
    }

    // Un Pokémon già scelto si può sempre restituire; uno nuovo si compra se c'è un posto e bastano i crediti
    function acquistabile(dati, selezione, voce) {
        if (selezione.includes(voce.id)) return true;
        if (selezione.length >= dati.squadra) return false;
        return voce.prezzo <= conto(dati, selezione).rimasti;
    }

    // Il pool per fasce, dalla più forte (la più cara); dentro una fascia i più forti (livello più basso) prima
    function fasceDelPool(dati) {
        return dati.fasce.map((f, indice) => ({
            indice, prezzo: f.prezzo, quota: f.quota,
            voci: dati.voci.filter(v => v.fascia === indice).sort((a, b) => a.livello - b.livello || a.specie.localeCompare(b.specie))
        }));
    }

    /**
     * Il set di una voce del pool, nella forma che il tooltip di Showdown (e quello delle colonne dei player) legge. Se il server non manda gli EV (Function non
     * ancora aggiornata) si usano quelli dei set Random: 85 per stat dalla terza generazione (nelle prime due, 252 li mette già il calcolo delle stat).
     */
    function setDaVoce(voce, gen) {
        const g = Number(gen) || 9;
        const tutti = valore => ({ hp: valore, atk: valore, def: valore, spa: valore, spd: valore, spe: valore });
        return {
            name: voce.specie, species: voce.specie, item: voce.strumento || '', ability: voce.abilita && voce.abilita !== 'No Ability' ? voce.abilita : '',
            nature: voce.natura || '', level: voce.livello,
            evs: voce.evs || (g >= 3 ? tutti(85) : null), ivs: voce.ivs || null,
            moves: (voce.mosse || []).slice(), teraType: voce.tera || ''
        };
    }

    // Il timer: ultimi 30 secondi cifre rosse, ultimi 10 anche il tremore
    const SOGLIA_POCO = 30000, SOGLIA_ULTIMI = 10000;
    function formattaTempo(ms) {
        const secondi = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
        return `${Math.floor(secondi / 60)}:${String(secondi % 60).padStart(2, '0')}`;
    }
    const statoTimer = ms => (ms <= SOGLIA_ULTIMI ? 'ultimi' : ms <= SOGLIA_POCO ? 'poco' : '');

    const nomeTema = chiave => ({ type: 'Type', color: 'Color', egg_group: 'Egg group', shape: 'Shape', habitat: 'Habitat' }[chiave]
        || String(chiave || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
    const prima = t => String(t || '').replace(/^./, c => c.toUpperCase());
    const crediti = n => `${n} credit${n === 1 ? '' : 's'}`;

    function costruttore(doc) {
        return (tag, attributi = {}, ...figli) => {
            const e = doc.createElement(tag);
            for (const [k, v] of Object.entries(attributi)) {
                if (v === false || v == null) continue;
                if (k === 'class') e.className = v;
                else if (k === 'testo') e.textContent = v;
                else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
                else e.setAttribute(k, v === true ? '' : v);
            }
            figli.flat().forEach(f => { if (f != null) e.append(f); });
            return e;
        };
    }

    // Ogni Pokémon sta su un disco del colore del suo primo tipo (a mezzatinta, come nel Box); le fasce hanno ognuna il suo colore, dalla più forte alla più debole
    const COLORI_FASCE = ['#ff5a5f', '#ff9f43', '#ffd23f', '#7bd389', '#4cc9f0', '#7c83ff', '#c77dff', '#adb5bd'];
    const coloreFascia = indice => COLORI_FASCE[indice % COLORI_FASCE.length];
    const coloreTipo = voce => {
        const tipo = String((voce.tipi || [])[0] || '').toLowerCase();
        return (Medaglione && Medaglione.COLORI_TIPO && Medaglione.COLORI_TIPO[tipo]) || '#d9dde6';
    };

    // "Arceus-Ice · Lv 72 · 12 credits": quello che un lettore di schermo deve sapere di una GIF (a vista ci sono il tooltip e i prezzi di fascia)
    const descrizione = v => `${v.specie}, level ${v.livello}, ${crediti(v.prezzo)}`;

    /**
     * I crediti che restano (con la barra della spesa) e, se il formato ha il timer e il fantateam non è ancora confermato, lo specchietto del countdown.
     * Il timer lo aggiorna chi chiama (cerca .fanta-timer-valore); qui si disegna lo stato di adesso.
     */
    function testata(doc, opzioni) {
        const { dati, selezione, pronto, timer } = opzioni;
        const el = costruttore(doc);
        const scelta = dati.fase === 'scelta';
        const c = conto(dati, selezione);
        const percento = dati.crediti ? Math.min(100, Math.round(100 * c.spesa / dati.crediti)) : 0;
        const contoBox = el('div', { class: 'fanta-conto', role: 'status' },
            el('span', { class: 'fanta-conto-crediti' }, el('b', { testo: String(c.rimasti) }), ' credits left'),
            el('span', { class: 'fanta-conto-squadra' }, el('b', { testo: `${c.scelti}/${dati.squadra}` }), ' Pokémon'),
            el('span', { class: 'fanta-barra' + (percento >= 90 ? ' quasi' : ''), 'aria-hidden': 'true' }, el('i', { style: `width:${percento}%` })));
        const sopra = el('div', { class: 'fanta-sopra' }, contoBox);
        if (timer && !scelta && !pronto) {
            const stato = statoTimer(timer.restano);
            sopra.append(el('div', { class: 'fanta-timer' + (stato ? ` ${stato}` : ''), role: 'timer', 'aria-label': 'Time left to build your fantateam' },
                el('span', { class: 'fanta-timer-etichetta', testo: 'Time' }),
                el('b', { class: 'fanta-timer-valore', testo: formattaTempo(timer.restano) })));
        }
        return sopra;
    }

    function pannello(doc, opzioni) {
        const { dati, selezione, pronto, occupato, errore, nuovaArmata, sprite, azioni, timer } = opzioni;
        const el = costruttore(doc);

        const scelta = dati.fase === 'scelta';              // il fantateam ha già giocato: si tiene o se ne chiede un altro
        const c = conto(dati, selezione);
        const radice = el('div', { class: 'fanta' });

        if (scelta) {
            radice.append(el('p', { class: 'fanta-regole' },
                'This is the fantateam you played your last match with. ',
                el('strong', { testo: 'Keep it, or build a new one: the old team is lost.' })));
        } else {
            radice.append(el('p', { class: 'fanta-regole' },
                `You have ${crediti(dati.crediti)} to buy ${dati.squadra} Pokémon from your pool: the stronger the Pokémon, the higher its band and its price. `,
                'Tap one to buy it, tap it again to give it back. Hover (or hold) a Pokémon to see its set.'));
        }
        if ((dati.tema || []).length) {
            radice.append(el('p', { class: 'fanta-tema' }, el('strong', { testo: 'Team theme: ' }),
                dati.tema.map(t => `${nomeTema(t.chiave)}: ${prima(t.valore)}`).join(' · '), ' (all your pool shares it)'));
        }

        // i crediti e il timer: sopra il rettangolo di scelta (battle-ui.js li mette fuori), o in cima al pannello se chi chiama non ha di meglio (l'app)
        if (opzioni.conTestata !== false) radice.append(testata(doc, opzioni));

        // una GIF: il Pokémon e basta. Il prezzo è quello della fascia (sul titolo), il resto sta nel tooltip
        const gif = (v, cliccabile) => {
            const attiva = selezione.includes(v.id);
            const ok = cliccabile && !pronto && !occupato && acquistabile(dati, selezione, v);
            // non "disabled": un pulsante disabilitato non riceve il passaggio del mouse e il tooltip del Pokémon (che si vuole vedere anche prima di poterlo comprare) non uscirebbe
            return el('button', {
                type: 'button', class: 'fanta-gif' + (attiva ? ' scelta' : '') + (!attiva && cliccabile && !ok && !pronto ? ' troppo-caro' : ''),
                'aria-pressed': cliccabile ? String(attiva) : false, 'aria-label': descrizione(v), 'aria-disabled': ok ? false : 'true',
                'data-id': v.id, style: `--tipo:${coloreTipo(v)}`,
                onclick: () => { if (ok) azioni.scegli(v.id); }
            }, sprite ? el('span', { class: 'fanta-sprite' }, sprite(v.specie)) : el('span', { class: 'fanta-nome', testo: v.specie }));
        };

        if (scelta) {
            const miei = selezione.map(id => dati.voci.find(v => v.id === id)).filter(Boolean);
            radice.append(el('div', { class: 'fanta-gifs fanta-squadra' }, miei.map(v => gif(v, false))));
        } else {
            radice.append(el('div', { class: 'fanta-fasce' }, fasceDelPool(dati).map(f => el('section', { class: 'fanta-fascia', style: `--banda:${coloreFascia(f.indice)}` },
                el('h3', { class: 'fanta-fascia-titolo' },
                    el('span', { testo: `Band ${f.indice + 1}` }), el('span', { class: 'fanta-fascia-prezzo', testo: `${crediti(f.prezzo)} each` }),
                    el('span', { class: 'fanta-fascia-quanti', testo: `${f.voci.length} in your pool` })),
                el('div', { class: 'fanta-gifs' }, f.voci.map(v => gif(v, true)))))));
        }

        if (!scelta && c.scelti && !c.completa && !pronto && c.errori.length) {
            // dice cosa manca ("Pick exactly 6 Pokémon (you have 4)"), senza spaventare chi sta ancora scegliendo
            radice.append(el('p', { class: 'fanta-nota', testo: c.errori[0] }));
        }
        if (errore) radice.append(el('p', { class: 'errore', testo: errore }));

        if (scelta) {
            // tenere il fantateam di prima o chiederne uno nuovo: i tasti sono qui. Durante la costruzione stanno nella barra sotto lo schermo
            const pulsanti = [el('button', { type: 'button', class: 'btn primario', disabled: !!occupato || !!pronto, onclick: azioni.tieni }, 'Keep this team · Ready')];
            pulsanti.push(nuovaArmata
                ? el('button', { type: 'button', class: 'btn pericolo', disabled: !!occupato, onclick: azioni.nuova }, 'Yes, drop it and build a new one')
                : el('button', { type: 'button', class: 'btn secondario', disabled: !!occupato, onclick: azioni.armaNuova }, 'Build a new team'));
            if (nuovaArmata) pulsanti.push(el('button', { type: 'button', class: 'btn secondario', disabled: !!occupato, onclick: azioni.disarmaNuova }, 'Keep it'));
            if (pronto) {
                pulsanti.length = 0;
                pulsanti.push(el('button', { type: 'button', class: 'btn scelto', disabled: !!occupato, onclick: azioni.annulla }, 'Ready ✓ (undo)'));
            }
            radice.append(el('div', { class: 'riga-azioni' }, pulsanti));
        }
        return radice;
    }

    /**
     * La barra sotto lo schermo: le caselle del fantateam (una per posto, le scelte nell'ordine in cui si fanno; quelle vuote sono un cerchio tratteggiato) e in basso i tasti.
     * Una casella piena si tocca per restituire il Pokémon; il tooltip è quello del pool (stessa voce: data-id).
     */
    function barra(doc, opzioni) {
        const { dati, selezione, pronto, occupato, sprite, azioni } = opzioni;
        const el = costruttore(doc);
        const scelta = dati.fase === 'scelta';
        const c = conto(dati, selezione);
        const radice = el('div', { class: 'fanta-barra-team' });

        const caselle = [];
        for (let i = 0; i < dati.squadra; i++) {
            const v = dati.voci.find(x => x.id === selezione[i]);
            if (!v) {
                caselle.push(el('span', { class: 'fanta-casella vuota', 'aria-label': `Empty slot ${i + 1}` }));
                continue;
            }
            const sola = scelta || pronto || occupato;      // il fantateam che ha già giocato, o già confermato: non si tocca
            caselle.push(el('button', {
                type: 'button', class: 'fanta-casella piena', 'aria-disabled': sola ? 'true' : false, 'data-id': v.id, style: `--tipo:${coloreTipo(v)}`,
                'aria-label': sola ? descrizione(v) : `${descrizione(v)}. Tap to give it back`,
                onclick: () => { if (!sola) azioni.scegli(v.id); }
            },
            el('span', { class: 'fanta-casella-prezzo', testo: String(v.prezzo), title: crediti(v.prezzo) }),
            sprite ? el('span', { class: 'fanta-sprite' }, sprite(v.specie)) : el('span', { class: 'fanta-nome', testo: v.specie })));
        }
        radice.append(el('div', { class: 'fanta-caselle', style: `--posti:${dati.squadra}` }, caselle));

        if (scelta) return radice;      // il fantateam di prima: i tasti per tenerlo o cambiarlo sono sullo schermo

        const vuota = !selezione.length;
        const sinistra = [
            el('button', {
                type: 'button', class: 'btn secondario fanta-indietro', 'aria-label': 'Undo the last pick', title: 'Undo the last pick',
                disabled: vuota || !!pronto || !!occupato, onclick: azioni.indietro
            }, '←'),
            el('button', { type: 'button', class: 'btn secondario fanta-svuota', disabled: vuota || !!pronto || !!occupato, onclick: azioni.svuota }, 'Clear')
        ];
        const destra = pronto
            ? el('button', { type: 'button', class: 'btn scelto', disabled: !!occupato, onclick: azioni.annulla }, 'Ready ✓ (undo)')
            : el('button', { type: 'button', class: 'btn primario', disabled: !c.completa || !!occupato, onclick: azioni.conferma }, 'Ready');
        radice.append(el('div', { class: 'riga-azioni fanta-azioni' }, el('span', { class: 'fanta-azioni-sx' }, sinistra), destra));
        return radice;
    }

    return { conto, acquistabile, fasceDelPool, setDaVoce, formattaTempo, statoTimer, testata, pannello, barra };
});
