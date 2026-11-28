/* fx.js: монетки. Взрыв монет от элемента к кошельку, дождь монет на новом уровне, плавный счетчик. */
(function () {
  'use strict';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function layer() { return document.getElementById('fx'); }
  function center(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  /** Монеты вылетают из from, описывают дугу и падают в to. */
  function coinBurst(from, to, n, plusText) {
    if (!from || !to) return;
    var a = center(from), b = center(to), L = layer();
    if (plusText) {
      var p = document.createElement('div'); p.className = 'fx-plus'; p.textContent = plusText;
      p.style.left = (a.x - 16) + 'px'; p.style.top = (a.y - 30) + 'px'; L.appendChild(p);
      p.animate([{ transform: 'translateY(0)', opacity: 0 }, { transform: 'translateY(-14px)', opacity: 1, offset: .2 }, { transform: 'translateY(-46px)', opacity: 0 }], { duration: 1100, easing: 'ease-out' }).onfinish = function () { p.remove(); };
    }
    if (reduce) { bump(to); return; }
    n = n || 8;
    for (var i = 0; i < n; i++) (function (i) {
      var c = document.createElement('span'); c.className = 'coin'; L.appendChild(c);
      var ang = Math.random() * Math.PI * 2, r = 30 + Math.random() * 40;
      var mx = a.x + Math.cos(ang) * r, my = a.y + Math.sin(ang) * r - 40 - Math.random() * 30;
      var dur = 650 + Math.random() * 350, delay = i * 35;
      c.animate([
        { transform: 'translate(' + (a.x - 9) + 'px,' + (a.y - 9) + 'px) scale(.4) rotateY(0deg)', opacity: 0 },
        { transform: 'translate(' + (mx - 9) + 'px,' + (my - 9) + 'px) scale(1.1) rotateY(180deg)', opacity: 1, offset: .35 },
        { transform: 'translate(' + (b.x - 9) + 'px,' + (b.y - 9) + 'px) scale(.6) rotateY(540deg)', opacity: .9 }
      ], { duration: dur, delay: delay, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'both' }).onfinish = function () {
        c.remove(); if (i === n - 1) bump(to);
      };
    })(i);
  }

  function bump(el) { if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }

  /** Дождь монет сверху (новый уровень). */
  function coinRain(n) {
    if (reduce) return;
    var L = layer(), W = window.innerWidth, H = window.innerHeight;
    for (var i = 0; i < (n || 40); i++) (function () {
      var c = document.createElement('span'); c.className = 'coin' + (Math.random() > .6 ? ' coin-lg' : ''); L.appendChild(c);
      var x = Math.random() * W, drift = (Math.random() - .5) * 120, dur = 1400 + Math.random() * 1200;
      c.animate([
        { transform: 'translate(' + x + 'px,-40px) rotateY(0deg) rotate(0deg)' },
        { transform: 'translate(' + (x + drift) + 'px,' + (H + 40) + 'px) rotateY(' + (720 + Math.random() * 720) + 'deg) rotate(' + (Math.random() * 360) + 'deg)' }
      ], { duration: dur, delay: Math.random() * 600, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'both' }).onfinish = function () { c.remove(); };
    })();
  }

  /** Плавный счетчик числа в элементе. */
  function countUp(el, from, to, fmt, dur) {
    if (!el) return;
    fmt = fmt || function (v) { return Math.round(v); };
    if (reduce || from === to) { el.textContent = fmt(to); return; }
    var t0 = performance.now(); dur = dur || 700;
    (function step(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  window.FX = { coinBurst: coinBurst, coinRain: coinRain, countUp: countUp, bump: bump };
})();
