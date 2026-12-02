// =====================================================
// METEO DEL PALCO — la grandine (battle.html)
//
// La base è quella di Showdown: lo schermo disegna da sé il fondale del meteo, e per la neve e per la grandine è lo stesso (un velo azzurro con la texture di ghiaccio: nel suo
// foglio di stile .snowscapeweather e .hailweather sono la stessa regola). Qui si aggiunge solo un tocco: ogni tanto un granello di ghiaccio cade in diagonale, in pixel art
// come gli sprite dello schermo, e a terra fa un saltello. Pochi e di rado: niente tempeste. Il meteo è quello vero della partita (battle.weather): i granelli compaiono quando
// parte la grandine (anche quella fissa di un formato) e si dissolvono quando finisce. Non cambia niente della partita.
//
//   MeteoPalco.grandine(S)        i granelli: { frame(ctx, dt, t), granelli, schizzi }; S = { w, h } (la tela piccola, in pixel: il palco diviso PIXEL)
//   MeteoPalco.collega(opzioni)   { doc, win, contenitore, meteo: () => 'hail' | ... }  -> { ferma() }: controlla il meteo e, con la grandine, dà al fondale di Showdown la
//                                 classe della neve e anima un canvas di granelli nel contenitore
//
// Funziona nel browser (self.MeteoPalco) e in Node (le particelle con un finto contesto: test/meteo-palco.test.js).
// =====================================================
(function (radice, fabbrica) {
    const M = fabbrica();
    if (typeof module === 'object' && module.exports) module.exports = M;
    else radice.MeteoPalco = M;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const rnd = (a, b) => a + Math.random() * (b - a);
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

    // =================================================
    // I GRANELLI, in pixel art: si disegnano su una tela piccola (S.w × S.h pixel, ingrandita dal browser senza sfumature) con quadratini interi. Un granello è un ciottolo di
    // ghiaccio di 4×4 pixel (o un mini diamante di 3×3, più lontano e più lento): bianco in alto a sinistra, azzurro in basso a destra, con una scia di due pixel. Cade sulla
    // diagonale delle grandini dei giochi (un pixel di lato ogni due di altezza: da sinistra in alto a destra in basso) e a terra fa un saltello di pixel. Ne parte uno ogni tanto.
    // =================================================
    const TINTE = { W: '#ffffff', P: '#cde6ff', L: '#9ccdff', B: '#6ab4ff' };
    const FORME = {
        grande: { righe: ['.WP.', 'WWPL', 'WPLL', '.LB.'], vy: 150, scia: true },
        piccolo: { righe: ['.W.', 'WPL', '.L.'], vy: 108, scia: false }
    };
    const PENDENZA = 0.5;                  // pixel di lato per ogni pixel di altezza (nei giochi: 4 ogni 8)

    // un granello come strisce orizzontali di una tinta sola: [x, y, larghezza, tinta], dall'angolo in alto a sinistra
    function strisce(righe) {
        const fatte = [];
        righe.forEach((riga, y) => {
            for (let x = 0; x < riga.length;) {
                let k = x;
                while (k < riga.length && riga[k] === riga[x]) k++;
                fatte.push([x, y, k - x, TINTE[riga[x]]]);
                x = k;
            }
        });
        return fatte;
    }
    for (const forma of Object.values(FORME)) forma.strisce = strisce(forma.righe);

    function grandine(S) {
        const { w, h } = S;
        const massimo = clamp(Math.round(6 * (w * h) / (142 * 116)), 3, 12);          // al più qualche granello alla volta (di più su un palco più grande)
        const granelli = [];           // quelli che stanno cadendo
        const schizzi = [];            // i pixel che saltano a terra
        let attesa = rnd(0.3, 1.2);    // secondi al prossimo

        // un granello parte sopra lo schermo e va, in diagonale, dove arriverà a terra (la partenza si calcola a ritroso dall'arrivo, come nei giochi)
        function lancia() {
            const piccolo = Math.random() < 0.4;
            const forma = piccolo ? 'piccolo' : 'grande';
            const suolo = h * rnd(0.6, 0.97);
            const xFine = rnd(0.03 * w, 0.97 * w);
            const y0 = -4;
            granelli.push({ forma, vy: FORME[forma].vy * rnd(0.9, 1.1), x: xFine - (suolo - y0) * PENDENZA, y: y0, suolo, xFine });
        }
        const quadro = (ctx, x, y, larg, alt, colore, alfa) => {
            ctx.globalAlpha = alfa;
            ctx.fillStyle = colore;
            ctx.fillRect(Math.round(x), Math.round(y), larg, alt);
        };

        return {
            granelli, schizzi,
            frame(ctx, dt) {
                // il prossimo granello: a volte due di fila, poi una pausa
                attesa -= dt;
                if (attesa <= 0 && granelli.length < massimo) {
                    lancia();
                    const sorte = Math.random();
                    attesa = sorte < 0.3 ? rnd(0.1, 0.3) : sorte < 0.95 ? rnd(0.4, 1.1) : rnd(1.6, 2.4);          // a volte due di fila, di solito uno alla volta, ogni tanto una pausa
                }

                for (let i = granelli.length - 1; i >= 0; i--) {
                    const g = granelli[i];
                    g.y += g.vy * dt;
                    g.x += g.vy * PENDENZA * dt;
                    if (g.y >= g.suolo) {
                        // a terra: un saltello di tre pixel
                        for (let k = 0; k < 3; k++) schizzi.push({ x: g.xFine, y: g.suolo, vx: rnd(-22, 22), vy: -rnd(24, 58), vita: rnd(0.2, 0.34), eta: 0 });
                        granelli.splice(i, 1);
                        continue;
                    }
                    const forma = FORME[g.forma];
                    if (forma.scia) {            // la scia: due pixel sempre più pallidi, sulla stessa diagonale (uno ogni due di altezza, un altro ogni quattro)
                        quadro(ctx, g.x - 1, g.y - 2, 1, 1, TINTE.P, 0.5);
                        quadro(ctx, g.x - 2, g.y - 4, 1, 1, TINTE.P, 0.28);
                    }
                    const px = Math.round(g.x), py = Math.round(g.y);
                    ctx.globalAlpha = 1;
                    for (const [dx, dy, larg, tinta] of forma.strisce) {
                        ctx.fillStyle = tinta;
                        ctx.fillRect(px + dx, py + dy, larg, 1);
                    }
                }

                for (let i = schizzi.length - 1; i >= 0; i--) {
                    const z = schizzi[i];
                    z.eta += dt;
                    if (z.eta >= z.vita) { schizzi.splice(i, 1); continue; }
                    z.vy += 260 * dt;
                    z.x += z.vx * dt;
                    z.y += z.vy * dt;
                    quadro(ctx, z.x, z.y, 1, 1, TINTE.W, Math.min(1, 2 * (1 - z.eta / z.vita)));
                }
                ctx.globalAlpha = 1;
            }
        };
    }

    // =================================================
    // Il browser: la classe della neve al fondale di Showdown e un canvas di granelli nel contenitore finché il meteo è la grandine
    // =================================================
    function collega({ doc, win, contenitore, meteo }) {
        if (!doc || !win || !contenitore || typeof meteo !== 'function') return { ferma() {} };
        let canvas = null, ctx = null, eff = null, t = 0, ciclo = 0, ultimo = 0, acceso = false, w = 0, h = 0;
        const riduci = () => !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

        // Il fondale della grandine è già quello della neve (.hailweather e .snowscapeweather sono la stessa regola dello schermo di Showdown): lo schermo però cambia la classe a
        // ogni cambio di meteo, quindi la classe della neve si rimette qui. Se un giorno Showdown distingue le due cose, la grandine prende comunque quella della neve.
        function comeLaNeve() {
            if (typeof contenitore.querySelectorAll !== 'function') return;
            for (const e of contenitore.querySelectorAll('.weather.hailweather')) if (!e.classList.contains('snowscapeweather')) e.classList.add('snowscapeweather');
        }

        // la tela è piccola (un terzo del palco, circa 120 righe) e il browser la ingrandisce senza sfumarla: pixel grossi, come quelli degli sprite
        function misura() {
            const cw = contenitore.clientWidth, ch = contenitore.clientHeight;
            if (!cw || !ch || !canvas) return false;
            const p = clamp(Math.round(ch / 120), 2, 6);
            const tw = Math.max(40, Math.round(cw / p)), th = Math.max(30, Math.round(ch / p));
            if (tw === w && th === h && eff) return true;
            w = tw; h = th;
            canvas.width = w; canvas.height = h;
            eff = grandine({ w, h });
            return true;
        }
        function disegna(dt) {
            if (!misura()) return;
            ctx.clearRect(0, 0, w, h);
            eff.frame(ctx, dt, t);
        }
        function gira(ora) {
            ciclo = 0;
            if (!acceso && !canvas) return;
            const dt = Math.min(0.05, Math.max(0.001, (ora - ultimo) / 1000 || 0.016));
            ultimo = ora;
            t += dt;
            if (!doc.hidden) { try { disegna(dt); } catch (e) { spegni(true); return; } }
            ciclo = win.requestAnimationFrame(gira);
        }
        function accendi() {
            if (acceso) return;
            if (riduci()) return;            // con "riduci movimento" resta il solo fondale di Showdown: niente granelli che cadono
            acceso = true;
            if (!canvas) {
                canvas = doc.createElement('canvas');
                canvas.className = 'mp-canvas';
                canvas.setAttribute('aria-hidden', 'true');
                ctx = canvas.getContext('2d');
                if (!ctx) { canvas = null; acceso = false; return; }
                contenitore.appendChild(canvas);
                w = h = 0; eff = null;
            }
            ultimo = win.performance ? win.performance.now() : 0;
            if (!ciclo) ciclo = win.requestAnimationFrame(gira);
            win.requestAnimationFrame(() => canvas && canvas.classList.add('acceso'));      // dissolvenza in entrata
        }
        function spegni(subito) {
            if (!acceso && !subito) return;
            acceso = false;
            if (!canvas) return;
            const c = canvas;
            const via = () => { if (!acceso && canvas === c) { if (ciclo) win.cancelAnimationFrame(ciclo); ciclo = 0; c.remove(); canvas = ctx = eff = null; } };
            c.classList.remove('acceso');
            if (subito) via(); else win.setTimeout(via, 700);       // si dissolve, poi si toglie
        }
        function controlla() {
            let attuale = '';
            try { attuale = String(meteo() || ''); } catch (e) { attuale = ''; }
            if (attuale === 'hail') { try { comeLaNeve(); } catch (e) { /* il fondale resta com'è */ } accendi(); } else spegni(false);
        }
        const timer = win.setInterval(controlla, 250);
        controlla();
        return { ferma() { win.clearInterval(timer); spegni(true); } };
    }

    return { grandine, collega, PENDENZA };
});
