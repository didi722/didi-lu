// =====================================================
// SPETTATORI IN DIRETTA — Poké-Tournament (battle.html)
//
// Chi guarda una partita online (senza giocarla) segna di esserci in partite/<id>/presenza/s_<uid> = { t: ora del server, id: il suo id di giocatore }, con un battito ogni 30 secondi
// (come i giocatori: motore-online.js); sparisce da solo se la connessione cade. Sotto lo schermo, per tutti quelli che sono dentro la partita (giocatori compresi), c'è la
// lista di chi sta guardando: un cerchio del colore del giocatore con il suo avatar dentro. Non servono regole nuove: `presenza` lo scrive già ogni utente loggato.
//
//   SpettatoriLive.chiave(uid)               "s_<uid>" (solo caratteri sicuri)
//   SpettatoriLive.voci(nodo, adesso)        [{ chiave, id }] gli spettatori con un battito fresco (meno di 90 s), uno per giocatore, in ordine di arrivo
//   SpettatoriLive.htmlCerchio(v, info)      il cerchio di uno spettatore: colore e avatar dal suo profilo (info = players/<id>/info)
//   SpettatoriLive.monta(win, opzioni)       { db, id, io: { uid, id } | null, contenitore } -> { ferma() }: segna la presenza (se io) e disegna la lista
//
// Funziona nel browser (window.SpettatoriLive) e in Node (require): lì si provano le parti pure.
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica();
    else radice.SpettatoriLive = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const FRESCO_MS = 90000;           // come per i giocatori: un battito ogni 30 s, dopo 90 s di silenzio non c'è più
    const BATTITO_MS = 30000;
    const MASSIMO_VISTI = 12;          // oltre, "+N"

    const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const chiave = uid => `s_${String(uid == null ? '' : uid).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`;
    const coloreSicuro = c => String(c || '').replace(/[^#0-9a-zA-Z(),.%\s-]/g, '') || '#ffbd44';

    function voci(nodo, adesso = Date.now()) {
        const fuori = [];
        const visti = new Set();
        const righe = Object.entries(nodo && typeof nodo === 'object' ? nodo : {})
            .filter(([k, v]) => /^s_/.test(k) && v && typeof v === 'object' && Number.isFinite(Number(v.t)) && adesso - Number(v.t) < FRESCO_MS && typeof v.id === 'string' && v.id.trim())
            .sort((a, b) => Number(a[1].t) - Number(b[1].t) || a[0].localeCompare(b[0]));
        for (const [k, v] of righe) {
            const id = v.id.toLowerCase().trim();
            if (visti.has(id)) continue;           // lo stesso giocatore con due schede aperte conta una volta
            visti.add(id);
            fuori.push({ chiave: k, id });
        }
        return fuori;
    }

    /** Il cerchio: il bordo è il colore del giocatore, dentro l'avatar (o, senza, il cerchio resta vuoto) */
    function htmlCerchio(v, info = {}) {
        const nome = info.nome || v.id;
        const avatar = info.avatar ? `<img src="${esc(info.avatar)}" alt="" loading="lazy" draggable="false">` : '';
        return `<span class="sp-cerchio" role="listitem" style="--sp-colore:${esc(coloreSicuro(info.color))}" title="${esc(nome)}" aria-label="${esc(nome)}">${avatar}</span>`;
    }

    function monta(win, { db, id, io, contenitore } = {}) {
        if (!win || !db || !id || !contenitore) return { ferma() {} };
        const w = win;
        const profili = new Map();            // id -> info (si legge una volta)
        let ultime = [];
        let fermo = false;
        const timer = [];
        const riferimenti = [];

        // ---- la mia presenza ----
        if (io && io.uid && io.id && w.firebase && w.firebase.database) {
            const ref = db.ref(`partite/${id}/presenza/${chiave(io.uid)}`);
            const metti = () => { ref.set({ t: w.firebase.database.ServerValue.TIMESTAMP, id: String(io.id) }).catch(() => { /* senza: non compaio in lista */ }); };
            try { ref.onDisconnect().remove(); } catch (e) { /* scade da sola */ }
            metti();
            timer.push(w.setInterval(() => { if (!(w.document && w.document.visibilityState === 'hidden')) metti(); }, BATTITO_MS));
            const togli = () => { ref.remove().catch(() => { /* scade da sola */ }); };
            w.addEventListener('pagehide', togli);
            riferimenti.push(() => { w.removeEventListener('pagehide', togli); togli(); });
        }

        // ---- la lista ----
        function disegna() {
            if (fermo) return;
            const elenco = voci(ultime);
            contenitore.hidden = !elenco.length;
            if (!elenco.length) { contenitore.innerHTML = ''; return; }
            const mostrati = elenco.slice(0, MASSIMO_VISTI);
            const altri = elenco.length - mostrati.length;
            contenitore.innerHTML = `<span class="sp-titolo">Watching live · ${elenco.length}</span><span class="sp-lista" role="list">`
                + mostrati.map(v => htmlCerchio(v, profili.get(v.id) || {})).join('') + (altri > 0 ? `<span class="sp-altri">+${altri}</span>` : '') + '</span>';
        }
        async function caricaProfili(elenco) {
            for (const v of elenco) {
                if (profili.has(v.id)) continue;
                profili.set(v.id, {});
                try {
                    const info = (await db.ref(`players/${v.id}/info`).once('value')).val() || {};
                    profili.set(v.id, { nome: info.nome || v.id, color: info.color, avatar: info.avatar });
                    disegna();
                } catch (e) { /* senza profilo: cerchio vuoto */ }
            }
        }
        const nodo = db.ref(`partite/${id}/presenza`);
        const alCambio = s => { ultime = s.val() || {}; caricaProfili(voci(ultime)); disegna(); };
        nodo.on('value', alCambio);
        riferimenti.push(() => nodo.off('value', alCambio));
        timer.push(w.setInterval(disegna, 20000));         // chi sparisce senza dirlo si toglie dopo 90 secondi

        return {
            ferma() {
                fermo = true;
                timer.forEach(t => w.clearInterval(t));
                riferimenti.forEach(f => { try { f(); } catch (e) { /* niente */ } });
                contenitore.hidden = true;
            }
        };
    }

    return { chiave, voci, htmlCerchio, monta, FRESCO_MS };
});
