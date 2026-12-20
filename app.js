/* app.js: мини-апп Pulse. Данные приходят из API (Apps Script) после проверки входа. Здесь нет личных данных. */
(function () {
  'use strict';

  var API_URL = 'https://script.google.com/macros/s/AKfycbyp3Vx578ThVzTsSWTA0CIen-vpSsRXh1vg8JFDwrHx-BYmYlVVWCuyjhajmeJto3OuFQ/exec';
  var TG = window.Telegram && window.Telegram.WebApp;
  if (TG && !TG.initData) TG = null; // открыто в обычном браузере
  var INIT = (TG && TG.initData) || '';
  var DEMO = /[?&]demo=1/.test(location.search) || window.__PULSE_DEMO === true;
  var K_CACHE = 'pulse_cache_v1', K_LOGIN = 'pulse_login_v1', K_UI = 'pulse_ui_v1', K_LEVEL = 'pulse_level_v1';

  var S = null;      // состояние: операции, счета, категории...
  var G = null;      // геймификация (считается из S)
  var ui = Object.assign({ tab: 'today', month: '', noDebt: false, q: '', cat: '', opsMonth: '', opsLimit: 150, calMonth: '', calcDebt: 'cards', calcPay: 0 }, store(K_UI) || {});
  ui.opsLimit = 150; ui.q = '';

  /* ===================== Утилиты ===================== */

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function store(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null');
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  function saveUi() { store(K_UI, { tab: ui.tab, noDebt: ui.noDebt, calcDebt: ui.calcDebt }); }
  function todayMsk() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch (e) { return ymdFromUTC(new Date(Date.now() + 3 * 3600e3)); }
  }
  function haptic(kind) {
    try {
      if (!TG || !TG.HapticFeedback) return;
      if (kind === 'ok') TG.HapticFeedback.notificationOccurred('success');
      else if (kind === 'err') TG.HapticFeedback.notificationOccurred('error');
      else TG.HapticFeedback.impactOccurred(kind || 'light');
    } catch (e) { }
  }
  function money(n) { return fmtMoney(n); }
  function signed(o) { return (o.type === T_INC ? '+' : o.type === T_EXP ? '−' : '') + fmtNum(o.amount, o.amount % 1 ? 2 : 0) + ' ₽'; }

  var toastTimer;
  function toast(text, btnText, onBtn, ms) {
    $('toastText').textContent = text;
    var b = $('toastBtn');
    b.hidden = !btnText; b.textContent = btnText || '';
    b.onclick = function () { $('toast').hidden = true; if (onBtn) onBtn(); };
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').hidden = true; }, ms || (btnText ? 5000 : 2600));
  }
  function toastErr(e) { haptic('err'); toast((e && e.error) || (e && e.message) || 'Ошибка связи, попробуй еще раз'); }

  /* ===================== API ===================== */

  function authPayload() {
    if (INIT) return { initData: INIT };
    var l = store(K_LOGIN);
    return l && l.hash ? { login: l } : null;
  }
  function api(method, params) {
    if (DEMO) return new Promise(function (res) { setTimeout(function () { res(Demo.api(method, params || {})); }, 120); });
    var a = authPayload();
    if (!a) return Promise.reject({ code: 403, error: 'Нужен вход' });
    return fetch(API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ method: method, params: params || {} }, a)) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw j; return j.data; });
  }

  /* ===================== Состояние ===================== */

  function unpack(d) {
    var o = d.ops, types = { e: T_EXP, i: T_INC, t: T_TR };
    var ops = o.rows.map(function (r) {
      return { id: r[0], date: r[1], type: types[r[2]], account: o.accs[r[3]], category: o.cats[r[4]], amount: r[5], note: r[6] || '',
        account2: r[7] >= 0 ? o.accs[r[7]] : '', debt: r[8] || '', src: r[9] ? 'апп' : 'импорт', created: r[10] || '', deleted: !!r[11] };
    });
    return { today: todayMsk(), accounts: d.accounts, categories: d.categories, ops: ops, payments: d.payments, debts: d.debts, habits: d.habits,
      marks: d.marks.map(function (m) { return { date: m[0], habit: m[1] }; }), rates: d.rates || {}, settings: d.settings || {} };
  }
  function saveCache() { if (!DEMO) store(K_CACHE, S); }
  function recompute() { S.today = todayMsk(); G = gameStats(activeHabits(), S.marks, S.ops, S.today); }

  function cat(type, name) {
    return S.categories.filter(function (c) { return c.type === type && c.name === name; })[0] || { type: type, name: name, icon: type === T_TR ? '⇄' : '•', color: '#999', group: '' };
  }
  function catsOf(type) { return S.categories.filter(function (c) { return c.type === type && c.active !== false; }).sort(function (a, b) { return a.order - b.order; }); }
  function activeAccounts() { return S.accounts.filter(function (a) { return a.active !== false; }).sort(function (a, b) { return a.order - b.order; }); }
  function activeHabits() { return S.habits.filter(function (h) { return h.active !== false; }).sort(function (a, b) { return a.order - b.order; }); }
  function defAcc() {
    var n = S.settings.defaultAccount, a = activeAccounts();
    if (n && a.some(function (x) { return x.name === n; })) return n;
    var d = a.filter(function (x) { return x.isDefault; })[0] || a[0];
    return d ? d.name : '';
  }
  function excl() { return ui.noDebt ? debtCategorySet(S.categories) : null; }
  function hasBalances() { return S.accounts.some(function (a) { return a.date; }); }
  function capitalNow() { return capitalAt(S.accounts, S.ops, S.today, S.rates); }

  /* ===================== Каркас ===================== */

  function render() {
    recompute();
    renderTop();
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === ui.tab); });
    if (window.Charts) Charts.disposeAll();
    var c = $('content');
    var views = { today: viewToday, ops: viewOps, charts: viewCharts, budget: viewBudget, debts: viewDebts, calendar: viewCalendar, settings: viewSettings };
    c.innerHTML = (views[ui.tab] || viewToday)();
    var after = { charts: drawCharts, debts: drawDebts, ops: renderOpsList, today: drawToday };
    if (after[ui.tab]) after[ui.tab]();
    $('fab').hidden = ui.tab === 'settings';
    renderTree();
    checkLevelUp();
  }

  function go(tab) {
    if (tab === ui.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    ui.tab = tab; saveUi(); render(); window.scrollTo(0, 0); haptic('light');
  }

  function renderTop() {
    var L = G.level, bars = '';
    for (var i = 0; i < 10; i++) bars += '<i><b style="width:' + Math.round(Math.max(0, Math.min(1, L.progress * 10 - i)) * 100) + '%"></b></i>';
    $('top').innerHTML =
      '<div class="lvl"><div class="lvl-badge"><span class="coin" data-l="' + L.level + '"></span></div>' +
      '<div class="lvl-info"><div class="lvl-title">' + esc(L.title) + ' <span class="muted small">· уровень ' + L.level + '</span></div>' +
      '<div class="lvl-bar">' + bars + '</div><div class="lvl-xp">' + fmtNum(L.inLevel) + ' / ' + fmtNum(L.need) + ' XP до ур. ' + (L.level + 1) + '</div></div></div>' +
      '<div class="purse" id="purse" title="Монеты (XP)"><span class="coin"></span><span id="purseVal">' + fmtNum(L.xp) + '</span></div>' +
      '<button class="icon-btn gear" data-tab="settings" aria-label="Настройки"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg></button>';
  }

  function checkLevelUp() {
    var prev = +store(K_LEVEL) || 0, L = G.level.level;
    if (!prev) { store(K_LEVEL, L); return; }
    if (L > prev) {
      store(K_LEVEL, L);
      setTimeout(function () {
        openSheet('<div class="levelup"><span class="coin coin-xl" data-l="' + L + '"></span><h2>Уровень ' + L + '!</h2><p>Новый титул: <b>' + esc(G.level.title) + '</b></p>' +
          '<p class="muted small">Следующий уровень через ' + fmtNum(G.level.need - G.level.inLevel) + ' XP</p></div><button class="primary-btn gold" data-act="close">Забрать награду</button>');
        FX.coinRain(48); haptic('ok');
      }, 500);
    } else if (L < prev) store(K_LEVEL, L);
  }

  /* ===================== Сегодня ===================== */

  function viewToday() {
    var t = S.today, ym = ymOf(t), mt = monthTotals(S.ops)[ym] || { income: 0, expense: 0 };
    var lim = computeLimits(S.ops, S.categories, t);
    var html = '<div class="grid grid-2 grid-today">';
    // Казна
    var cap = hasBalances() ? capitalNow() : null;
    html += '<section class="card hero span-2">' +
      '<div class="hero-label"><span class="coin"></span>Казна</div>' +
      '<div class="hero-value" id="capVal">' + (cap === null ? '?' : money(cap)) + '</div>' +
      (cap === null ? '<button class="hero-cta" data-tab="settings">Введи остатки счетов один раз</button>' : '<div class="muted small">все счета, валюта по курсу ЦБ на ' + (S.rates.date ? ymdDM(S.rates.date) : '-') + '</div>') +
      '<div class="hero-row"><div><span class="muted">Доход за ' + MONTHS_RU[+ym.slice(5) - 1].toLowerCase() + '</span><b>' + money(mt.income) + '</b></div>' +
      '<div><span class="muted">Расход</span><b>' + money(mt.expense) + '</b></div>' +
      '<div><span class="muted">Сальдо</span><b>' + (mt.income - mt.expense >= 0 ? '+' : '') + money(mt.income - mt.expense) + '</b></div></div>' +
      stacksSvg() + '</section>';
    // Лимиты
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Можно потратить</div><div class="card-sub">гибкие траты, план ' + fmtShort(lim.budget) + ' в месяц</div></div></div>' +
      '<div class="limits">' + ringsSvg(lim) + '<div class="limit-list">' +
      limitRow('Сегодня', lim.day, 'var(--ring-day)') + limitRow('Неделя', lim.week, 'var(--ring-week)') + limitRow('Месяц', lim.month, 'var(--ring-month)') +
      '</div></div><div class="hint-line">' + paceText(lim) + '</div></section>';
    // Привычки
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Привычки</div><div class="card-sub">10 XP за отметку, +5 за каждую неделю серии</div></div>' +
      '<span class="tag">🔥 ' + bestStreak() + '</span></div><div class="habits">' + activeHabits().map(habitTile).join('') + '</div>' +
      '<div class="logday' + (G.logToday ? ' done' : '') + '">' + (G.logToday ? '<span>✓ День учтен, +5 XP</span><span class="muted small">' + G.logStreak + ' дн подряд</span>'
        : '<span>Траты за сегодня не внесены</span><button class="chip-btn" data-act="nospend">Сегодня без трат</button>') + '</div></section>';
    // Быстрый ввод
    var tpl = quickTemplates(S.ops, S.categories, 8, t).filter(function (x) { return x.type === T_EXP; });
    html += '<section class="card"><div class="card-h"><div><div class="card-t">В один тап</div><div class="card-sub">повторить последнюю сумму</div></div><button class="link" data-act="add">Другая сумма</button></div>' +
      '<div class="quick">' + (tpl.length ? tpl.map(function (x) {
        var c = cat(x.type, x.category);
        return '<button class="qchip" data-act="quick" data-cat="' + esc(x.category) + '" data-amount="' + x.lastAmount + '"><span>' + esc(c.icon) + '</span>' + esc(x.category) + ' <b>' + fmtNum(x.lastAmount) + '</b></button>';
      }).join('') : '<div class="muted">Появятся после первых трат</div>') + '</div></section>';
    // Платежи
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Ближайшие платежи</div><div class="card-sub">7 дней и просроченные</div></div><button class="link" data-tab="calendar">Календарь</button></div>' + upcomingList() + '</section>';
    html += '</div>';
    return html;
  }

  function drawToday() {
    var cv = $('capVal');
    if (cv && hasBalances()) { var v = capitalNow(); FX.countUp(cv, v * 0.97, v, money, 600); }
  }

  function limitRow(label, x, color) {
    var over = x.left < 0;
    return '<div class="limit-row"><span class="dot" style="background:' + (over ? 'var(--bad)' : color) + '"></span><span class="lbl">' + label + '</span>' +
      '<span class="val' + (over ? ' bad' : '') + '">' + (over ? 'перерасход ' + money(-x.left) : money(x.left)) + '</span>' +
      '<span class="of">потрачено ' + fmtNum(x.spent) + ' из ' + fmtNum(x.limit) + '</span></div>';
  }
  function paceText(lim) {
    if (!lim.budget) return 'Задай план гибких трат в настройках, и появятся лимиты.';
    var d = lim.month.spent - lim.pace;
    return d > 0 ? 'Идешь быстрее плана на <b class="bad">' + money(d) + '</b>. Осталось дней: ' + lim.daysLeft + '.'
      : 'Идешь в рамках плана, запас <b class="good">' + money(-d) + '</b>. Осталось дней: ' + lim.daysLeft + '.';
  }
  function ringsSvg(lim) {
    var rows = [[lim.day, 'var(--ring-day)', 64], [lim.week, 'var(--ring-week)', 48], [lim.month, 'var(--ring-month)', 32]], out = '';
    rows.forEach(function (r) {
      var x = r[0], C = 2 * Math.PI * r[2], frac = x.limit > 0 ? Math.min(1, x.spent / x.limit) : (x.spent > 0 ? 1 : 0), over = x.spent > x.limit + 0.5;
      out += '<circle class="track" cx="75" cy="75" r="' + r[2] + '" stroke-width="12"/>' +
        '<circle cx="75" cy="75" r="' + r[2] + '" stroke-width="12" stroke="' + (over ? 'var(--bad)' : r[1]) + '" stroke-dasharray="' + (frac * C).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 75 75)"><title>' + fmtNum(x.spent) + ' из ' + fmtNum(x.limit) + '</title></circle>';
    });
    var left = lim.day.left;
    return '<svg class="rings" viewBox="0 0 150 150" role="img" aria-label="Лимиты на день, неделю и месяц">' + out +
      '<text x="75" y="80" text-anchor="middle" font-size="14"' + (left < 0 ? ' style="fill:var(--bad)"' : '') + '>' + fmtShort(Math.abs(left)) + '</text></svg>';
  }

  /** Казна: стопки монет = сальдо последних 6 месяцев (1 монета = 20 тыс). */
  function stacksSvg() {
    var mt = monthTotals(S.ops), ym = ymOf(S.today), months = [];
    for (var i = 5; i >= 0; i--) months.push(ymAdd(ym, -i));
    var W = 600, colW = W / 6, base = 84, out = '';
    months.forEach(function (m, i) {
      var x = mt[m] || { income: 0, expense: 0 }, net = x.income - x.expense, n = Math.min(10, Math.round(Math.abs(net) / 20000)), cx = colW * i + colW / 2;
      if (!n && net) n = 1;
      for (var k = 0; k < n; k++) {
        var cy = net >= 0 ? base - k * 7 : base + 6 + k * 5;
        if (net < 0 && k > 3) break;
        out += '<ellipse cx="' + cx + '" cy="' + (cy + 2.5) + '" rx="21" ry="6" fill="' + (net >= 0 ? '#8a5a0c' : '#5a1f1f') + '"/>' +
          '<ellipse cx="' + cx + '" cy="' + cy + '" rx="21" ry="6" fill="url(#' + (net >= 0 ? 'gG' : 'gR') + ')" stroke="rgba(255,240,190,.35)" stroke-width=".8"/>';
      }
      var topY = net >= 0 ? base - Math.max(0, n - 1) * 7 - 12 : base - 8;
      out += '<text x="' + cx + '" y="' + topY + '" text-anchor="middle" font-size="12" font-weight="700" fill="' + (net >= 0 ? '#ffd66b' : '#ff9b8f') + '">' + (net >= 0 ? '+' : '−') + fmtShort(Math.abs(net)) + '</text>' +
        '<text x="' + cx + '" y="124" text-anchor="middle" font-size="12" fill="rgba(255,238,190,.6)">' + MONTHS_SHORT[+m.slice(5) - 1] + '</text>';
    });
    return '<svg class="stacks" viewBox="0 0 600 130" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Сальдо по месяцам монетами"><defs>' +
      '<linearGradient id="gG" x1="0" x2="1"><stop offset="0" stop-color="#c98a1c"/><stop offset=".45" stop-color="#ffe08a"/><stop offset="1" stop-color="#d49a2a"/></linearGradient>' +
      '<linearGradient id="gR" x1="0" x2="1"><stop offset="0" stop-color="#7a2b2b"/><stop offset=".5" stop-color="#c25a4f"/><stop offset="1" stop-color="#7a2b2b"/></linearGradient></defs>' +
      '<line x1="0" x2="600" y1="' + (base + 9) + '" y2="' + (base + 9) + '" stroke="rgba(255,238,190,.15)"/>' + out + '</svg>';
  }

  function bestStreak() {
    var b = 0; activeHabits().forEach(function (h) { var s = G.habits[h.id]; if (s && s.streak > b) b = s.streak; }); return b;
  }
  function habitTile(h) {
    var s = G.habits[h.id] || { streak: 0, best: 0, doneToday: false }, set = G.sets[h.id] || {}, days = '';
    for (var i = 6; i >= 0; i--) {
      var d = ymdAdd(S.today, -i);
      days += '<span class="' + (set[d] ? 'on' : '') + (i === 0 ? ' today' : '') + '" data-act="habitday" data-habit="' + esc(h.id) + '" data-day="' + d + '" title="' + ymdDM(d) + '"></span>';
    }
    return '<button class="habit' + (s.doneToday ? ' done' : '') + '" data-act="habit" data-habit="' + esc(h.id) + '">' +
      (s.doneToday ? '<span class="coin h-check"></span>' : '') +
      '<span class="h-icon">' + esc(h.icon || '⭐') + '</span><span class="h-name">' + esc(h.name) + '</span>' +
      '<span class="h-streak">' + (s.streak ? '🔥 ' + s.streak + ' дн' : 'серии нет') + (s.best > s.streak ? ' · рекорд ' + s.best : '') + '</span>' +
      (s.forgiven ? '<span class="h-streak" title="Один пропуск за 7 дней не обнуляет серию">🛡 щит потрачен</span>' : '') + '<span class="h-days">' + days + '</span></button>';
  }

  function upcomingList() {
    var t = S.today, until = ymdAdd(t, 7), list = [];
    [ymOf(t), ymOf(until)].filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (ym) {
      paymentStatuses(S.payments, S.ops, ym, t).forEach(function (oc) {
        if (oc.status === 'paid' || oc.from > until) return;
        if (oc.status === 'overdue' && ymOf(oc.to) !== ymOf(t)) return;
        list.push(oc);
      });
    });
    if (!list.length) return '<div class="empty">На неделю платежей нет</div>';
    return '<div class="list">' + list.slice(0, 8).map(payRow).join('') + '</div>';
  }

  var STATUS_TXT = { paid: 'оплачено', overdue: 'просрочено', now: 'сейчас', soon: 'скоро', planned: 'план' };
  function payRow(oc) {
    var p = oc.payment, c = cat(p.type, p.category), inc = p.type === T_INC;
    var when = oc.from === oc.to ? dayLabel(oc.from, S.today) : ymdDM(oc.from) + '-' + ymdDM(oc.to);
    var st = inc && oc.status === 'paid' ? 'получено' : inc && oc.status === 'overdue' ? 'не пришло' : STATUS_TXT[oc.status];
    return '<button class="row" data-act="payment" data-id="' + p.id + '" data-ym="' + ymOf(oc.from) + '"><span class="row-ic">' + esc(c.icon) + '</span>' +
      '<span class="row-main"><span class="row-t">' + esc(p.name) + '</span><span class="row-s">' + when + (p.confirmed ? '' : ' · <span class="tag check">проверь</span>') + '</span></span>' +
      '<span class="row-v' + (inc ? ' good' : '') + '">' + (oc.paid ? fmtNum(oc.paid) : '~' + fmtNum(p.amount)) + ' ₽<small><span class="tag ' + oc.status + '">' + st + '</span></small></span></button>';
  }

  /* ===================== Операции ===================== */

  function viewOps() {
    var months = {}; liveOps(S.ops).forEach(function (o) { months[ymOf(o.date)] = 1; });
    var ms = Object.keys(months).sort().reverse();
    var cats = {}; liveOps(S.ops).forEach(function (o) { if (o.type !== T_TR) cats[o.category] = 1; });
    return '<div class="page-title">Операции</div><div class="toolbar">' +
      '<input class="input" id="opsQ" type="search" placeholder="Поиск по примечанию, категории, сумме" value="' + esc(ui.q) + '">' +
      '<select class="input" id="opsMonth" style="flex:0 1 170px"><option value="">Все месяцы</option>' + ms.map(function (m) { return '<option value="' + m + '"' + (ui.opsMonth === m ? ' selected' : '') + '>' + ymHuman(m) + '</option>'; }).join('') + '</select>' +
      '<select class="input" id="opsCat" style="flex:0 1 190px"><option value="">Все категории</option>' + Object.keys(cats).sort().map(function (c) { return '<option' + (ui.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '</div><div class="card" id="opsList"></div>';
  }

  function renderOpsList() {
    var q = normalize(ui.q).trim();
    var list = liveOps(S.ops).filter(function (o) {
      if (ui.opsMonth && ymOf(o.date) !== ui.opsMonth) return false;
      if (ui.cat && o.category !== ui.cat) return false;
      if (q && normalize(o.note + ' ' + o.category + ' ' + o.account + ' ' + o.amount).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id; });
    var inc = 0, exp = 0; list.forEach(function (o) { if (o.type === T_INC) inc += o.amount; else if (o.type === T_EXP) exp += o.amount; });
    var html = '<div class="card-h"><div class="card-sub">' + list.length + ' операций · доход <b class="good">' + money(inc) + '</b> · расход <b>' + money(exp) + '</b></div></div>';
    var shown = list.slice(0, ui.opsLimit), day = '', dayTotal = {};
    shown.forEach(function (o) { if (o.type === T_EXP) dayTotal[o.date] = (dayTotal[o.date] || 0) + o.amount; });
    shown.forEach(function (o) {
      if (o.date !== day) { day = o.date; html += '<div class="day-h"><span>' + dayLabel(day, S.today) + '</span><span>' + (dayTotal[day] ? '−' + money(dayTotal[day]) : '') + '</span></div>'; }
      var c = cat(o.type, o.category);
      var title = o.type === T_TR ? 'Перевод: ' + o.account + ' → ' + o.account2 : o.category;
      html += '<button class="row" data-act="edit" data-id="' + o.id + '"><span class="row-ic">' + esc(c.icon) + '</span><span class="row-main"><span class="row-t">' + esc(title) + '</span>' +
        '<span class="row-s">' + esc([o.note, o.type === T_TR ? '' : o.account].filter(Boolean).join(' · ')) + '</span></span>' +
        '<span class="row-v' + (o.type === T_INC ? ' good' : '') + '">' + signed(o) + '</span></button>';
    });
    if (!list.length) html += '<div class="empty">Ничего не найдено</div>';
    if (list.length > shown.length) html += '<button class="ghost-btn" data-act="more" style="margin-top:10px">Показать еще (' + (list.length - shown.length) + ')</button>';
    $('opsList').innerHTML = html;
  }

  /* ===================== Графики ===================== */

  function monthsWithData() { var m = {}; liveOps(S.ops).forEach(function (o) { m[ymOf(o.date)] = 1; }); return Object.keys(m).sort(); }

  function viewCharts() {
    if (!ui.month) ui.month = ymOf(S.today);
    var ym = ui.month, ex = excl(), mt = monthTotals(S.ops, ex), m = mt[ym] || { income: 0, expense: 0 }, prev = mt[ymAdd(ym, -1)] || { income: 0, expense: 0 };
    var save = m.income ? (m.income - m.expense) / m.income : 0;
    function delta(a, b, invert) { if (!b) return ''; var d = (a - b) / b * 100, good = invert ? d < 0 : d > 0; return '<span class="' + (good ? 'good' : 'bad') + '">' + (d > 0 ? '▲' : '▼') + ' ' + Math.abs(d).toFixed(0) + '%</span> к прошлому'; }
    var cap = hasBalances() ? capitalNow() : null;
    return '<div class="page-title">Графики</div><div class="toolbar">' +
      '<div class="month-nav"><button data-act="month" data-d="-1" aria-label="Прошлый месяц">‹</button><span>' + ymHuman(ym) + '</span><button data-act="month" data-d="1" aria-label="Следующий месяц">›</button></div>' +
      '<button class="switch' + (ui.noDebt ? ' on' : '') + '" data-act="nodebt"><i></i>Без долгов</button></div>' +
      '<div class="kpis">' +
      kpi('Доход', money(m.income), delta(m.income, prev.income)) + kpi('Расход', money(m.expense), delta(m.expense, prev.expense, true)) +
      kpi('Сальдо', (m.income - m.expense >= 0 ? '+' : '') + money(m.income - m.expense), '') +
      kpi('Норма сбережений', (save * 100).toFixed(0) + '%', 'доля дохода, что осталась') +
      kpi('Капитал', cap === null ? '?' : money(cap), cap === null ? 'введи остатки счетов' : 'на сегодня') + '</div>' +
      '<div class="grid grid-2">' +
      chartCard('Расходы по категориям', ymHuman(ym), 'chDonut', 'tall') +
      chartCard('Накопительно за месяц', 'этот месяц, среднее за 3 прошлых и план', 'chCum', 'tall') +
      chartCard('Доходы и расходы', '12 месяцев', 'chTrend', 'tall span-2') +
      chartCard('План и факт', ymHuman(ym) + ', красным перерасход', 'chPlan', '') +
      chartCard('Куда ушел доход', ymHuman(ym), 'chWater', 'tall') +
      chartCard('Капитал', 'остаток всех счетов на конец месяца', 'chCap', '') +
      chartCard('Привычки', 'сколько отмечено за день, полгода', 'chHabits', 'short') +
      chartCard('Траты по дням', ym.slice(0, 4) + ' год', 'chHeat', 'heat span-2') +
      '</div>';
  }
  function kpi(l, v, d) { return '<div class="kpi"><div class="kpi-l">' + l + '</div><div class="kpi-v">' + v + '</div><div class="kpi-d">' + (d || '&nbsp;') + '</div></div>'; }
  function chartCard(title, sub, id, cls) {
    var span = /span-2/.test(cls) ? ' span-2' : '';
    return '<section class="card' + span + '"><div class="card-h"><div><div class="card-t">' + title + '</div><div class="card-sub">' + sub + '</div></div></div><div class="chart ' + cls.replace('span-2', '') + '" id="' + id + '"><div class="chart-empty">Загружаю график…</div></div></section>';
  }
  function drawCharts() {
    Charts.load().then(function () {
      if (ui.tab !== 'charts') return;
      var ym = ui.month, ex = excl(), first = monthsWithData()[0] || ym;
      ['chDonut', 'chCum', 'chTrend', 'chPlan', 'chWater', 'chCap', 'chHabits', 'chHeat'].forEach(function (id) { $(id).innerHTML = ''; });
      Charts.donut($('chDonut'), S, ym, ex);
      Charts.cumulative($('chCum'), S, ym, ex, S.today);
      Charts.trend($('chTrend'), S, ym, ex, 12);
      Charts.planFact($('chPlan'), S, ym, ex);
      Charts.waterfall($('chWater'), S, ym, ex);
      Charts.capital($('chCap'), capitalSeries(S.accounts, S.ops, first, S.today, S.rates));
      Charts.habitsHeat($('chHabits'), G, activeHabits(), S.today);
      Charts.heat($('chHeat'), S, +ym.slice(0, 4), ex);
    }).catch(function (e) { document.querySelectorAll('.chart').forEach(function (el) { el.innerHTML = '<div class="chart-empty">' + esc(e.message) + '</div>'; }); });
  }

  /* ===================== Дерево капитала (прокачка) ===================== */

  /** Дерево растет по стадиям уровня: 1 росток ... 5 могучее дерево с золотыми плодами. */
  function treeSvg(stage) {
    var g = '', trunkH = [0, 10, 16, 22, 26, 30][stage], top = 50 - trunkH;
    g += '<ellipse cx="32" cy="58" rx="' + (8 + stage * 3) + '" ry="3" fill="rgba(0,0,0,.35)"/>';
    g += '<path d="M32 58 V' + top + '" stroke="#b98d43" stroke-width="' + (1.5 + stage * .7) + '" stroke-linecap="round"/>';
    if (stage === 1) return wrap(g + '<path d="M32 49 C26 46 24 41 25 38 C30 39 32 44 32 49Z" fill="#5bb57f"/><path d="M32 47 C37 44 40 40 40 36 C35 37 32 42 32 47Z" fill="#3f9a6e"/>');
    if (stage >= 3) g += '<path d="M32 ' + (top + 12) + ' L' + (24 - stage) + ' ' + (top + 4) + ' M32 ' + (top + 9) + ' L' + (40 + stage) + ' ' + (top + 1) + '" stroke="#b98d43" stroke-width="2" stroke-linecap="round"/>';
    var R = [0, 0, 9, 12, 14, 16][stage], blobs = [[0, -R * .3, R], [-R * .8, R * .25, R * .72], [R * .8, R * .2, R * .72], [0, -R * 1.05, R * .6]];
    var cols = ['#2f7a5c', '#3f9a6e', '#357f61', '#5bb57f'];
    blobs.slice(0, stage >= 4 ? 4 : 3).forEach(function (b, i) { g += '<circle cx="' + (32 + b[0]).toFixed(1) + '" cy="' + (top + b[1]).toFixed(1) + '" r="' + b[2].toFixed(1) + '" fill="' + cols[i] + '"/>'; });
    if (stage === 5) [[-9, 2], [7, -4], [1, 8], [12, 6], [-4, -10]].forEach(function (f) { g += '<circle cx="' + (32 + f[0]) + '" cy="' + (top + f[1]) + '" r="2.4" fill="#f0d49a" stroke="#9b7232" stroke-width=".6"/>'; });
    return wrap(g);
    function wrap(x) { return '<svg viewBox="0 0 64 64" role="img" aria-label="Дерево капитала, стадия ' + stage + '">' + x + '</svg>'; }
  }
  function renderTree() {
    var el = $('treeCard'); if (!el || !G) return;
    var L = G.level, t = treeStage(L.level);
    el.innerHTML = treeSvg(t.stage) + '<span style="flex:1;min-width:0"><span class="tc-l">Уровень ' + L.level + '</span><br><span class="tc-s">' + esc(L.title) + ' · ' + esc(t.name.toLowerCase()) + '</span>' +
      '<span class="lvl-bar" style="display:flex"><i style="flex:1"><b style="width:' + Math.round(L.progress * 100) + '%"></b></i></span><span class="tc-s">' + fmtNum(L.inLevel) + ' / ' + fmtNum(L.need) + ' XP</span></span>';
  }
  function treeCardBig() {
    var L = G.level, t = treeStage(L.level), names = ['Росток', 'Саженец', 'Молодое дерево', 'Дерево', 'Могучее дерево'], from = [1, 3, 5, 8, 12];
    return '<section class="card"><div class="card-h"><div><div class="card-t">Дерево капитала</div><div class="card-sub">растет вместе с уровнем</div></div></div>' +
      '<div class="tree-big">' + treeSvg(t.stage) + '<div><div class="serif" style="font-size:26px;color:var(--gold-2)">' + esc(t.name) + '</div>' +
      '<div class="muted small">' + (t.nextLevel ? 'Следующая стадия на уровне ' + t.nextLevel + ', осталось ' + plural(t.nextLevel - L.level, 'уровень', 'уровня', 'уровней') : 'Максимальная стадия, золотые плоды') + '</div>' +
      '<div class="stages">' + names.map(function (n, i) { return '<span class="' + (i + 1 === t.stage ? 'on' : i + 1 < t.stage ? 'done' : '') + '">' + (i + 1 < t.stage ? '✓ ' : '') + n + ' · ур. ' + from[i] + '</span>'; }).join('') + '</div></div></div></section>';
  }

  /* ===================== Бюджет по категориям ===================== */

  function viewBudget() {
    if (!ui.month) ui.month = ymOf(S.today);
    var ym = ui.month, b = categoryBudget(S.ops, S.categories, ym, S.today), cur = ym === ymOf(S.today);
    var over = b.items.filter(function (x) { return x.status === 'over'; }).length, risk = b.items.filter(function (x) { return x.status === 'risk'; }).length;
    var html = '<div class="page-title">Бюджет</div><div class="toolbar"><div class="month-nav"><button data-act="month" data-d="-1" aria-label="Прошлый месяц">‹</button><span>' + ymHuman(ym) + '</span><button data-act="month" data-d="1" aria-label="Следующий месяц">›</button></div>' +
      '<button class="chip-btn" data-tab="settings">Изменить план</button></div>';
    html += '<div class="kpis kpis-4">' + kpi('План на месяц', money(b.plan), '') + kpi('Потрачено', money(b.spent), b.plan ? Math.round(b.spent / b.plan * 100) + '% плана' : '') +
      kpi(cur ? 'Прогноз на конец' : 'Итог', money(cur ? b.forecast : b.spent), b.plan ? '<span class="' + ((cur ? b.forecast : b.spent) > b.plan ? 'bad' : 'good') + '">' + ((cur ? b.forecast : b.spent) > b.plan ? 'выше плана на ' + money((cur ? b.forecast : b.spent) - b.plan) : 'в плане') + '</span>' : '') +
      kpi('Сигналы', (over ? over + ' перерасход' : '') + (over && risk ? ', ' : '') + (risk ? risk + ' под угрозой' : '') || 'все в плане', '') + '</div>';
    if (!b.items.length) return html + '<section class="card"><div class="empty">Нет плана и трат за этот месяц. План задается в Настройках.</div></section>';
    var groups = {}; b.items.forEach(function (x) { (groups[x.group || G_FLEX] = groups[x.group || G_FLEX] || []).push(x); });
    html += '<div class="grid grid-2">';
    [G_FLEX, G_FIXED, G_DEBT].concat(Object.keys(groups).filter(function (g) { return [G_FLEX, G_FIXED, G_DEBT].indexOf(g) < 0; })).forEach(function (g) {
      if (!groups[g]) return;
      var gp = groups[g].reduce(function (s, x) { return s + x.plan; }, 0), gs = groups[g].reduce(function (s, x) { return s + x.spent; }, 0);
      html += '<section class="card' + (g === G_FLEX ? ' span-2' : '') + '"><div class="card-h"><div class="card-t">' + esc(g) + '</div><div class="card-sub">' + money(gs) + ' из ' + money(gp) + '</div></div><div class="bud' + (g === G_FLEX ? ' bud-wide' : '') + '">' +
        groups[g].map(budRow).join('') + '</div></section>';
    });
    return html + '</div>';
    function budRow(x) {
      var pct = x.plan ? Math.min(1, x.spent / x.plan) : 1, fpct = x.plan && cur ? Math.min(1, x.forecast / x.plan) : 0;
      var st = x.status === 'over' ? '<span class="tag overdue">перерасход ' + money(x.spent - x.plan) + '</span>' : x.status === 'risk' && cur ? '<span class="tag soon">прогноз ' + money(x.forecast) + '</span>' : x.plan ? '<span class="muted small">осталось ' + money(x.left) + '</span>' : '<span class="tag check">без плана</span>';
      return '<button class="bud-row" data-act="budcat" data-v="' + esc(x.name) + '"><span class="row-ic">' + esc(x.icon || '•') + '</span><span class="bud-main"><span class="bud-top"><span class="row-t">' + esc(x.name) + '</span><span class="bud-v">' + fmtNum(x.spent) + ' <span class="muted">/ ' + fmtNum(x.plan) + '</span></span></span>' +
        '<span class="bud-bar ' + x.status + '"><i class="f" style="width:' + (fpct * 100).toFixed(1) + '%"></i><i style="width:' + (pct * 100).toFixed(1) + '%"></i></span>' + st + '</span></button>';
    }
  }

  /* ===================== Долги ===================== */

  function cardDebts() { return S.debts.filter(function (d) { return d.active !== false && d.kind === 'Кредитка'; }); }

  function viewDebts() {
    var ds = debtSummary(S.debts, S.ops, S.today);
    var html = '<div class="page-title">Долги</div><div class="grid grid-2">';
    html += '<section class="card"><div class="card-sub">Дата свободы (все, кроме долгов с отметкой "не в дату свободы")</div><div class="freedom"><div class="freedom-date">' +
      (ds.never ? 'не наступит' : ymHuman(ds.freedomYm)) + '</div><div class="muted">' + (ds.never ? 'платеж меньше процентов' : 'через ' + plural(ymDiff(ymOf(S.today), ds.freedomYm), 'месяц', 'месяца', 'месяцев')) + '</div></div>' +
      '<div class="stat-row"><div><span class="muted">Всего долгов</span><b>' + money(ds.total) + '</b></div>' +
      '<div><span class="muted">Проценты в месяц</span><b class="bad">' + money(ds.monthlyInterest) + '</b></div></div></section>';
    html += '<section class="card"><div class="card-h"><div class="card-t">Прогноз по кредиткам</div><span class="card-sub">лавина: сначала самая дорогая</span></div><div class="chart short" id="chDebt"></div></section>';
    html += '</div><div class="section-t">Мои долги</div><div class="grid grid-2">';
    ds.items.forEach(function (it) {
      var d = it.debt, p = it.plan;
      html += '<button class="card" style="text-align:left" data-act="debt" data-id="' + esc(d.id) + '"><div class="card-h"><div><div class="card-t">' + esc(d.name) + '</div><div class="card-sub">' +
        esc(d.kind) + (d.rate ? ' · ' + String(d.rate).replace('.', ',') + '% годовых' : ' · без процентов') + ' · платеж ' + money(d.monthly) + '</div></div><span class="link">Изменить</span></div>' +
        '<div class="kpi-v">' + money(it.est.balance) + '</div><div class="card-sub">оценка на сегодня: остаток на ' + (d.date ? ymdDM(d.date) : '-') + ' ' + money(d.balance) +
        (it.est.paid ? ', оплачено после ' + money(it.est.paid) : '') + (it.est.interest ? ', проценты +' + money(it.est.interest) : '') + '</div>' +
        '<div class="card-sub" style="margin-top:6px">' + (it.est.balance <= 0 ? 'Погашен 🎉' : p.never ? '<span class="bad">Платеж не покрывает проценты, минимум ' + money(p.minPayment) + '</span>' : 'Закроется: <b>' + ymHuman(p.endYm) + '</b>, переплата ' + money(p.interest)) +
        (d.inFreedom === false ? ' · не в дате свободы' : '') + '</div></button>';
    });
    html += '<button class="card" style="text-align:center;color:var(--accent)" data-act="debt" data-id="">+ Добавить долг</button></div>';
    // Калькулятор
    var opts = '<option value="cards"' + (ui.calcDebt === 'cards' ? ' selected' : '') + '>Все кредитки (лавина)</option>' +
      S.debts.filter(function (d) { return d.active !== false; }).map(function (d) { return '<option value="' + esc(d.id) + '"' + (ui.calcDebt === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>'; }).join('');
    html += '<div class="section-t">Калькулятор выхода из долга</div><section class="card"><div class="form-grid"><div class="field"><span class="label">Долг</span><select class="input" id="calcDebt">' + opts + '</select></div>' +
      '<div class="field"><span class="label">Плачу в месяц, ₽</span><input class="input num" id="calcPay" inputmode="numeric"></div></div>' +
      '<input type="range" id="calcRange" min="1000" max="200000" step="1000"><div class="calc-out" id="calcOut"></div><div class="chart short" id="chCalc"></div>' +
      '<div class="table-wrap" id="calcTable"></div></section>';
    return html;
  }

  function calcSource() {
    var ds = debtSummary(S.debts, S.ops, S.today), est = {};
    ds.items.forEach(function (it) { est[it.debt.id] = it.est.balance; });
    if (ui.calcDebt === 'cards') {
      var list = cardDebts().map(function (d) { return { id: d.id, name: d.name, balance: est[d.id] || 0, rate: d.rate, min: Math.min(+d.monthly || 0, 3000) }; }).filter(function (d) { return d.balance > 0; });
      var def = cardDebts().reduce(function (s, d) { return s + (+d.monthly || 0); }, 0);
      return { multi: true, list: list, def: def };
    }
    var d = S.debts.filter(function (x) { return x.id === ui.calcDebt; })[0];
    if (!d) { ui.calcDebt = 'cards'; return calcSource(); }
    return { multi: false, debt: d, balance: est[d.id] || 0, def: +d.monthly || 0 };
  }

  function drawDebts() {
    var startYm = ymOf(S.today), src0 = calcSource();
    // прогноз по кредиткам с текущими платежами
    Charts.load().then(function () {
      if (ui.tab !== 'debts') return;
      var cards = calcSourceCards();
      $('chDebt').innerHTML = '';
      Charts.debtArea($('chDebt'), avalanchePlan(cards.list, cards.def, startYm), cards.list);
      updateCalc();
    }).catch(function () { updateCalc(); });
    var pay = ui.calcPay || src0.def || 10000;
    $('calcPay').value = pay; $('calcRange').value = pay;
    $('calcDebt').onchange = function () { ui.calcDebt = this.value; ui.calcPay = 0; saveUi(); var s = calcSource(); $('calcPay').value = s.def; $('calcRange').value = s.def; updateCalc(); };
    $('calcPay').oninput = function () { ui.calcPay = +this.value.replace(/\D/g, '') || 0; $('calcRange').value = ui.calcPay; updateCalc(); };
    $('calcRange').oninput = function () { ui.calcPay = +this.value; $('calcPay').value = ui.calcPay; updateCalc(); };
    updateCalc();
  }
  function calcSourceCards() {
    var keep = ui.calcDebt; ui.calcDebt = 'cards'; var s = calcSource(); ui.calcDebt = keep; return s;
  }

  function updateCalc() {
    var src = calcSource(), pay = +$('calcPay').value.replace(/\D/g, '') || 0, startYm = ymOf(S.today), out, rows, table;
    if (src.multi) {
      var plan = avalanchePlan(src.list, pay, startYm);
      if (plan.never) { out = '<div style="grid-column:1/-1"><b class="bad">Не хватает</b><span>чтобы долг уменьшался, нужно хотя бы ' + money(plan.minBudget) + ' в месяц</span></div>'; rows = []; table = ''; }
      else {
        rows = plan.rows.map(function (r) { var b = 0; Object.keys(r.balances).forEach(function (k) { b += r.balances[k]; }); return { ym: r.ym, balance: b }; });
        out = '<div><b>' + (plan.months ? ymHuman(plan.endYm) : 'уже') + '</b><span>без долга</span></div><div><b>' + plural(plan.months, 'месяц', 'месяца', 'месяцев') + '</b><span>срок</span></div><div><b class="bad">' + money(plan.interest) + '</b><span>переплата</span></div>';
        if (src.list.length > 1) {
          var sb = snowballPlan(src.list, pay, startYm);
          if (!sb.never) {
            var diff = round2(sb.interest - plan.interest), order = function (p) { return src.list.slice().sort(function (a, b) { return (p.ends[a.id] || '9') < (p.ends[b.id] || '9') ? -1 : 1; }).map(function (d) { return esc(d.name) + ' ' + ymShort(p.ends[d.id]); }).join(' → '); };
            out += '<div class="vs"><div class="vs-h">Лавина против снежного кома</div>' +
              '<div class="vs-c on"><b>Лавина</b><span>сначала дорогой процент</span><em>' + ymHuman(plan.endYm) + ' · переплата ' + money(plan.interest) + '</em><small>' + order(plan) + '</small></div>' +
              '<div class="vs-c"><b>Снежный ком</b><span>сначала маленький остаток</span><em>' + ymHuman(sb.endYm) + ' · переплата ' + money(sb.interest) + '</em><small>' + order(sb) + '</small></div>' +
              '<div class="vs-n">' + (diff > 0 ? 'Лавина выгоднее на <b class="good">' + money(diff) + '</b>. Снежный ком быстрее дает «победу» над первым долгом.' : 'Разницы почти нет, выбирай, что мотивирует.') + '</div></div>';
          }
        }
        table = '<table class="tbl"><tr><th>Месяц</th>' + src.list.map(function (d) { return '<th>' + esc(d.name) + '</th>'; }).join('') + '<th>Проценты</th><th>Остаток</th></tr>' +
          plan.rows.slice(0, 36).map(function (r, i) {
            return '<tr><td>' + ymShort(r.ym) + '</td>' + src.list.map(function (d) { return '<td>' + fmtNum(r.pay[d.id] || 0) + '</td>'; }).join('') + '<td>' + fmtNum(r.interest) + '</td><td>' + fmtNum(rows[i].balance) + '</td></tr>';
          }).join('') + '</table>';
      }
    } else {
      var p = payoffPlan(src.balance, src.debt.rate, pay, startYm);
      if (p.never) { out = '<div style="grid-column:1/-1"><b class="bad">Не хватает</b><span>минимум ' + money(p.minPayment) + ' в месяц, иначе проценты съедают платеж</span></div>'; rows = []; table = ''; }
      else {
        rows = p.rows;
        out = '<div><b>' + (p.months ? ymHuman(p.endYm) : 'уже') + '</b><span>без долга</span></div><div><b>' + plural(p.months, 'месяц', 'месяца', 'месяцев') + '</b><span>срок</span></div><div><b class="bad">' + money(p.interest) + '</b><span>переплата</span></div>';
        table = '<table class="tbl"><tr><th>Месяц</th><th>Платеж</th><th>Проценты</th><th>Остаток</th></tr>' + p.rows.slice(0, 36).map(function (r) {
          return '<tr><td>' + ymShort(r.ym) + '</td><td>' + fmtNum(r.pay) + '</td><td>' + fmtNum(r.interest) + '</td><td>' + fmtNum(r.balance) + '</td></tr>';
        }).join('') + '</table>';
      }
    }
    $('calcOut').innerHTML = out;
    $('calcTable').innerHTML = table + (rows.length > 36 ? '<div class="muted small" style="padding-top:6px">Показаны первые 36 месяцев</div>' : '');
    if (window.echarts) { var el = $('chCalc'); el.innerHTML = ''; var old = echarts.getInstanceByDom(el); if (old) old.dispose(); Charts.payoffLine(el, rows); }
  }

  function plural(n, a, b, c) { var m = Math.abs(n) % 100, k = m % 10; return n + ' ' + (m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c); }

  /* ===================== Календарь платежей ===================== */

  function viewCalendar() {
    if (!ui.calMonth) ui.calMonth = ymOf(S.today);
    var ym = ui.calMonth, occ = paymentStatuses(S.payments, S.ops, ym, S.today), dim = daysInMonth(ym);
    var first = (ymdWeekday(ym + '-01') + 6) % 7, cells = '';
    ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].forEach(function (w) { cells += '<div class="wd">' + w + '</div>'; });
    for (var i = 0; i < first; i++) cells += '<div class="d out"></div>';
    for (var d = 1; d <= dim; d++) {
      var ymd = ym + '-' + pad2(d), here = occ.filter(function (o) { return o.from === ymd || (o.payment.rule === 'range' && o.to === ymd); });
      cells += '<div class="d' + (ymd === S.today ? ' today' : '') + '"><span class="n">' + d + '</span><span class="dots">' +
        here.map(function (o) { return '<i class="' + (o.payment.type === T_INC ? 'inc' : 'exp') + (o.status === 'paid' ? ' paid' : '') + '" title="' + esc(o.payment.name) + '"></i>'; }).join('') +
        '</span>' + here.slice(0, 2).map(function (o) { return '<span class="lbl">' + esc(o.payment.name) + '</span>'; }).join('') + '</div>';
    }
    var exp = occ.filter(function (o) { return o.payment.type === T_EXP; }), inc = occ.filter(function (o) { return o.payment.type === T_INC; });
    function sum(list, paid) { return list.reduce(function (s, o) { return s + (paid ? o.paid : (o.paid || o.payment.amount)); }, 0); }
    var unconf = S.payments.filter(function (p) { return p.active !== false && !p.confirmed; }).length;
    return '<div class="page-title">Платежи</div><div class="toolbar"><div class="month-nav"><button data-act="calmonth" data-d="-1">‹</button><span>' + ymHuman(ym) + '</span><button data-act="calmonth" data-d="1">›</button></div>' +
      '<button class="chip-btn" data-act="payment" data-id="">+ Платеж</button></div>' +
      (unconf ? '<div class="card" style="margin-bottom:14px"><b>Проверь ' + plural(unconf, 'платеж', 'платежа', 'платежей') + '</b><div class="card-sub">Я нашел их в истории трат. Открой каждый с меткой "проверь": поправь сумму и день или нажми "Все верно".</div></div>' : '') +
      '<div class="grid grid-2"><section class="card"><div class="cal">' + cells + '</div>' +
      '<div class="stat-row"><div><span class="muted">Обязательные расходы</span><b>~' + money(sum(exp)) + '</b></div><div><span class="muted">Ожидаемые доходы</span><b class="good">~' + money(sum(inc)) + '</b></div></div></section>' +
      '<section class="card"><div class="card-t" style="margin-bottom:6px">Расходы</div><div class="list">' + (exp.map(payRow).join('') || '<div class="empty">Нет</div>') + '</div>' +
      '<div class="card-t" style="margin:16px 0 6px">Доходы</div><div class="list">' + (inc.map(payRow).join('') || '<div class="empty">Нет</div>') + '</div></section></div>';
  }

  /* ===================== Настройки ===================== */

  function avgFact(name, months) {
    var mt = monthTotals(S.ops), ym = ymOf(S.today), s = 0;
    for (var i = 1; i <= months; i++) s += ((mt[ymAdd(ym, -i)] || { byCat: {} }).byCat[name] || 0);
    return s / months;
  }

  function viewSettings() {
    var accs = activeAccounts().concat(S.accounts.filter(function (a) { return a.active === false; }));
    var html = '<div class="page-title">Настройки</div><div class="grid grid-2">';
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Счета и остатки</div><div class="card-sub">Введи текущие остатки один раз. Дальше они считаются по операциям.</div></div></div>' +
      accs.map(function (a, i) {
        return '<div class="row"><span class="row-main"><span class="row-t">' + esc(a.name) + (a.isDefault || defAcc() === a.name ? ' <span class="tag">по умолчанию</span>' : '') + '</span>' +
          '<span class="row-s">' + (a.date ? 'остаток на ' + ymdDM(a.date) + ': ' + fmtNum(a.balance) + ' ' + a.currency + ' · сейчас ' + fmtNum(balanceAt(a, S.ops, S.today)) : 'остаток не введен') + '</span></span>' +
          '<input class="input num" style="width:120px" data-acc="' + i + '" inputmode="decimal" placeholder="' + a.currency + '" value="' + (a.date ? round2(balanceAt(a, S.ops, S.today)) : '') + '"></div>';
      }).join('') +
      '<div class="btn-row"><button class="primary-btn" data-act="saveacc">Сохранить остатки на сегодня</button></div>' +
      '<div class="field" style="margin-top:12px"><span class="label">Счет по умолчанию для быстрого ввода</span><select class="input" id="defAcc">' +
      activeAccounts().map(function (a) { return '<option' + (a.name === defAcc() ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></div></section>';
    var r = S.rates || {};
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Курсы валют</div><div class="card-sub">ЦБ РФ и рынок для USDT, обновляются каждое утро сами</div></div><button class="link" data-act="rates">Обновить</button></div>' +
      '<div class="calc-out"><div><b>' + (r.USD ? fmtNum(r.USD, 2) : '-') + '</b><span>USD</span></div><div><b>' + (r.EUR ? fmtNum(r.EUR, 2) : '-') + '</b><span>EUR</span></div><div><b>' + (r.USDT ? fmtNum(r.USDT, 2) : '-') + '</b><span>USDT</span></div></div>' +
      '<div class="card-sub">на ' + (r.date ? ymdHuman(r.date) : '-') + '</div>' +
      '<div class="card-h" style="margin-top:18px"><div><div class="card-t">Напоминания в Telegram</div><div class="card-sub">21:00 привычки и траты, 10:00 платежи</div></div>' +
      '<button class="switch' + (S.settings.reminders !== 'off' ? ' on' : '') + '" data-act="reminders"><i></i></button></div>' +
      (!INIT && !DEMO ? '<button class="ghost-btn" data-act="logout" style="margin-top:12px">Выйти на этом устройстве</button>' : '') + '</section>';
    // План
    var groups = [G_FLEX, G_FIXED, G_DEBT];
    html += '<section class="card span-2"><div class="card-h"><div><div class="card-t">План бюджета на месяц</div><div class="card-sub">Лимиты на день и неделю считаются из группы "Гибкие". Справа средний факт за 3 месяца.</div></div>' +
      '<button class="chip-btn" data-act="avgplan">Средний факт в план</button></div>' +
      groups.map(function (g) {
        var list = catsOf(T_EXP).filter(function (c) { return (c.group || G_FLEX) === g; });
        var total = list.reduce(function (s, c) { return s + (+c.plan || 0); }, 0);
        return '<div class="day-h"><span>' + g + '</span><span>' + money(total) + '</span></div>' + list.map(function (c) {
          return '<div class="row plan-row"><span class="row-ic">' + esc(c.icon) + '</span><span class="row-main"><span class="row-t">' + esc(c.name) + '</span><span class="row-s">факт ~' + fmtNum(avgFact(c.name, 3)) + ' ₽/мес</span></span>' +
            '<select class="input" style="width:140px" data-grp="' + esc(c.name) + '">' + groups.map(function (x) { return '<option' + (x === (c.group || G_FLEX) ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
            '<input class="input num" style="width:110px" data-plan="' + esc(c.name) + '" inputmode="numeric" value="' + (+c.plan || 0) + '"></div>';
        }).join('');
      }).join('') +
      '<div class="day-h"><span>Доходы (план)</span><span></span></div>' + catsOf(T_INC).map(function (c) {
        return '<div class="row"><span class="row-ic">' + esc(c.icon) + '</span><span class="row-main"><span class="row-t">' + esc(c.name) + '</span></span><input class="input num" style="width:110px" data-iplan="' + esc(c.name) + '" inputmode="numeric" value="' + (+c.plan || 0) + '"></div>';
      }).join('') +
      '<div class="btn-row"><button class="primary-btn" data-act="saveplan">Сохранить план</button></div></section>';
    var pins = String(S.settings.pinnedCats || '').split('|');
    html += treeCardBig();
    html += '<section class="card"><div class="card-h"><div><div class="card-t">Частые категории</div><div class="card-sub">4 плитки в окне операции. «Авто»: по последним 50 операциям</div></div></div><div class="form-grid">' +
      [0, 1, 2, 3].map(function (i) {
        return '<div class="field"><span class="label">Плитка ' + (i + 1) + '</span><select class="input" data-pin="' + i + '"><option value="">Авто</option>' +
          catsOf(T_EXP).map(function (c) { return '<option' + (pins[i] === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>';
      }).join('') + '</div><div class="btn-row"><button class="primary-btn" data-act="savepins">Сохранить</button></div></section>';
    html += '<section class="card span-2"><div class="card-t">Как считаются монеты</div><div class="card-sub" style="margin-top:6px;line-height:1.6">Привычка: 10 XP, плюс 5 за каждую полную неделю серии (до +50). День, когда ты что-то внес или отметил "без трат": 5 XP. ' +
      'Один пропуск за 7 дней серию не обнуляет. Уровень N требует 100×N XP. Отметить можно за последние 7 дней (точки под привычкой).</div></section>';
    html += '</div>';
    return html;
  }

  /* ===================== Нижний лист ===================== */

  var sheetState = null;
  function openSheet(html) {
    $('sheet').className = 'sheet';
    $('sheet').innerHTML = '<div class="grip"></div>' + html;
    $('sheet').hidden = false; $('backdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    if (TG && TG.BackButton) { TG.BackButton.show(); }
  }
  function closeSheet() {
    $('sheet').hidden = true; $('backdrop').hidden = true; sheetState = null;
    document.body.style.overflow = '';
    if (TG && TG.BackButton) TG.BackButton.hide();
  }

  /* ----- Операция: добавить или изменить (Pulse 2.0: клавиатура, календарь, счет списком, 4 частые + поиск) ----- */

  var K_LASTACC = 'pulse_lastacc_v1';
  function isTouch() { return window.matchMedia && matchMedia('(hover: none)').matches && window.innerWidth < 900; }
  function opAcc() {
    var last = store(K_LASTACC);
    return last && activeAccounts().some(function (a) { return a.name === last; }) ? last : defAcc();
  }

  function openOp(opts) {
    opts = opts || {};
    var o = opts.op;
    sheetState = o ? { kind: 'op', mode: 'edit', id: o.id, type: o.type, amount: String(o.amount).replace('.', ','), category: o.category, account: o.account, account2: o.account2 || '',
      date: o.date, note: o.note, debt: o.debt || '', cal: false }
      : { kind: 'op', mode: 'add', type: opts.type || T_EXP, amount: opts.amount ? String(opts.amount).replace('.', ',') : '', category: opts.category || '', account: opts.account || opAcc(), account2: '',
        date: opts.date || S.today, note: '', debt: '', cal: false };
    openSheet('<div id="opForm" class="opf-wrap"></div>');
    $('sheet').classList.add('sheet-op');
    renderOpForm('opAmt');
  }

  function topCats(type) {
    var tpl = quickTemplates(S.ops, S.categories, 50, S.today).filter(function (x) { return x.type === type; }).map(function (x) { return x.category; });
    var all = catsOf(type).map(function (c) { return c.name; });
    return tpl.filter(function (n) { return all.indexOf(n) >= 0; }).concat(all.filter(function (n) { return tpl.indexOf(n) < 0; }));
  }
  /** 4 частые: сначала закрепленные в Настройках, потом по последним 50 операциям. */
  function top4(type) {
    var all = catsOf(type).map(function (c) { return c.name; });
    var pinned = String(S.settings.pinnedCats || '').split('|').filter(function (n) { return n && all.indexOf(n) >= 0; });
    return pinned.concat(topCats(type).filter(function (n) { return pinned.indexOf(n) < 0; })).slice(0, 4);
  }
  function amountValue(st) { return evalAmount(String(st.amount || '')); }
  function dateText(ymd) {
    var lbl = ymd === S.today ? 'Сегодня' : ymd === ymdAdd(S.today, -1) ? 'Вчера' : ymd === ymdAdd(S.today, -2) ? 'Позавчера' : '';
    var p = ymdToParts(ymd);
    return (lbl ? lbl + ', ' : '') + p[2] + ' ' + MONTHS_GEN[p[1] - 1].slice(0, 3) + (p[0] !== +S.today.slice(0, 4) ? ' ' + p[0] : '');
  }
  function accItems(except) {
    return activeAccounts().filter(function (a) { return a.name !== except; }).map(function (a) {
      return { value: a.name, label: a.name, icon: a.name.charAt(0).toUpperCase(), hint: a.date ? fmtNum(Math.round(balanceAt(a, S.ops, S.today))) + ' ' + (a.currency === 'RUB' ? '₽' : a.currency) : '' };
    });
  }
  function payDays() {
    var m = {}, ym = ymOf(sheetState.date);
    [ymAdd(ym, -1), ym, ymAdd(ym, 1)].forEach(function (x) { paymentStatuses(S.payments, S.ops, x, S.today).forEach(function (oc) { m[oc.from] = true; }); });
    return m;
  }

  function renderOpForm(focusId) {
    var st = sheetState; if (!st || st.kind !== 'op') return;
    var tr = st.type === T_TR, touch = isTouch(), val = amountValue(st), expr = /[+\-*/]/.test(String(st.amount).replace(/^-/, ''));
    var four = tr ? [] : top4(st.type);
    var c = st.category ? cat(st.type, st.category) : null;
    var debts = c && c.group === G_DEBT ? S.debts.filter(function (d) { return d.active !== false && d.category === st.category; }) : [];
    var kb = function (k) { return touch ? '' : ' <span class="kbd">' + k + '</span>'; };
    var html = '<div class="opf-h"><b class="opf-title">' + (st.mode === 'edit' ? 'Изменить операцию' : 'Новая операция') + '</b>' +
      '<div class="seg opf-seg">' + [T_EXP, T_INC, T_TR].map(function (t, i) { return '<button class="' + (st.type === t ? 'on' : '') + '" data-act="optype" data-v="' + t + '">' + t + (touch ? '' : '<small>Alt+' + (i + 1) + '</small>') + '</button>'; }).join('') + '</div>' +
      '<button class="link" data-act="close">Закрыть' + kb('Esc') + '</button></div>';
    html += '<div class="opf"><div class="opf-col">' +
      '<label class="flabel" for="opAmt">Сумма</label><div class="amt-box' + (st.type === T_INC ? ' inc' : '') + '"><input id="opAmt" class="amt-input num" autocomplete="off" ' + (touch ? 'readonly inputmode="none"' : 'inputmode="decimal"') +
      ' value="' + esc(st.amount) + '" placeholder="0"><span class="amt-res" id="opRes">' + (expr && val > 0 ? '= ' + money(val) : '₽') + '</span></div>' +
      (touch ? '' : '<div class="tiny muted opf-hint">Можно считать в поле: 350+120, 1200/3. Enter: к категориям</div>') +
      '<div class="opf-row"><div><div class="flabel">Дата</div><button class="field-btn' + (st.cal ? ' focus' : '') + '" id="opDateBtn" data-act="opcal"><span>📅 ' + esc(dateText(st.date)) + '</span><span class="muted">' + (touch ? '▾' : 'Alt+↓') + '</span></button></div>' +
      '<div class="combo-f"><label class="flabel" for="opAcc">' + (tr ? 'Откуда' : 'Счет') + '</label><input class="input" id="opAcc"' + (touch ? ' readonly inputmode="none"' : '') + ' value="' + esc(st.account) + '"></div></div>' +
      (tr ? '<div class="combo-f" style="margin-top:10px"><label class="flabel" for="opAcc2">Куда</label><input class="input" id="opAcc2"' + (touch ? ' readonly inputmode="none"' : '') + ' placeholder="Выбери счет" value="' + esc(st.account2) + '"></div>' : '') +
      '<div class="opf-cal" id="opCal"' + (st.cal ? '' : ' hidden') + '><div id="opCalBox"></div><div class="chips" style="margin-top:8px">' +
      [[S.today, 'Сегодня'], [ymdAdd(S.today, -1), 'Вчера'], [ymdAdd(S.today, -2), 'Позавчера']].map(function (d) { return '<button class="' + (st.date === d[0] ? 'on' : '') + '" data-act="opdate" data-v="' + d[0] + '">' + d[1] + '</button>'; }).join('') +
      '</div>' + (touch ? '' : '<div class="tiny muted" style="margin-top:6px">Стрелки: дни, PageUp/PageDown: месяц, Enter: выбрать. Точка: день платежа</div>') + '</div>' +
      '</div><div class="opf-col">';
    if (!tr) {
      html += '<div class="flabel">Частые категории' + (touch ? '' : ' <span class="muted" style="text-transform:none;letter-spacing:0">после Enter жми 1-4</span>') + '</div><div class="tiles" id="opTiles">' +
        four.map(function (n, i) { var k = cat(st.type, n); return '<button class="tile' + (st.category === n ? ' on' : '') + '" data-act="opcat" data-v="' + esc(n) + '" data-k="' + (i + 1) + '"><span class="e">' + esc(k.icon || '•') + '</span><span class="tn">' + esc(n) + '</span>' + (touch ? '' : '<span class="kbd">' + (i + 1) + '</span>') + '</button>'; }).join('') + '</div>' +
        '<div class="combo-f" style="margin-top:10px"><label class="flabel" for="opCatQ">Все категории' + (touch ? '' : ' <span class="muted" style="text-transform:none;letter-spacing:0">просто начни печатать</span>') + '</label><input class="input" id="opCatQ" placeholder="🔍 Найти категорию" value="' + (st.category && four.indexOf(st.category) < 0 ? esc(st.category) : '') + '"></div>';
    }
    if (debts.length) html += '<div class="flabel" style="margin-top:10px">Какой долг</div><div class="chips">' + debts.map(function (d) { return '<button class="' + (st.debt === d.id ? 'on' : '') + '" data-act="opdebt" data-v="' + esc(d.id) + '">' + esc(d.name) + '</button>'; }).join('') + '</div>';
    html += '<input class="input" id="opNote" style="margin-top:10px" placeholder="✎ Примечание (необязательно)" value="' + esc(st.note) + '">';
    if (touch) html += '<div class="keypad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫'].map(function (k) { return '<button data-act="key" data-v="' + k + '">' + k + '</button>'; }).join('') + '</div>';
    var needBtn = !touch || st.mode === 'edit' || tr || st.category;
    html += needBtn ? '<div class="btn-row"><button class="primary-btn gold" data-act="opsave">' + (st.mode === 'edit' ? 'Сохранить' : 'Записать') + kb('Enter') + '</button>' +
        (st.mode === 'add' && !touch ? '<button class="ghost-btn opf-next" data-act="opnext">Записать и еще' + kb('Shift+Enter') + '</button>' : '') + '</div>'
      : '<div class="muted small" style="text-align:center;margin-top:10px">Введи сумму и нажми категорию: запишется сразу</div>';
    if (st.mode === 'edit') html += '<button class="danger-btn" data-act="opdel">Удалить операцию</button>';
    html += '</div></div>';
    $('opForm').innerHTML = html;
    wireOpForm(st);
    var f = focusId && $(focusId);
    if (f && !(touch && f.id === 'opAmt')) { f.focus(); if (f.setSelectionRange && f.value) try { f.setSelectionRange(f.value.length, f.value.length); } catch (e) { } }
  }

  function wireOpForm(st) {
    var amt = $('opAmt');
    amt.oninput = function () {
      var letters = (this.value.match(/[a-zа-я\u0451]+/gi) || []).join('');
      if (letters && st.type !== T_TR) { this.value = this.value.replace(/[a-zа-я\u0451]+/gi, ''); st.amount = this.value; updateAmount(); return jumpSearch(letters); }
      var v = this.value.replace(/[^0-9.,+\-*/()  ]/g, '');
      if (v !== this.value) this.value = v;
      st.amount = v; updateAmount();
    };
    $('opNote').oninput = function () { st.note = this.value; };
    if (window.Picker) {
      Picker.combo($('opAcc'), { items: accItems(), value: st.account, minWidth: 250, onPick: function (it) { st.account = it.value; if (st.account2 === st.account) st.account2 = ''; store(K_LASTACC, it.value); if (st.type === T_TR) renderOpForm('opAcc2'); } });
      if ($('opAcc2')) Picker.combo($('opAcc2'), { items: accItems(st.account), value: st.account2, onPick: function (it) { st.account2 = it.value; } });
      if ($('opCatQ')) {
        var items = catsOf(st.type).map(function (k) { return { value: k.name, label: k.name, icon: k.icon || '•', group: k.group || (st.type === T_INC ? 'Доходы' : G_FLEX) }; });
        Picker.combo($('opCatQ'), { items: items, value: '', openOnFocus: true, maxVisible: 8, onPick: function (it) { pickCat(it.value, true); } });
      }
      if (st.cal) Picker.calendar($('opCalBox'), { value: st.date, today: S.today, marks: payDays(), onPick: function (ymd) { st.date = ymd; st.cal = false; renderOpForm(isTouch() ? '' : 'opAmt'); } });
    }
  }
  function updateAmount() {
    var st = sheetState, val = amountValue(st), expr = /[+\-*/]/.test(String(st.amount).replace(/^-/, '')), r = $('opRes');
    if (r) r.textContent = expr ? (val > 0 ? '= ' + money(val) : '= ?') : '₽';
    if ($('opAmt') && $('opAmt').value !== st.amount) $('opAmt').value = st.amount;
  }
  function pickCat(name, fromSearch) {
    var st = sheetState; st.category = name; st.debt = '';
    var cc = cat(st.type, name);
    if (st.mode === 'add' && amountValue(st) > 0 && cc.group !== G_DEBT) return saveOp();
    renderOpForm(fromSearch ? 'opNote' : '');
    if (!(amountValue(st) > 0) && !isTouch()) { $('opAmt').focus(); }
  }

  function opKey(k) {
    var st = sheetState, a = String(st.amount || '');
    if (k === '⌫') a = a.slice(0, -1);
    else if (k === ',') { var last = a.split(/[+\-*/]/).pop(); if (last.indexOf(',') < 0 && last.indexOf('.') < 0) a = (a || '0') + ','; }
    else {
      var tail = a.split(/[+\-*/]/).pop();
      if (/[.,]\d{2}$/.test(tail)) return;
      if (a.replace(/\D/g, '').length >= 12) return;
      a = (a === '0' ? '' : a) + k;
    }
    st.amount = a; updateAmount(); haptic('light');
  }

  /** next: записать и сразу открыть новую с той же датой и счетом */
  function saveOp(next) {
    var st = sheetState, amount = amountValue(st);
    if (!(amount > 0)) { var el = $('opAmt'); if (el) { el.parentNode.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 240 }); if (!isTouch()) el.focus(); } haptic('err'); return; }
    if (st.type === T_TR && !st.account2) return toast('Выбери, куда перевод');
    if (st.type !== T_TR && !st.category) { toast('Выбери категорию'); if ($('opTiles') && !isTouch()) { var t1 = $('opTiles').querySelector('.tile'); if (t1) t1.focus(); } return; }
    var p = { type: st.type, amount: round2(amount), account: st.account, category: st.type === T_TR ? 'Перевод' : st.category, account2: st.type === T_TR ? st.account2 : '', date: st.date, note: st.note.trim(), debt: st.debt };
    var mode = st.mode, id = st.id;
    store(K_LASTACC, st.account);
    closeSheet();
    if (mode === 'edit') {
      var o = S.ops.filter(function (x) { return x.id === id; })[0], backup = Object.assign({}, o);
      Object.assign(o, p); render();
      api('opUpdate', Object.assign({ id: id }, p)).then(function (r) { Object.assign(o, r.op); saveCache(); toast('Сохранено'); })
        .catch(function (e) { Object.assign(o, backup); render(); toastErr(e); });
      return;
    }
    addOp(p);
    if (next) openOp({ type: p.type, date: p.date, account: p.account });
  }

  /** Клавиатура окна операции. Возвращает true, если клавиша обработана. */
  function opKeydown(e) {
    var st = sheetState, t = e.target, id = t && t.id, k = e.key, code = e.code || '';
    if (k === 'Escape') { if (st.cal) { st.cal = false; renderOpForm('opDateBtn'); } else closeSheet(); return true; }
    if (e.altKey && /^Digit[1-3]$/.test(code)) { var ty = [T_EXP, T_INC, T_TR][+code.slice(5) - 1]; if (ty !== st.type) { st.type = ty; st.category = ''; st.debt = ''; } renderOpForm('opAmt'); return true; }
    if (e.altKey && (code === 'ArrowLeft' || code === 'ArrowRight')) { st.date = ymdAdd(st.date, code === 'ArrowLeft' ? -1 : 1); renderOpForm(id || 'opAmt'); return true; }
    if (e.altKey && code === 'ArrowDown') { st.cal = !st.cal; renderOpForm(st.cal ? '' : 'opAmt'); if (st.cal) focusCal(); return true; }
    if (k === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) { saveOp(e.shiftKey && st.mode === 'add'); return true; }
    if (id === 'opAmt') {
      if (k === 'Enter') { if (st.category || st.type === T_TR) saveOp(); else focusTiles(); return true; }
      if (k.length === 1 && /[a-zа-я\u0451]/i.test(k) && !e.metaKey && !e.ctrlKey && st.type !== T_TR) { jumpSearch(k); return true; }
      return false;
    }
    if (id === 'opNote' && k === 'Enter') { saveOp(); return true; }
    if (t && t.classList && t.classList.contains('tile')) {
      if (/^[1-4]$/.test(k)) { var b = $('opTiles').querySelector('[data-k="' + k + '"]'); if (b) pickCat(b.dataset.v); return true; }
      if (k.length === 1 && /[a-zа-я\u0451]/i.test(k)) { jumpSearch(k); return true; }
      if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'ArrowDown' || k === 'ArrowUp') {
        var list = [].slice.call($('opTiles').querySelectorAll('.tile')), i = list.indexOf(t), d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[k];
        if (list[i + d]) list[i + d].focus(); return true;
      }
    }
    return false;
  }
  function focusTiles() { var b = $('opTiles') && $('opTiles').querySelector('.tile'); if (b) b.focus(); }
  function focusCal() { setTimeout(function () { var d = document.querySelector('#opCalBox .pk-sel') || document.querySelector('#opCalBox [tabindex="0"]'); if (d) d.focus(); }, 0); }
  function jumpSearch(ch) { var q = $('opCatQ'); if (!q) return; q.focus(); q.value = ch; q.dispatchEvent(new Event('input', { bubbles: true })); }

  function addOp(p) {
    var hadLog = G.logToday, oldXp = G.xp;
    var temp = Object.assign({ id: -Date.now(), src: 'апп', created: S.today, deleted: false }, p);
    S.ops.push(temp); render(); haptic('ok');
    var c = cat(p.type, p.category);
    if (!hadLog) { FX.coinBurst($('fab'), $('purse'), 6, '+' + (G.xp - oldXp) + ' XP'); FX.countUp($('purseVal'), oldXp, G.xp, fmtNum); }
    toast((c.icon ? c.icon + ' ' : '') + (p.type === T_TR ? 'Перевод' : p.category) + ' ' + money(p.amount) + ' записано', 'Изменить', function () { openOp({ op: temp }); });
    api('opAdd', p).then(function (r) { Object.assign(temp, r.op); saveCache(); })
      .catch(function (e) { S.ops.splice(S.ops.indexOf(temp), 1); render(); toastErr(e); });
  }

  function deleteOp(id) {
    var o = S.ops.filter(function (x) { return x.id === id; })[0]; if (!o) return;
    closeSheet(); o.deleted = true; render();
    toast('Операция удалена', 'Вернуть', function () { o.deleted = false; render(); api('opDelete', { id: id, restore: true }).then(saveCache).catch(toastErr); });
    api('opDelete', { id: id }).then(saveCache).catch(function (e) { o.deleted = false; render(); toastErr(e); });
  }

  /* ----- Платеж ----- */

  function openPayment(id, ym) {
    var p = S.payments.filter(function (x) { return x.id === +id; })[0];
    var isNew = !p;
    p = p || { id: 0, name: '', type: T_EXP, category: catsOf(T_EXP)[0].name, amount: 0, rule: 'day', dayFrom: 1, dayTo: 0, key: '', active: true, confirmed: true };
    sheetState = { kind: 'pay', p: Object.assign({}, p), ym: ym || ymOf(S.today), isNew: isNew, account: defAcc() };
    openSheet('<div id="payForm"></div>');
    renderPayForm();
  }
  function renderPayForm() {
    var st = sheetState, p = st.p, occ = !st.isNew ? paymentStatuses([p], S.ops, st.ym, S.today)[0] : null;
    var html = '<div class="sheet-h"><b>' + (st.isNew ? 'Новый платеж' : esc(p.name)) + '</b><button class="link" data-act="close">Закрыть</button></div>';
    if (occ) {
      html += '<div class="card-sub" style="margin-bottom:10px">' + ymHuman(st.ym) + ': <span class="tag ' + occ.status + '">' + STATUS_TXT[occ.status] + '</span>' + (occ.paid ? ' ' + money(occ.paid) + ' от ' + ymdDM(occ.paidDate) : '') + (p.confirmed ? '' : ' · <span class="tag check">проверь условия</span>') + '</div>';
      if (occ.status !== 'paid') {
        html += '<div class="form-grid"><div class="field"><span class="label">Сумма</span><input class="input num" id="payAmount" inputmode="decimal" value="' + (p.amount || '') + '"></div>' +
          '<div class="field"><span class="label">Дата</span><input class="input" id="payDate" type="date" value="' + S.today + '"></div></div>' +
          '<div class="chips" style="margin-bottom:10px">' + activeAccounts().map(function (a) { return '<button class="' + (st.account === a.name ? 'on' : '') + '" data-act="payacc" data-v="' + esc(a.name) + '">' + esc(a.name) + '</button>'; }).join('') + '</div>' +
          '<button class="primary-btn gold" data-act="paydo">' + (p.type === T_INC ? 'Получено' : 'Оплачено') + '</button>';
      }
      if (!p.confirmed) html += '<button class="ghost-btn" style="margin-top:8px" data-act="payconfirm">Все верно</button>';
      html += '<div class="section-t">Условия</div>';
    }
    var cats = catsOf(p.type);
    html += '<div class="field"><span class="label">Название</span><input class="input" id="pfName" value="' + esc(p.name) + '"></div>' +
      '<div class="form-grid"><div class="field"><span class="label">Тип</span><select class="input" id="pfType"><option' + (p.type === T_EXP ? ' selected' : '') + '>' + T_EXP + '</option><option' + (p.type === T_INC ? ' selected' : '') + '>' + T_INC + '</option></select></div>' +
      '<div class="field"><span class="label">Категория</span><select class="input" id="pfCat">' + cats.map(function (c) { return '<option' + (c.name === p.category ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="form-grid"><div class="field"><span class="label">Примерная сумма</span><input class="input num" id="pfAmount" inputmode="decimal" value="' + (p.amount || '') + '"></div>' +
      '<div class="field"><span class="label">Когда</span><select class="input" id="pfRule"><option value="day"' + (p.rule === 'day' ? ' selected' : '') + '>Число месяца</option><option value="range"' + (p.rule === 'range' ? ' selected' : '') + '>С числа по число</option><option value="last"' + (p.rule === 'last' ? ' selected' : '') + '>Последний день</option></select></div></div>' +
      '<div class="form-grid"><div class="field"><span class="label">День с</span><input class="input num" id="pfFrom" inputmode="numeric" value="' + (p.dayFrom || '') + '"></div>' +
      '<div class="field"><span class="label">День по</span><input class="input num" id="pfTo" inputmode="numeric" value="' + (p.dayTo || '') + '"></div></div>' +
      '<div class="field"><span class="label">Слова в примечании, чтобы узнать оплату (через |)</span><input class="input" id="pfKey" value="' + esc(p.key) + '"></div>' +
      '<div class="btn-row"><button class="primary-btn" data-act="paysave">Сохранить условия</button></div>' +
      (!st.isNew ? '<button class="danger-btn" data-act="payoff">' + (p.active === false ? 'Включить платеж' : 'Больше не платить (выключить)') + '</button>' : '');
    $('payForm').innerHTML = html;
    $('pfType').onchange = function () { st.p.type = this.value; st.p.category = catsOf(this.value)[0].name; collectPay(); renderPayForm(); };
  }
  function collectPay() {
    var p = sheetState.p;
    if ($('pfName')) { p.name = $('pfName').value.trim(); p.category = $('pfCat').value; p.amount = +String($('pfAmount').value).replace(',', '.') || 0; p.rule = $('pfRule').value; p.dayFrom = +$('pfFrom').value || 0; p.dayTo = +$('pfTo').value || 0; p.key = $('pfKey').value.trim(); }
    return p;
  }
  function savePayment(extra) {
    var p = Object.assign(collectPay(), extra || {}), body = Object.assign({}, p, { confirmed: true });
    if (!body.name) return toast('Нужно название');
    if (body.rule !== 'last' && !(body.dayFrom >= 1 && body.dayFrom <= 31)) return toast('День с: от 1 до 31');
    if (sheetState.isNew) delete body.id;
    closeSheet();
    api('paymentSave', body).then(function (r) { S.payments = r.payments; saveCache(); render(); toast('Платеж сохранен'); }).catch(toastErr);
  }
  function payNow() {
    var st = sheetState, amount = +String($('payAmount').value).replace(',', '.'), date = $('payDate').value || S.today;
    if (!(amount > 0)) return toast('Введи сумму');
    var p = st.p;
    closeSheet();
    addOp({ type: p.type, amount: round2(amount), account: st.account, category: p.category, account2: '', date: date, note: p.name, debt: '' });
  }

  /* ----- Долг ----- */

  function openDebt(id) {
    var d = S.debts.filter(function (x) { return x.id === id; })[0];
    var est = d ? estimateDebt(d, debtPayments(d, S.ops), S.today).balance : 0;
    d = d || { id: '', name: '', kind: 'Кредитка', balance: 0, date: S.today, rate: 0, monthly: 0, category: '', key: '', inFreedom: true, active: true };
    sheetState = { kind: 'debt', d: d };
    var debtCats = catsOf(T_EXP).filter(function (c) { return c.group === G_DEBT; });
    openSheet('<div class="sheet-h"><b>' + (d.id ? esc(d.name) : 'Новый долг') + '</b><button class="link" data-act="close">Закрыть</button></div>' +
      (d.id ? '<div class="card-sub" style="margin-bottom:10px">Оценка на сегодня: <b>' + money(est) + '</b>. Посмотри точный остаток в банке и впиши ниже.</div>' : '') +
      '<div class="field"><span class="label">Название</span><input class="input" id="dfName" value="' + esc(d.name) + '"></div>' +
      '<div class="form-grid"><div class="field"><span class="label">Вид</span><select class="input" id="dfKind">' + ['Кредитка', 'Кредит', 'Рассрочка', 'Долг'].map(function (k) { return '<option' + (k === d.kind ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><span class="label">Ставка, % годовых</span><input class="input num" id="dfRate" inputmode="decimal" value="' + String(d.rate || 0).replace('.', ',') + '"></div></div>' +
      '<div class="form-grid"><div class="field"><span class="label">Остаток сейчас, ₽</span><input class="input num" id="dfBal" inputmode="decimal" value="' + (d.id ? round2(est) : '') + '"></div>' +
      '<div class="field"><span class="label">Плачу в месяц, ₽</span><input class="input num" id="dfMon" inputmode="decimal" value="' + (d.monthly || '') + '"></div></div>' +
      '<div class="form-grid"><div class="field"><span class="label">Категория платежей</span><select class="input" id="dfCat"><option value="">нет</option>' + debtCats.map(function (c) { return '<option' + (c.name === d.category ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><span class="label">Слова в примечании</span><input class="input" id="dfKey" value="' + esc(d.key) + '"></div></div>' +
      '<button class="switch' + (d.inFreedom !== false ? ' on' : '') + '" data-act="dffree" style="margin:4px 0 12px"><i></i>Учитывать в дате свободы</button>' +
      '<button class="primary-btn" data-act="debtsave">Сохранить (остаток на сегодня)</button>' +
      (d.id ? '<button class="danger-btn" data-act="debtoff">' + (d.active === false ? 'Вернуть в список' : 'Долг закрыт, убрать из списка') + '</button>' : ''));
  }
  function saveDebt(extra) {
    var d = sheetState.d, num = function (id) { return +String($(id).value).replace(/\s/g, '').replace(',', '.') || 0; };
    var body = Object.assign({ id: d.id, name: $('dfName').value.trim(), kind: $('dfKind').value, rate: num('dfRate'), balance: num('dfBal'), date: S.today, monthly: num('dfMon'),
      category: $('dfCat').value, key: $('dfKey').value.trim(), inFreedom: $('sheet').querySelector('[data-act=dffree]').classList.contains('on'), active: d.active !== false }, extra || {});
    if (!body.name) return toast('Нужно название');
    closeSheet();
    api('debtSave', body).then(function (r) { S.debts = r.debts; saveCache(); render(); toast('Долг сохранен'); }).catch(toastErr);
  }

  /* ===================== Действия ===================== */

  function toggleHabit(id, date, srcEl) {
    var idx = -1;
    S.marks.forEach(function (m, i) { if (m.habit === id && m.date === date) idx = i; });
    var willDone = idx < 0, oldXp = G.xp, removed = null;
    if (willDone) S.marks.push({ date: date, habit: id }); else removed = S.marks.splice(idx, 1)[0];
    render();
    if (willDone) {
      haptic('ok');
      var tile = id === LOG_HABIT ? document.querySelector('.logday') : document.querySelector('.habit[data-habit="' + id + '"]');
      FX.coinBurst(tile || srcEl, $('purse'), 10, '+' + (G.xp - oldXp) + ' XP');
      FX.countUp($('purseVal'), oldXp, G.xp, fmtNum);
    } else haptic('light');
    api('habitToggle', { habit: id, date: date }).then(function (r) {
      var has = S.marks.some(function (m) { return m.habit === id && m.date === date; });
      if (r.done !== has) { if (r.done) S.marks.push({ date: date, habit: id }); else S.marks = S.marks.filter(function (m) { return !(m.habit === id && m.date === date); }); render(); }
      saveCache();
    }).catch(function (e) {
      if (willDone) S.marks = S.marks.filter(function (m) { return !(m.habit === id && m.date === date); }); else S.marks.push(removed);
      render(); toastErr(e);
    });
  }

  function saveAccounts() {
    var inputs = document.querySelectorAll('[data-acc]'), accs = activeAccounts().concat(S.accounts.filter(function (a) { return a.active === false; })), jobs = [];
    inputs.forEach(function (inp) {
      var a = accs[+inp.dataset.acc], v = inp.value.trim();
      if (v === '') return;
      var n = +v.replace(/\s/g, '').replace(',', '.');
      if (isNaN(n)) return;
      if (a.date && Math.abs(n - balanceAt(a, S.ops, S.today)) < 0.005) return;
      jobs.push({ name: a.name, balance: n, date: S.today });
    });
    if (!jobs.length) return toast('Остатки не изменились');
    toast('Сохраняю…');
    jobs.reduce(function (p, j) { return p.then(function () { return api('accountSave', j).then(function (r) { S.accounts = r.accounts; }); }); }, Promise.resolve())
      .then(function () { saveCache(); render(); toast('Остатки сохранены'); haptic('ok'); }).catch(toastErr);
  }

  function savePlans() {
    var plans = [], groupChanges = [];
    document.querySelectorAll('[data-plan]').forEach(function (i) { plans.push({ type: T_EXP, name: i.dataset.plan, plan: +i.value.replace(/\D/g, '') || 0 }); });
    document.querySelectorAll('[data-iplan]').forEach(function (i) { plans.push({ type: T_INC, name: i.dataset.iplan, plan: +i.value.replace(/\D/g, '') || 0 }); });
    document.querySelectorAll('[data-grp]').forEach(function (s) { var c = cat(T_EXP, s.dataset.grp); if ((c.group || G_FLEX) !== s.value) groupChanges.push({ type: T_EXP, name: c.name, group: s.value }); });
    toast('Сохраняю…');
    api('plansSave', { plans: plans }).then(function (r) {
      S.categories = r.categories;
      return groupChanges.reduce(function (p, g) { return p.then(function () { return api('categorySave', g).then(function (r2) { S.categories = r2.categories; }); }); }, Promise.resolve());
    }).then(function () { saveCache(); render(); toast('План сохранен'); haptic('ok'); }).catch(toastErr);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tab],[data-act]');
    if (!t) { if (e.target === $('backdrop')) closeSheet(); return; }
    if (t.dataset.tab && !t.dataset.act) { closeSheet(); return go(t.dataset.tab); }
    var a = t.dataset.act, st = sheetState;
    switch (a) {
      case 'close': closeSheet(); break;
      case 'more-menu':
        openSheet('<div class="sheet-h"><b>Еще</b><button class="link" data-act="close">Закрыть</button></div><div class="list">' +
          [['budget', '◔', 'Бюджет по категориям'], ['calendar', '📅', 'Платежи'], ['settings', '⚙️', 'Настройки и прокачка']].map(function (x) {
            return '<button class="row" data-tab="' + x[0] + '"><span class="row-ic">' + x[1] + '</span><span class="row-main"><span class="row-t">' + x[2] + '</span></span><span class="muted">›</span></button>';
          }).join('') + '</div>'); break;
      case 'add': openOp(); break;
      case 'quick': addOp({ type: T_EXP, amount: +t.dataset.amount, account: defAcc(), category: t.dataset.cat, account2: '', date: S.today, note: '', debt: '' }); break;
      case 'habit': toggleHabit(t.dataset.habit, S.today, t); break;
      case 'habitday': e.stopPropagation(); toggleHabit(t.dataset.habit, t.dataset.day, t); break;
      case 'nospend': toggleHabit(LOG_HABIT, S.today, t); break;
      case 'edit': var op = S.ops.filter(function (x) { return x.id === +t.dataset.id; })[0]; if (op) openOp({ op: op }); break;
      case 'more': ui.opsLimit += 300; renderOpsList(); break;
      case 'month': ui.month = ymAdd(ui.month, +t.dataset.d); render(); break;
      case 'budcat': ui.cat = t.dataset.v; ui.opsMonth = ui.month; ui.q = ''; go('ops'); break;
      case 'calmonth': ui.calMonth = ymAdd(ui.calMonth, +t.dataset.d); render(); break;
      case 'nodebt': ui.noDebt = !ui.noDebt; saveUi(); render(); break;
      case 'optype': st.type = t.dataset.v; st.category = ''; st.debt = ''; renderOpForm(isTouch() ? '' : 'opAmt'); break;
      case 'opdate': st.date = t.dataset.v; st.cal = false; renderOpForm(isTouch() ? '' : 'opAmt'); break;
      case 'opcal': st.cal = !st.cal; renderOpForm(); if (st.cal && !isTouch()) focusCal(); break;
      case 'opnext': saveOp(true); break;
      case 'opdebt': st.debt = st.debt === t.dataset.v ? '' : t.dataset.v; renderOpForm(); break;
      case 'opcat': pickCat(t.dataset.v); break;
      case 'key': opKey(t.dataset.v); break;
      case 'opsave': saveOp(); break;
      case 'opdel': deleteOp(st.id); break;
      case 'payment': openPayment(t.dataset.id, t.dataset.ym); break;
      case 'payacc': st.account = t.dataset.v; t.parentNode.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b === t); }); break;
      case 'paydo': payNow(); break;
      case 'paysave': savePayment(); break;
      case 'payconfirm': savePayment({ confirmed: true }); break;
      case 'payoff': savePayment({ active: st.p.active === false }); break;
      case 'debt': openDebt(t.dataset.id); break;
      case 'dffree': t.classList.toggle('on'); break;
      case 'debtsave': saveDebt(); break;
      case 'debtoff': saveDebt({ active: st.d.active === false }); break;
      case 'saveacc': saveAccounts(); break;
      case 'saveplan': savePlans(); break;
      case 'savepins':
        var pv = [].slice.call(document.querySelectorAll('[data-pin]')).map(function (x) { return x.value; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join('|');
        S.settings.pinnedCats = pv; saveCache(); toast('Частые категории сохранены');
        api('settingSave', { key: 'pinnedCats', value: pv }).catch(toastErr); break;
      case 'avgplan':
        document.querySelectorAll('[data-plan]').forEach(function (i) { var c = cat(T_EXP, i.dataset.plan); if ((c.group || G_FLEX) === G_FLEX) i.value = Math.round(avgFact(c.name, 3) / 1000) * 1000; });
        toast('Подставил средний факт для гибких. Проверь и сохрани'); break;
      case 'rates': api('rates').then(function (r) { S.rates = r.rates; saveCache(); render(); toast('Курсы обновлены'); }).catch(toastErr); break;
      case 'reminders':
        var on = S.settings.reminders === 'off'; S.settings.reminders = on ? 'on' : 'off'; render();
        api('settingSave', { key: 'reminders', value: S.settings.reminders }).then(saveCache).catch(toastErr); break;
      case 'logout': store(K_LOGIN, null); store(K_CACHE, null); location.reload(); break;
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'opsQ') { ui.q = e.target.value; ui.opsLimit = 150; clearTimeout(window.__q); window.__q = setTimeout(renderOpsList, 150); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'opsMonth') { ui.opsMonth = e.target.value; ui.opsLimit = 150; renderOpsList(); }
    if (e.target.id === 'opsCat') { ui.cat = e.target.value; ui.opsLimit = 150; renderOpsList(); }
    if (e.target.id === 'defAcc') { S.settings.defaultAccount = e.target.value; api('settingSave', { key: 'defaultAccount', value: e.target.value }).then(function () { saveCache(); toast('Счет по умолчанию: ' + e.target.value); }).catch(toastErr); }
  });
  document.addEventListener('keydown', function (e) {
    var tag = e.target.tagName, typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (!sheetState) {
      if ((e.key === 'n' || e.key === 'N' || e.code === 'KeyN') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && S && $('sheet').hidden) { e.preventDefault(); openOp(); }
      else if (e.key === 'Escape') closeSheet();
      return;
    }
    if (sheetState.kind !== 'op') { if (e.key === 'Escape') closeSheet(); return; }
    if (opKeydown(e)) e.preventDefault();
  });
  $('fab').onclick = function () { openOp(); };

  /* ===================== Запуск ===================== */

  function applyTheme() {
    document.documentElement.dataset.theme = 'dark'; // Pulse 2.0: одна темная тема
    try { if (TG && TG.setHeaderColor) { var bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); TG.setHeaderColor(bg); TG.setBackgroundColor(bg); TG.setBottomBarColor && TG.setBottomBarColor(bg); } } catch (e) { }
  }

  function showApp() { $('loading').hidden = true; $('login').hidden = true; $('app').hidden = false; }

  function showLogin(note) {
    $('loading').hidden = true; $('app').hidden = true; $('login').hidden = false;
    $('loginNote').textContent = note || '';
    fetch(API_URL).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.bot) { $('loginNote').textContent = 'Бот еще не подключен'; return; }
      window.onTelegramAuth = function (user) { store(K_LOGIN, user); location.reload(); };
      var s = document.createElement('script');
      s.async = true; s.src = 'https://telegram.org/js/telegram-widget.js?22';
      s.setAttribute('data-telegram-login', j.bot); s.setAttribute('data-size', 'large'); s.setAttribute('data-radius', '12');
      s.setAttribute('data-onauth', 'onTelegramAuth(user)'); s.setAttribute('data-request-access', 'write');
      $('loginWidget').innerHTML = ''; $('loginWidget').appendChild(s);
    }).catch(function () { $('loginNote').textContent = 'Нет связи с сервером'; });
  }

  function load() {
    return api('bootstrap').then(function (d) {
      var keepLevel = store(K_LEVEL);
      S = unpack(d); saveCache();
      if (!keepLevel) { recompute(); store(K_LEVEL, G.level.level); }
      showApp(); render();
    });
  }

  function boot() {
    applyTheme();
    if (TG) {
      try {
        TG.ready(); TG.expand();
        if (TG.onEvent) TG.onEvent('themeChanged', function () { applyTheme(); if (S) render(); });
        if (TG.BackButton) TG.BackButton.onClick(closeSheet);
        var desk = ['tdesktop', 'macos', 'weba', 'webk', 'web'].indexOf(TG.platform) >= 0;
        if (desk && TG.requestFullscreen && TG.isVersionAtLeast && TG.isVersionAtLeast('8.0')) TG.requestFullscreen();
        if (!desk && TG.disableVerticalSwipes) TG.disableVerticalSwipes();
      } catch (e) { }
    } else if (window.matchMedia) {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { applyTheme(); if (S) render(); });
    }
    if (DEMO) { S = unpack(Demo.bootstrap()); store(K_LEVEL, null); recompute(); store(K_LEVEL, G.level.level); showApp(); render(); return; }
    if (!authPayload()) return showLogin();
    var cached = store(K_CACHE);
    if (cached && cached.ops) { S = cached; showApp(); render(); }
    load().catch(function (e) {
      if (e && e.code === 403) { store(K_CACHE, null); if (!INIT) { store(K_LOGIN, null); return showLogin(e.error); } $('loading').hidden = true; $('app').hidden = true; $('login').hidden = false; $('loginNote').textContent = e.error || 'Нет доступа'; return; }
      if (!S) { $('loading').hidden = true; $('login').hidden = false; $('loginNote').textContent = 'Нет связи с сервером. Попробуй открыть еще раз.'; }
      else toast('Показаны сохраненные данные: нет связи');
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S && todayMsk() !== S.today) render(); });
  }

  /* ===================== Демо-данные (для предпросмотра, без сервера) ===================== */

  var Demo = (function () {
    var data = null, nextId = 1;
    function rnd(seed) { var x = Math.sin(seed) * 10000; return x - Math.floor(x); }
    function bootstrap() {
      var today = todayMsk(), cats = [
        ['Расход', 'Еда вне дома', 'Гибкие', 30000, '🍽'], ['Расход', 'Продукты', 'Гибкие', 35000, '🛒'], ['Расход', 'Транспорт', 'Гибкие', 20000, '🚗'],
        ['Расход', 'Спорт', 'Гибкие', 8000, '💪'], ['Расход', 'Покупки', 'Гибкие', 10000, '🛍'], ['Расход', 'Развлечения', 'Гибкие', 6000, '🎬'],
        ['Расход', 'Жилье', 'Обязательные', 25000, '🏠'], ['Расход', 'Связь', 'Обязательные', 2000, '📱'], ['Расход', 'Кредит', 'Долги', 20000, '💳'],
        ['Доход', 'Зарплата', '', 150000, '💰'], ['Доход', 'Другое', '', 5000, '✨']
      ].map(function (c, i) { return { type: c[0], name: c[1], group: c[2], plan: c[3], icon: c[4], color: '', order: i, active: true }; });
      var rows = [], accs = ['Карта', 'Наличные'], catNames = cats.map(function (c) { return c.name; });
      var start = ymdAdd(today, -330), d = start, s = 1;
      while (d <= today) {
        var day = +d.slice(8);
        [[0, 900, .8], [1, 1800, .5], [2, 600, .7], [3, 2500, .1], [4, 4000, .08], [5, 1500, .1]].forEach(function (x) {
          if (rnd(s++) < x[2]) rows.push([nextId++, d, 'e', 0, x[0], Math.round(x[1] * (.4 + rnd(s++) * 1.4) / 10) * 10, '', -1, '', 0, d, 0]);
        });
        if (day === 15) rows.push([nextId++, d, 'e', 0, 6, 24500, 'аренда', -1, '', 0, d, 0]);
        if (day === 11) rows.push([nextId++, d, 'e', 0, 7, 790, 'связь', -1, '', 0, d, 0]);
        if (day === 10) rows.push([nextId++, d, 'e', 0, 8, 20000, 'кредит', -1, '', 0, d, 0]);
        if (day === 10 || day === 25) rows.push([nextId++, d, 'i', 0, 9, 72000, '', -1, '', 0, d, 0]);
        d = ymdAdd(d, 1);
      }
      var marks = [];
      for (var i = 0; i < 60; i++) ['h1', 'h2', 'h3'].forEach(function (h, j) { if (rnd(i * 7 + j) < .7 - j * .1) marks.push([ymdAdd(today, -i), h]); });
      data = {
        today: today, categories: cats,
        accounts: [{ name: 'Карта', currency: 'RUB', balance: 85000, date: today, active: true, order: 1, isDefault: true }, { name: 'Наличные', currency: 'RUB', balance: 12000, date: today, active: true, order: 2 },
          { name: 'Валюта', currency: 'USD', balance: 500, date: today, active: true, order: 3 }],
        ops: { accs: accs, cats: catNames, rows: rows },
        payments: [
          { id: 1, name: 'Аренда', type: 'Расход', category: 'Жилье', amount: 24500, rule: 'range', dayFrom: 15, dayTo: 20, key: 'аренда', active: true, confirmed: true },
          { id: 2, name: 'Связь', type: 'Расход', category: 'Связь', amount: 790, rule: 'day', dayFrom: 11, key: 'связь', active: true, confirmed: false },
          { id: 3, name: 'Кредит', type: 'Расход', category: 'Кредит', amount: 20000, rule: 'day', dayFrom: 10, key: 'кредит', active: true, confirmed: true },
          { id: 4, name: 'Зарплата', type: 'Доход', category: 'Зарплата', amount: 72000, rule: 'day', dayFrom: 10, key: '', active: true, confirmed: true },
          { id: 5, name: 'Зарплата', type: 'Доход', category: 'Зарплата', amount: 72000, rule: 'day', dayFrom: 25, key: '', active: true, confirmed: true }],
        debts: [{ id: 'c1', name: 'Кредитка А', kind: 'Кредитка', balance: 150000, date: ymdAdd(today, -20), rate: 39.9, monthly: 15000, category: 'Кредит', key: '', inFreedom: true, active: true },
          { id: 'c2', name: 'Кредитка Б', kind: 'Кредитка', balance: 90000, date: ymdAdd(today, -20), rate: 29.9, monthly: 8000, category: 'Кредит', key: 'б', inFreedom: true, active: true }],
        habits: [{ id: 'h1', name: 'Чтение', icon: '📖', active: true, order: 1 }, { id: 'h2', name: 'Язык', icon: '🦉', active: true, order: 2 }, { id: 'h3', name: 'Зарядка', icon: '🤸', active: true, order: 3 }],
        marks: marks, rates: { date: today, USD: 80.5, EUR: 93.2, USDT: 81.1 }, settings: { defaultAccount: 'Карта', reminders: 'on' }
      };
      return JSON.parse(JSON.stringify(data));
    }
    function api(method, p) {
      var now = todayMsk();
      if (method === 'opAdd' || method === 'paymentPay') return { op: Object.assign({ id: nextId++, src: 'апп', created: now, deleted: false, account2: '', debt: '' }, p) };
      if (method === 'opUpdate') return { op: Object.assign({}, S.ops.filter(function (o) { return o.id === p.id; })[0], p) };
      if (method === 'opDelete') return { op: Object.assign({}, S.ops.filter(function (o) { return o.id === p.id; })[0], { deleted: !p.restore }) };
      if (method === 'habitToggle') return { done: S.marks.some(function (m) { return m.habit === p.habit && m.date === (p.date || now); }) };
      if (method === 'accountSave') { var a = S.accounts.filter(function (x) { return x.name === p.name; })[0]; Object.assign(a, { balance: p.balance, date: p.date }); return { accounts: S.accounts }; }
      if (method === 'plansSave') { p.plans.forEach(function (x) { var c = S.categories.filter(function (c) { return c.type === x.type && c.name === x.name; })[0]; if (c) c.plan = x.plan; }); return { categories: S.categories }; }
      if (method === 'categorySave') { var c = S.categories.filter(function (c) { return c.type === p.type && c.name === p.name; })[0]; Object.assign(c, p); return { categories: S.categories }; }
      if (method === 'paymentSave') { var list = S.payments.slice(), i = list.findIndex(function (x) { return x.id === p.id; }); if (i >= 0) list[i] = Object.assign({}, list[i], p); else list.push(Object.assign({ id: nextId++ }, p)); return { payments: list }; }
      if (method === 'debtSave') { var dl = S.debts.slice(), j = dl.findIndex(function (x) { return x.id === p.id; }); if (j >= 0) dl[j] = Object.assign({}, dl[j], p); else dl.push(Object.assign({}, p, { id: 'd' + nextId++ })); return { debts: dl }; }
      if (method === 'rates') return { rates: S.rates };
      return { ok: true };
    }
    return { bootstrap: bootstrap, api: api };
  })();

  boot();
})();
