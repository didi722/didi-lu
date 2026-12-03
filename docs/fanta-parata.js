// =====================================================
// FANTAPOKÉMON — la "parata" dei Pokémon scelti, tra la lobby e l'anteprima squadre (battle.html)
//
// Quando i fantateam sono pronti e la partita sta per cominciare, i Pokémon che hai scelto escono (con un saltello) dalle caselle della fascia sotto lo schermo e vengono
// in primo piano, grandi, al centro dello schermo della lobby, mentre la pagina dietro si sfoca. A sfocatura piena la lobby sparisce e la partita parte (`dopoSfocatura`): scocca
// del simulatore e log compaiono, sfocati. Dello schermo di Showdown resta in vista lo sfondo (il paesaggio) e si nascondono i Pokémon e le barre (non si vede già l'anteprima di quegli stessi Pokémon). Poi i Pokémon si girano di spalle e vanno
// a mettersi dove l'anteprima squadre li mette: le posizioni vere le legge dallo schermo di Showdown (le GIF di spalle che disegna per il tuo lato); la sfocatura si dissolve e lo
// schermo riappare con i Pokémon già al loro posto. Se lo schermo non li ha disegnati vanno in una formazione di riserva in basso a sinistra, dove sta il tuo lato.
// È solo scena: non tocca la partita né l'anteprima. Un clic sullo sfondo (dopo il primo istante) o Esc la salta; con "riduci movimento" non parte (e la partita parte lo stesso).
//
//   FantaParata.pianoPrimoPiano(palco, misure)   -> [{ x, y, s }] dove stanno in primo piano (x, y: i piedi; s: la scala), in file centrate
//   FantaParata.bersagliDiRiserva(palco, quanti) -> [{ left, top, width, height }] la formazione di riserva dell'anteprima
//   FantaParata.abbinaBersagli(ids, immagini)    -> per ogni id (nome del file della GIF) l'immagine di spalle dell'anteprima, o null
//   FantaParata.idDaSrc(src)                     -> "arceus-ice" da ".../sprites/ani-back/arceus-ice.gif"
//   FantaParata.immaginiDiSpalle(doc, campo, palco) -> [{ id, left, top, width, height }] le GIF di spalle visibili nello schermo di Showdown
//   FantaParata.riproduci(opzioni)               -> Promise<boolean> (false: non è partita)
//        opzioni: { doc, win, squadra: [{ specie }] (nell'ordine dell'anteprima), partenze: [{left,top,width,height,img}|null] (la GIF di ogni casella, a vista, e l'elemento),
//                   scena: () => rettangolo dove vengono in primo piano (lo schermo della lobby), palco: () => rettangolo dello schermo della partita (a vista),
//                   campo (l'elemento dello schermo di Showdown), dopoSfocatura() (la lobby sparisce, la partita parte: una volta sola, anche se si salta o la parata non parte),
//                   creaImmagine(specie, dietro) -> <img>, idSprite(specie) -> "arceus-ice" }
//
// Funziona nel browser (self.FantaParata) e in Node (le parti pure: test/fantapokemon-parata.test.js).
// =====================================================
(function (radice, fabbrica) {
    const M = fabbrica();
    if (typeof module === 'object' && module.exports) module.exports = M;
    else radice.FantaParata = M;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // I tempi (ms): ingresso di ognuno e distacco tra uno e l'altro, sosta in primo piano, la girata, il viaggio verso l'anteprima, lo sfondo che si dissolve; attesa degli sprite dell'anteprima e delle GIF
    const T = { salita: 950, scaglione: 110, inizioSfoca: 260, sfoca: 380, sosta: 380, giro: 380, scaglioneGiro: 60, pausa: 160, viaggio: 800, scaglioneViaggio: 90, sfumo: 520, rivela: 520, attesaBersagli: 1000, attesaImmagini: 1500 };

    const num = (x, ripiego) => (Number.isFinite(Number(x)) ? Number(x) : ripiego);
    const limita = (v, min, max) => Math.max(min, Math.min(max, v));

    /**
     * Dove stanno in primo piano: una fila (fino a 3) o due (la prima con la metà più uno), centrate nello schermo. `misure`: la larghezza e l'altezza vere delle GIF di faccia.
     * Ritorna per ognuno i piedi (x, y, a vista) e la scala: i grandi si riducono per stare nella loro fila (fino a meno della metà), i piccoli si ingrandiscono fino a 2,6 volte.
     */
    function pianoPrimoPiano(palco, misure) {
        const n = misure.length;
        const file = n <= 3 ? [n] : [Math.ceil(n / 2), Math.floor(n / 2)];
        const ys = file.length === 1 ? [0.72] : [0.47, 0.90];
        const alto = palco.height * (file.length === 1 ? 0.5 : 0.34);
        const piano = [];
        let k = 0;
        file.forEach((quanti, r) => {
            const cella = palco.width / Math.max(quanti, 3);
            for (let c = 0; c < quanti; c++, k++) {
                const m = misure[k] || {};
                const x = palco.left + palco.width / 2 + (c - (quanti - 1) / 2) * cella;
                const y = palco.top + palco.height * ys[r];
                const s = limita(Math.min((cella * 0.82) / num(m.w, 80), alto / num(m.h, 80)), 0.45, 2.6);
                piano.push({ x, y, s });
            }
        });
        return piano;
    }

    /** La formazione di riserva dell'anteprima: due file da tre in basso a sinistra (il tuo lato), come rettangoli a vista (la grandezza di una GIF di spalle) */
    function bersagliDiRiserva(palco, quanti) {
        const k = palco.width / 440;          // lo schermo mostra 440 unità di scena (battle-layout.js): a vista sono più o meno grandi
        const larghezza = 62 * k, altezza = 62 * k;
        const bersagli = [];
        for (let i = 0; i < quanti; i++) {
            const c = i % 3, r = Math.floor(i / 3);
            const x = palco.left + palco.width * (0.17 + 0.15 * c);
            const piedi = palco.top + palco.height * (r === 0 ? 0.78 : 0.94);
            bersagli.push({ left: x - larghezza / 2, top: piedi - altezza, width: larghezza, height: altezza });
        }
        return bersagli;
    }

    /** Per ogni id il primo sprite di spalle dell'anteprima con quel nome di file (ognuno si usa una volta sola); null dove non c'è */
    function abbinaBersagli(ids, immagini) {
        const libere = (immagini || []).slice();
        return ids.map(id => {
            const k = libere.findIndex(i => i && i.id === id);
            return k >= 0 ? libere.splice(k, 1)[0] : null;
        });
    }

    /** "https://play.pokemonshowdown.com/sprites/ani-back/arceus-ice.gif?x" -> "arceus-ice" */
    function idDaSrc(src) {
        const m = /\/([^/?#]+?)\.(?:gif|png|webp)(?:[?#].*)?$/i.exec(String(src || ''));
        return m ? m[1].toLowerCase() : '';
    }

    const DI_SPALLE = /(?:^|\/)[a-z0-9]*-?back\//i;       // sprites/ani-back/..., gen5-back/..., gen5ani-back/...

    /** Le GIF di spalle che lo schermo di Showdown mostra adesso (e dentro lo schermo): in anteprima sono i Pokémon del tuo lato */
    function immaginiDiSpalle(doc, campo, palco) {
        if (!campo || !campo.querySelectorAll) return [];
        const fuori = r => !palco || r.right < palco.left || r.left > palco.left + palco.width || r.bottom < palco.top || r.top > palco.top + palco.height;
        const trovate = [];
        for (const img of campo.querySelectorAll('img')) {
            const src = img.currentSrc || img.src || '';
            if (!DI_SPALLE.test(src)) continue;
            const r = img.getBoundingClientRect();
            if (r.width < 6 || r.height < 6 || fuori(r)) continue;
            const stile = doc.defaultView && doc.defaultView.getComputedStyle ? doc.defaultView.getComputedStyle(img) : null;
            if (stile && (stile.visibility === 'hidden' || stile.display === 'none' || Number(stile.opacity) === 0)) continue;
            trovate.push({ id: idDaSrc(src), left: r.left, top: r.top, width: r.width, height: r.height });
        }
        return trovate;
    }

    // ------------------------------------------------------------------------------------------------------------------------------
    // La scena
    // ------------------------------------------------------------------------------------------------------------------------------
    async function riproduci(o) {
        const { doc, win } = o;
        const squadra = Array.isArray(o.squadra) ? o.squadra : [];
        if (!doc || !win || !squadra.length || typeof doc.documentElement.animate !== 'function') return false;
        if (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
        const n = squadra.length;
        const avvia = () => { if (!avviata) { avviata = true; try { if (o.dopoSfocatura) o.dopoSfocatura(); } catch (e) { if (win.console) win.console.warn('Fantateam parade: the match start failed', e); } } };
        let avviata = false;

        const el = (tag, classe) => { const e = doc.createElement(tag); if (classe) e.className = classe; return e; };
        let saltata = false;
        const attese = new Set();
        const attendi = ms => new Promise(ok => {
            const voce = { ok, t: win.setTimeout(() => { attese.delete(voce); ok(); }, ms) };
            attese.add(voce);
        });
        const dopo = (ms, f) => { const voce = { ok() {}, t: win.setTimeout(() => { attese.delete(voce); f(); }, ms) }; attese.add(voce); };
        const saltare = () => {
            if (saltata) return;
            saltata = true;
            for (const v of attese) { win.clearTimeout(v.t); v.ok(); }
            attese.clear();
        };
        const inizio = win.Date.now();

        // Lo strato: un fondo che sfoca tutta la pagina (all'inizio trasparente: la lobby si vede com'è) e, sopra, i Pokémon. I Pokémon e le barre dello schermo di Showdown si tengono invisibili (lo sfondo no) finché i
        // Pokémon non atterrano, così dietro non si vede già l'anteprima di quegli stessi Pokémon.
        const strato = el('div', 'fp-strato');
        strato.setAttribute('aria-hidden', 'true');
        const fondo = el('div', 'fp-fondo');
        fondo.style.opacity = '0';
        fondo.addEventListener('click', () => { if (win.Date.now() - inizio > 700) saltare(); });      // (un doppio clic su "Ready" non la salta)
        strato.append(fondo);
        doc.body.append(strato);
        const campo = o.campo;
        if (campo && campo.classList) campo.classList.add('fp-nascondi');
        const nascoste = [];           // le GIF delle caselle che hanno lasciato (da rimettere in vista)
        const suTasto = e => { if (e.key === 'Escape') saltare(); };
        doc.addEventListener('keydown', suTasto, true);
        const tutte = [];              // le animazioni create (per finirle di colpo se si salta)
        const anima = (e, tasti, opzioni) => { const a = e.animate(tasti, { fill: 'both', ...opzioni }); tutte.push(a); return a; };
        const fine = () => {
            for (const a of tutte) { try { a.cancel(); } catch (e) { /* già finita */ } }
            for (const img of nascoste) img.style.visibility = '';
            if (campo && campo.classList) { campo.classList.remove('fp-nascondi'); campo.classList.remove('fp-rivela'); }
            strato.remove();
            doc.removeEventListener('keydown', suTasto, true);
        };

        try {
            const immagini = squadra.map(p => ({ davanti: o.creaImmagine(p.specie, false), dietro: o.creaImmagine(p.specie, true) }));
            const pronta = img => (img.complete && img.naturalWidth ? Promise.resolve() : new Promise(ok => {
                img.addEventListener('load', ok, { once: true });
                img.addEventListener('error', ok, { once: true });
            }));
            await Promise.race([Promise.all(immagini.flatMap(i => [pronta(i.davanti), pronta(i.dietro)])), attendi(T.attesaImmagini)]);
            if (saltata) return false;

            const misure = immagini.map(i => ({ w: i.davanti.naturalWidth || 72, h: i.davanti.naturalHeight || 72, bw: i.dietro.naturalWidth || 72, bh: i.dietro.naturalHeight || 72 }));
            const sprite = squadra.map((p, i) => {
                const m = misure[i];
                const contenitore = el('div', 'fp-sprite');
                contenitore.style.width = `${m.w}px`; contenitore.style.height = `${m.h}px`;
                const giro = el('div', 'fp-giro');
                const davanti = immagini[i].davanti, dietro = immagini[i].dietro;
                davanti.className = 'fp-davanti'; dietro.className = 'fp-dietro';
                davanti.style.width = `${m.w}px`; davanti.style.height = `${m.h}px`;
                dietro.style.width = `${m.bw}px`; dietro.style.height = `${m.bh}px`;
                dietro.style.opacity = '0';
                for (const img of [davanti, dietro]) { img.alt = ''; img.draggable = false; }
                giro.append(davanti, dietro);
                contenitore.append(giro);
                strato.append(contenitore);
                return { contenitore, giro, davanti, dietro, m, x: 0, y: 0, s: 1 };
            });
            const piedi = (sp, x, y) => `${x - sp.m.w / 2}px ${y - sp.m.h}px`;

            // ---- 1. i Pokémon escono dalle caselle della lobby e vengono in primo piano, grandi, al centro dello schermo ----
            const scena = o.scena();
            const piano = pianoPrimoPiano(scena, misure);
            const alza = Math.min(130, scena.height * 0.25);
            sprite.forEach((sp, i) => {
                const via = o.partenze && o.partenze[i];
                const a = via
                    ? { x: via.left + via.width / 2, y: via.top + via.height, s: limita(via.width / sp.m.w, 0.2, 1.4) }
                    : { x: scena.left + scena.width / 2, y: scena.top + scena.height + 30, s: 0.5 };
                const b = piano[i];
                const ritardo = i * T.scaglione;
                anima(sp.contenitore, [
                    { translate: piedi(sp, a.x, a.y), scale: a.s, opacity: 1, offset: 0, easing: 'ease-out' },
                    { translate: piedi(sp, a.x, a.y - 34), scale: a.s * 1.25, opacity: 1, offset: 0.16, easing: 'ease-in-out' },       // un saltello fuori dalla casella
                    { translate: piedi(sp, (a.x + b.x) / 2, Math.min(a.y, b.y) - alza), scale: (a.s + b.s) / 2 * 1.1, opacity: 1, offset: 0.55, easing: 'ease-out' },
                    { translate: piedi(sp, b.x, b.y), scale: b.s, opacity: 1, offset: 1 }
                ], { duration: T.salita, delay: ritardo, easing: 'linear' });
                // la GIF della casella sparisce quando la sua parte parte: resta il disco vuoto
                if (via && via.img) dopo(ritardo, () => { via.img.style.visibility = 'hidden'; nascoste.push(via.img); });
                sp.x = b.x; sp.y = b.y; sp.s = b.s;
            });
            // la pagina dietro si sfoca mentre salgono; a sfocatura piena la lobby sparisce e la partita parte (scocca del simulatore e log compaiono, sfocati)
            dopo(T.inizioSfoca, () => { fondo.style.pointerEvents = 'auto'; anima(fondo, { opacity: [0, 1] }, { duration: T.sfoca }); });
            await attendi(T.inizioSfoca + T.sfoca + 40);
            if (saltata) return true;
            avvia();
            await attendi(Math.max(0, (n - 1) * T.scaglione + T.salita - (T.inizioSfoca + T.sfoca + 40)) + T.sosta);
            if (saltata) return true;

            // ---- 2. si girano di spalle ----
            sprite.forEach((sp, i) => {
                const ritardo = i * T.scaglioneGiro;
                anima(sp.giro, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)', offset: 0.45 }, { transform: 'scaleX(1)' }], { duration: T.giro, delay: ritardo, easing: 'ease-in-out' });
                anima(sp.davanti, [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0, offset: 0.451 }, { opacity: 0 }], { duration: T.giro, delay: ritardo });
                anima(sp.dietro, [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1, offset: 0.451 }, { opacity: 1 }], { duration: T.giro, delay: ritardo });
                anima(sp.contenitore, [{ translate: piedi(sp, sp.x, sp.y), scale: sp.s }, { translate: piedi(sp, sp.x, sp.y - 18), scale: sp.s, offset: 0.5 }, { translate: piedi(sp, sp.x, sp.y), scale: sp.s }], { duration: T.giro, delay: ritardo, easing: 'ease-out' });
            });
            await attendi((n - 1) * T.scaglioneGiro + T.giro + T.pausa);
            if (saltata) return true;

            // ---- 3. verso l'anteprima: dove stanno davvero i Pokémon di spalle nello schermo di Showdown (ora che la partita è partita) ----
            const ids = squadra.map(x => o.idSprite(x.specie));
            let bersagli = null;
            let p = o.palco();
            const tentativi = win.Date.now();
            for (;;) {
                p = o.palco();
                const trovati = abbinaBersagli(ids, immaginiDiSpalle(doc, campo, p));
                if (trovati.filter(Boolean).length >= Math.min(n, 3)) { bersagli = trovati; break; }
                if (saltata || win.Date.now() - tentativi > T.attesaBersagli) break;
                await attendi(100);
            }
            if (saltata) return true;
            const riserva = bersagliDiRiserva(p, n);
            sprite.forEach((sp, i) => {
                const r = (bersagli && bersagli[i]) || riserva[i];
                const x = r.left + r.width / 2, y = r.top + r.height;
                const s = limita(r.width / sp.m.bw, 0.2, 3);
                const arco = Math.min(70, p.height * 0.2);
                anima(sp.contenitore, [
                    { translate: piedi(sp, sp.x, sp.y), scale: sp.s },
                    { translate: piedi(sp, (sp.x + x) / 2, Math.min(sp.y, y) - arco), scale: (sp.s + s) / 2, offset: 0.5 },
                    { translate: piedi(sp, x, y), scale: s }
                ], { duration: T.viaggio, delay: i * T.scaglioneViaggio, easing: 'cubic-bezier(.5,0,.2,1)' });
            });
            // la sfocatura si dissolve e lo schermo di Showdown torna in vista mentre atterrano: sotto ci sono già i loro posti
            anima(fondo, { opacity: [1, 0] }, { duration: T.sfumo, delay: T.viaggio * 0.3 });
            const totale = (n - 1) * T.scaglioneViaggio + T.viaggio;
            dopo(Math.max(0, totale - T.rivela), () => { if (campo && campo.classList) { campo.classList.add('fp-rivela'); campo.classList.remove('fp-nascondi'); } });
            await attendi(totale + T.rivela * 0.8);
            return true;
        } finally {
            avvia();          // qualunque cosa succeda (salto, errore) la partita parte
            fine();
        }
    }

    return { T, pianoPrimoPiano, bersagliDiRiserva, abbinaBersagli, idDaSrc, immaginiDiSpalle, riproduci };
});
