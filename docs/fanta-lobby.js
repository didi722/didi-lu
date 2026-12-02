// =====================================================
// FANTAPOKÉMON — la lobby (battle.html)
//
// Il pannello dove si compone il fantateam subito prima del match: i crediti, il pool diviso in fasce di prezzo, la squadra che si sta
// comprando e il tasto "Ready". Se il fantateam ha già giocato un match, invece, si sceglie se tenerlo o se crearne un altro (perdendo il
// vecchio). Il pool e i controlli veri sono del server (functions/fanta-server.js, fantaPartita): qui si disegna e si conta, niente di più.
//
//   FantaLobby.conto(dati, selezione)    -> { spesa, rimasti, scelti, completa, errori } della scelta fatta finora
//   FantaLobby.acquistabile(dati, selezione, voce) -> si può comprare questo Pokémon (crediti e posti rimasti)?
//   FantaLobby.fasceDelPool(dati)        -> [{ indice, prezzo, quota, voci: [...] }] il pool diviso in fasce, i più forti prima
//   FantaLobby.pannello(doc, opzioni)    -> l'elemento da mostrare in lobby
//        opzioni: { dati (la risposta di fantaPartita), selezione ([id]), pronto, occupato, errore, nuovaArmata,
//                   icona(specie) -> nodo, azioni: { scegli(id), conferma(), annulla(), tieni(), armaNuova(), disarmaNuova(), nuova() } }
//
// Funziona nel browser (self.FantaLobby, dopo fantapokemon.js) e in Node (test/fantapokemon-lobby.test.js).
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica(require('./fantapokemon'));
    else radice.FantaLobby = fabbrica(radice.FantaPokemon);
})(typeof self !== 'undefined' ? self : this, function (FantaPokemon) {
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

    const nomeTema = chiave => ({ type: 'Type', color: 'Color', egg_group: 'Egg group', shape: 'Shape', habitat: 'Habitat' }[chiave]
        || String(chiave || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
    const prima = t => String(t || '').replace(/^./, c => c.toUpperCase());
    const crediti = n => `${n} credit${n === 1 ? '' : 's'}`;

    function pannello(doc, opzioni) {
        const { dati, selezione, pronto, occupato, errore, nuovaArmata, icona, azioni } = opzioni;
        const el = (tag, attributi = {}, ...figli) => {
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
                'Tap a Pokémon to buy it, tap it again to give it back. You keep the team for the whole match.'));
        }
        if ((dati.tema || []).length) {
            radice.append(el('p', { class: 'fanta-tema' }, el('strong', { testo: 'Team theme: ' }),
                dati.tema.map(t => `${nomeTema(t.chiave)}: ${prima(t.valore)}`).join(' · '), ' (all your pool shares it)'));
        }

        // i crediti: quanti restano e quanti Pokémon mancano
        const percento = dati.crediti ? Math.min(100, Math.round(100 * c.spesa / dati.crediti)) : 0;
        radice.append(el('div', { class: 'fanta-conto', role: 'status' },
            el('span', { class: 'fanta-conto-crediti' }, el('b', { testo: String(c.rimasti) }), ' credits left'),
            el('span', { class: 'fanta-conto-squadra' }, el('b', { testo: `${c.scelti}/${dati.squadra}` }), ' Pokémon'),
            el('span', { class: 'fanta-barra' + (percento >= 90 ? ' quasi' : ''), 'aria-hidden': 'true' }, el('i', { style: `width:${percento}%` }))));

        // una carta: icona, nome, livello, tipi, prezzo e il set che darebbe Showdown
        const carta = (v, cliccabile) => {
            const attiva = selezione.includes(v.id);
            const ok = cliccabile && !pronto && !occupato && acquistabile(dati, selezione, v);
            const set = [v.abilita && v.abilita !== 'No Ability' ? v.abilita : '', v.strumento, v.tera ? `Tera ${v.tera}` : ''].filter(Boolean).join(' · ');
            return el('button', {
                type: 'button', class: 'fanta-carta' + (attiva ? ' scelta' : '') + (!attiva && cliccabile && !ok && !pronto ? ' troppo-caro' : ''),
                'aria-pressed': cliccabile ? String(attiva) : false, disabled: !ok,
                'data-id': v.id,
                onclick: () => azioni.scegli(v.id)
            },
            el('span', { class: 'fanta-prezzo', testo: String(v.prezzo), title: crediti(v.prezzo) }),
            icona ? el('span', { class: 'fanta-icona' }, icona(v.specie)) : null,
            el('span', { class: 'fanta-nome', testo: v.specie }),
            el('span', { class: 'fanta-livello', testo: `Lv ${v.livello}` }),
            el('span', { class: 'fanta-tipi', testo: (v.tipi || []).join(' / ') }),
            set ? el('span', { class: 'fanta-set', testo: set }) : null,
            (v.mosse || []).length ? el('span', { class: 'fanta-mosse', testo: v.mosse.join(' · ') }) : null);
        };

        if (scelta) {
            const miei = selezione.map(id => dati.voci.find(v => v.id === id)).filter(Boolean);
            radice.append(el('div', { class: 'fanta-carte fanta-squadra' }, miei.map(v => carta(v, false))));
        } else {
            radice.append(el('div', { class: 'fanta-fasce' }, fasceDelPool(dati).map(f => el('section', { class: 'fanta-fascia' },
                el('h3', { class: 'fanta-fascia-titolo' },
                    el('span', { testo: `Band ${f.indice + 1}` }), el('span', { class: 'fanta-fascia-prezzo', testo: `${crediti(f.prezzo)} each` }),
                    el('span', { class: 'fanta-fascia-quanti', testo: `${f.voci.length} in your pool` })),
                el('div', { class: 'fanta-carte' }, f.voci.map(v => carta(v, true)))))));
        }

        if (!scelta && c.scelti && !c.completa && !pronto && c.errori.length) {
            // dice cosa manca ("Pick exactly 6 Pokémon (you have 4)"), senza spaventare chi sta ancora scegliendo
            radice.append(el('p', { class: 'fanta-nota', testo: c.errori[0] }));
        }
        if (errore) radice.append(el('p', { class: 'errore', testo: errore }));

        const pulsanti = [];
        if (pronto) {
            pulsanti.push(el('button', { type: 'button', class: 'btn scelto', disabled: !!occupato, onclick: azioni.annulla }, 'Ready ✓ (undo)'));
        } else if (scelta) {
            pulsanti.push(el('button', { type: 'button', class: 'btn primario', disabled: !!occupato, onclick: azioni.tieni }, 'Keep this team · Ready'));
            pulsanti.push(nuovaArmata
                ? el('button', { type: 'button', class: 'btn pericolo', disabled: !!occupato, onclick: azioni.nuova }, 'Yes, drop it and build a new one')
                : el('button', { type: 'button', class: 'btn secondario', disabled: !!occupato, onclick: azioni.armaNuova }, 'Build a new team'));
            if (nuovaArmata) pulsanti.push(el('button', { type: 'button', class: 'btn secondario', disabled: !!occupato, onclick: azioni.disarmaNuova }, 'Keep it'));
        } else {
            pulsanti.push(el('button', { type: 'button', class: 'btn primario', disabled: !c.completa || !!occupato, onclick: azioni.conferma }, 'Ready'));
        }
        radice.append(el('div', { class: 'riga-azioni' }, pulsanti));
        return radice;
    }

    return { conto, acquistabile, fasceDelPool, pannello };
});
