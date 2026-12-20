/* Автокопия apps-script/Core.js. Не править здесь. */
/**
 * Core.js: общий код для Apps Script, мини-аппа (web/core.js) и тестов (Node).
 * Только чистые функции: даты, деньги, лимиты, серии и XP, долги, календарь платежей, капитал, проверка входа.
 * Здесь НЕЛЬЗЯ писать личные данные, названия категорий, счетов и сфер:
 * копия файла лежит в публичном репозитории. Правки только тут, затем node tests/sync.js.
 */

/* ===================== Даты (строки yyyy-mm-dd) ===================== */

var MONTHS_RU = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
var MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
var WD_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function pad2(n) { return (n < 10 ? '0' : '') + n; }
function ymdToParts(ymd) { var p = String(ymd).split('-'); return [+p[0], +p[1], +p[2]]; }
function ymdFromUTC(d) { return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
function ymdAdd(ymd, days) { var p = ymdToParts(ymd); return ymdFromUTC(new Date(Date.UTC(p[0], p[1] - 1, p[2] + days))); }
function ymdDiff(a, b) { var pa = ymdToParts(a), pb = ymdToParts(b); return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000); }
function ymdWeekday(ymd) { var p = ymdToParts(ymd); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function ymdMonday(ymd) { return ymdAdd(ymd, -((ymdWeekday(ymd) + 6) % 7)); }
function ymOf(ymd) { return String(ymd).slice(0, 7); }
function daysInMonth(ym) { var p = ymdToParts(ym + '-01'); return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate(); }
function ymAdd(ym, n) { var p = ymdToParts(ym + '-01'); var d = new Date(Date.UTC(p[0], p[1] - 1 + n, 1)); return ymdFromUTC(d).slice(0, 7); }
function ymDiff(a, b) { var pa = ymdToParts(a + '-01'), pb = ymdToParts(b + '-01'); return (pb[0] - pa[0]) * 12 + pb[1] - pa[1]; }
function ymEnd(ym) { return ym + '-' + pad2(daysInMonth(ym)); }
function ymHuman(ym) { var p = ymdToParts(ym + '-01'); return MONTHS_RU[p[1] - 1] + ' ' + p[0]; }
function ymShort(ym) { var p = ymdToParts(ym + '-01'); return MONTHS_SHORT[p[1] - 1] + ' ' + String(p[0]).slice(2); }
function ymdHuman(ymd) { var p = ymdToParts(ymd); return p[2] + ' ' + MONTHS_GEN[p[1] - 1]; }
function ymdDM(ymd) { var p = ymdToParts(ymd); return pad2(p[2]) + '.' + pad2(p[1]); }
function validYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && ymdFromUTC(new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)))) === s; }
function dayLabel(ymd, today) {
  var d = ymdDiff(today, ymd);
  if (d === 0) return 'Сегодня';
  if (d === -1) return 'Вчера';
  if (d === 1) return 'Завтра';
  return ymdHuman(ymd) + ', ' + WD_SHORT[ymdWeekday(ymd)];
}

/** "15.11.2026" -> "2026-11-15" */
function parseRuDate(s) {
  var m = String(s || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return '';
  var ymd = m[3] + '-' + pad2(+m[2]) + '-' + pad2(+m[1]);
  return validYmd(ymd) ? ymd : '';
}

/* ===================== Деньги ===================== */

/** "2 710,00 ₽" -> 2710 */
function parseRuNumber(s) {
  if (typeof s === 'number') return s;
  var t = String(s || '').replace(/[\s  ₽р.]/g, '').replace(/[^\d,\-]/g, '').replace(',', '.');
  if (!t || t === '-') return NaN;
  return +t;
}
function normalize(s) { return String(s || '').toLowerCase().replace(/\u0451/g, '\u0435'); }
function round2(x) { return Math.round(x * 100) / 100; }
function fmtNum(n, frac) {
  var neg = n < 0; n = Math.abs(n);
  var s = (frac ? n.toFixed(frac) : String(Math.round(n)));
  var parts = s.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (neg ? '−' : '') + parts.join(',');
}
function fmtMoney(n) { return fmtNum(n) + ' ₽'; }
function fmtShort(n) {
  var a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e6) return s + fmtNum(a / 1e6, a >= 1e7 ? 0 : 1).replace(/,0$/, '') + ' млн';
  if (a >= 1e4) return s + fmtNum(a / 1e3) + ' тыс';
  return s + fmtNum(a);
}
function toRub(amount, currency, rates) {
  if (!currency || currency === 'RUB') return amount;
  var r = rates && +rates[currency];
  return r ? amount * r : amount;
}

/* ===================== Операции ===================== */
/* Операция: {id, date, type: 'Расход'|'Доход'|'Перевод', account, category, amount, note, account2, debt, src, created, deleted} */

var T_EXP = 'Расход', T_INC = 'Доход', T_TR = 'Перевод';
var G_FLEX = 'Гибкие', G_FIXED = 'Обязательные', G_DEBT = 'Долги';

function liveOps(ops) { return ops.filter(function (o) { return !o.deleted; }); }

/** Категории группы "Долги" (для переключателя "без долгов") */
function debtCategorySet(categories) {
  var s = {};
  categories.forEach(function (c) { if (c.type === T_EXP && c.group === G_DEBT) s[c.name] = true; });
  return s;
}

/** Суммы по месяцам: {ym: {income, expense, byCat: {name: sum}, incByCat}} */
function monthTotals(ops, excludeCats) {
  var out = {};
  liveOps(ops).forEach(function (o) {
    if (o.type === T_TR) return;
    if (o.type === T_EXP && excludeCats && excludeCats[o.category]) return;
    var ym = ymOf(o.date);
    var m = out[ym] || (out[ym] = { income: 0, expense: 0, byCat: {}, incByCat: {} });
    if (o.type === T_EXP) { m.expense += o.amount; m.byCat[o.category] = (m.byCat[o.category] || 0) + o.amount; }
    else if (o.type === T_INC) { m.income += o.amount; m.incByCat[o.category] = (m.incByCat[o.category] || 0) + o.amount; }
  });
  return out;
}

/** Расходы по дням: {ymd: sum} */
function dailyExpense(ops, excludeCats) {
  var out = {};
  liveOps(ops).forEach(function (o) {
    if (o.type !== T_EXP || (excludeCats && excludeCats[o.category])) return;
    out[o.date] = (out[o.date] || 0) + o.amount;
  });
  return out;
}

/** Частые категории для быстрого ввода: [{category, type, count, lastAmount, amounts:[..]}] */
function quickTemplates(ops, categories, n, today) {
  var active = {}; categories.forEach(function (c) { if (c.active !== false) active[c.type + '|' + c.name] = true; });
  var from = ymdAdd(today, -120), stat = {};
  liveOps(ops).forEach(function (o) {
    if (o.type === T_TR || !active[o.type + '|' + o.category]) return;
    var k = o.type + '|' + o.category;
    var s = stat[k] || (stat[k] = { category: o.category, type: o.type, count: 0, recent: 0, last: '', amounts: {} });
    s.count++;
    if (o.date >= from) s.recent++;
    if (o.date >= s.last) { s.last = o.date; s.lastAmount = o.amount; }
    s.amounts[o.amount] = (s.amounts[o.amount] || 0) + 1;
  });
  return Object.keys(stat).map(function (k) {
    var s = stat[k];
    var amounts = Object.keys(s.amounts).sort(function (a, b) { return s.amounts[b] - s.amounts[a]; }).slice(0, 3).map(Number);
    return { category: s.category, type: s.type, count: s.count, score: s.recent * 3 + s.count, lastAmount: s.lastAmount, amounts: amounts };
  }).sort(function (a, b) { return b.score - a.score; }).slice(0, n || 8);
}

/* ===================== Гибкий бюджет: лимиты на день, неделю, месяц ===================== */

function flexBudget(categories) {
  var b = 0;
  categories.forEach(function (c) { if (c.type === T_EXP && c.group === G_FLEX && c.active !== false) b += +c.plan || 0; });
  return b;
}

/**
 * Лимит на сегодня = (бюджет месяца - потрачено до сегодня) / дней до конца месяца.
 * Неделя: остаток бюджета на начало недели, деленный на оставшиеся дни, умноженный на дни недели в этом месяце.
 */
function computeLimits(ops, categories, today) {
  var flex = {};
  categories.forEach(function (c) { if (c.type === T_EXP && c.group === G_FLEX) flex[c.name] = true; });
  var B = flexBudget(categories);
  var ym = ymOf(today), dim = daysInMonth(ym), day = ymdToParts(today)[2];
  var mStart = ym + '-01', mEnd = ymEnd(ym);
  var wStart = ymdMonday(today); if (wStart < mStart) wStart = mStart;
  var wEnd = ymdAdd(ymdMonday(today), 6); if (wEnd > mEnd) wEnd = mEnd;
  var spent = 0, beforeToday = 0, todaySpent = 0, beforeWeek = 0, weekSpent = 0;
  liveOps(ops).forEach(function (o) {
    if (o.type !== T_EXP || !flex[o.category] || o.date < mStart || o.date > mEnd) return;
    spent += o.amount;
    if (o.date < today) beforeToday += o.amount;
    if (o.date === today) todaySpent += o.amount;
    if (o.date < wStart) beforeWeek += o.amount;
    else if (o.date <= wEnd && o.date <= today) weekSpent += o.amount;
  });
  var daysLeft = dim - day + 1;
  var dayLimit = Math.max(0, (B - beforeToday) / daysLeft);
  var wDaysLeft = dim - ymdToParts(wStart)[2] + 1, wDays = ymdDiff(wStart, wEnd) + 1;
  var weekLimit = Math.max(0, (B - beforeWeek) / wDaysLeft * wDays);
  return {
    budget: B, daysLeft: daysLeft, pace: B * day / dim,
    day: { limit: dayLimit, spent: todaySpent, left: dayLimit - todaySpent },
    week: { limit: weekLimit, spent: weekSpent, left: weekLimit - weekSpent, from: wStart, to: wEnd },
    month: { limit: B, spent: spent, left: B - spent }
  };
}

/* ===================== Привычки: серии, XP, уровни ===================== */

var XP_HABIT = 10, XP_WEEK_BONUS = 5, XP_BONUS_CAP = 50, XP_LOG_DAY = 5;
var LOG_HABIT = '_log'; // отметка "день учтен" (например, день без трат)

var LEVEL_TITLES = ['Новичок', 'Подмастерье', 'Лавочник', 'Торговец', 'Купец', 'Негоциант', 'Ростовщик', 'Банкир', 'Промышленник', 'Магнат', 'Олигарх', 'Хранитель казны', 'Финансовый император'];

/**
 * Проход по дням вперед. Пропуск прощается, если за последние 7 дней не было другого прощенного пропуска.
 * Сегодняшний день без отметки не считается пропуском (день еще идет).
 * XP за день привычки = 10 + 5 за каждую полную неделю серии (не больше +50).
 */
function habitStats(daySet, today) {
  var days = Object.keys(daySet).filter(function (d) { return d <= today; }).sort();
  var res = { streak: 0, best: 0, xp: 0, total: days.length, forgiven: '' };
  if (!days.length) return res;
  var streak = 0, lastForgiven = '', lastMiss = '', d = days[0];
  while (d <= today) {
    if (daySet[d]) {
      streak++;
      res.xp += XP_HABIT + Math.min(XP_BONUS_CAP, XP_WEEK_BONUS * Math.floor(streak / 7));
      if (streak > res.best) res.best = streak;
    } else if (d !== today) {
      if (streak > 0 && (!lastMiss || ymdDiff(lastMiss, d) >= 7)) lastForgiven = d;
      else streak = 0;
      lastMiss = d;
    }
    d = ymdAdd(d, 1);
  }
  res.streak = streak;
  res.forgiven = lastForgiven && ymdDiff(lastForgiven, today) < 7 ? lastForgiven : '';
  return res;
}

function levelNeed(level) { return 50 * level * (level - 1); } // до уровня N суммарно: 100 * (1 + ... + N-1)
function levelInfo(xp) {
  var L = 1;
  while (levelNeed(L + 1) <= xp) L++;
  var base = levelNeed(L), next = levelNeed(L + 1);
  return { level: L, xp: xp, inLevel: xp - base, need: next - base, progress: (xp - base) / (next - base), title: LEVEL_TITLES[Math.min(L - 1, LEVEL_TITLES.length - 1)] };
}

/**
 * Сводка геймификации. marks: [{date, habit}], habits: [{id}], ops: операции (XP за дни, когда что-то внесено в приложении).
 */
function gameStats(habits, marks, ops, today) {
  var sets = {}, logDays = {};
  marks.forEach(function (m) {
    if (m.habit === LOG_HABIT) { logDays[m.date] = true; return; }
    (sets[m.habit] || (sets[m.habit] = {}))[m.date] = true;
  });
  liveOps(ops).forEach(function (o) { if (o.src === 'апп' && o.created) logDays[o.created] = true; });
  var xp = 0, per = {};
  habits.forEach(function (h) {
    var s = habitStats(sets[h.id] || {}, today);
    s.doneToday = !!(sets[h.id] && sets[h.id][today]);
    per[h.id] = s; xp += s.xp;
  });
  var logCount = Object.keys(logDays).filter(function (d) { return d <= today; }).length;
  var logStreak = habitStats(logDays, today);
  xp += logCount * XP_LOG_DAY;
  return { xp: xp, level: levelInfo(xp), habits: per, logDays: logCount, logToday: !!logDays[today], logStreak: logStreak.streak, sets: sets, logSet: logDays };
}

/* ===================== Долги ===================== */

function accrue(balance, ratePct, days) { return balance > 0 ? balance * (+ratePct || 0) / 100 / 365 * days : 0; }

/** Оценка остатка на сегодня: остаток на дату + проценты по дням - платежи после этой даты. */
function estimateDebt(debt, payments, today) {
  var bal = +debt.balance || 0, d = debt.date || today, paid = 0, interest = 0;
  payments.filter(function (p) { return p.date > d && p.date <= today; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
    .forEach(function (p) {
      var i = accrue(bal, debt.rate, ymdDiff(d, p.date));
      interest += i; bal += i - p.amount; paid += p.amount; d = p.date;
      if (bal < 0) bal = 0;
    });
  if (d < today) { var i2 = accrue(bal, debt.rate, ymdDiff(d, today)); interest += i2; bal += i2; }
  return { balance: round2(bal), paid: round2(paid), interest: round2(interest) };
}

/** Платежи, относящиеся к долгу: по полю debt или по категории и ключу в примечании. */
function debtPayments(debt, ops) {
  var re = debt.key ? safeRe(debt.key) : null;
  return liveOps(ops).filter(function (o) {
    if (o.type !== T_EXP) return false;
    if (o.debt) return String(o.debt) === String(debt.id);
    return o.category === debt.category && (!re || re.test(o.note || ''));
  }).map(function (o) { return { date: o.date, amount: o.amount }; });
}

function safeRe(s) { try { return new RegExp(s, 'i'); } catch (e) { return null; } }

/** График погашения одного долга фиксированным платежом в месяц. */
function payoffPlan(balance, ratePct, monthly, startYm) {
  var bal = +balance || 0, rows = [], interestTotal = 0, ym = startYm;
  if (bal <= 0) return { months: 0, rows: [], interest: 0, endYm: startYm, never: false };
  for (var i = 0; i < 600; i++) {
    ym = ymAdd(ym, 1);
    var interest = accrue(bal, ratePct, daysInMonth(ym));
    if (monthly <= interest + 0.005) return { never: true, months: Infinity, rows: rows, interest: interestTotal, minPayment: Math.ceil(interest + 1) };
    var pay = Math.min(monthly, bal + interest);
    bal = bal + interest - pay; interestTotal += interest;
    rows.push({ ym: ym, pay: round2(pay), interest: round2(interest), balance: round2(Math.max(0, bal)) });
    if (bal <= 0.01) break;
  }
  return { months: rows.length, rows: rows, interest: round2(interestTotal), endYm: ym, never: false };
}

/** Аннуитетный платеж */
function annuityPayment(balance, ratePct, months) {
  var r = (+ratePct || 0) / 100 / 12;
  if (!r) return balance / months;
  return balance * r / (1 - Math.pow(1 + r, -months));
}

/**
 * Лавина: общий бюджет в месяц на несколько долгов. Минимальные платежи на все, остаток на долг с самой высокой ставкой.
 * debts: [{id, name, balance, rate, min}]
 */
function avalanchePlan(debts, budget, startYm) {
  return debtPlan(debts, budget, startYm, function (a, b) { return b.rate - a.rate || a.bal - b.bal; });
}

/** Снежный ком: остаток сверх минимумов идет на долг с наименьшим остатком (при равенстве выше ставка). Формат как у avalanchePlan. */
function snowballPlan(debts, budget, startYm) {
  return debtPlan(debts, budget, startYm, function (a, b) { return a.bal - b.bal || b.rate - a.rate; });
}

/** Общий расчет погашения: cmp задает порядок, в котором лишние деньги идут на долги. */
function debtPlan(debts, budget, startYm, cmp) {
  var list = debts.map(function (d) { return { id: d.id, name: d.name, bal: +d.balance || 0, rate: +d.rate || 0, min: +d.min || 0, endYm: '' }; })
    .filter(function (d) { return d.bal > 0; });
  var rows = [], ym = startYm, interestTotal = 0;
  for (var i = 0; i < 600 && list.some(function (d) { return d.bal > 0.01; }); i++) {
    ym = ymAdd(ym, 1);
    var dim = daysInMonth(ym), row = { ym: ym, balances: {}, pay: {}, interest: 0 };
    list.forEach(function (d) { var it = accrue(d.bal, d.rate, dim); d.bal += it; row.interest += it; });
    interestTotal += row.interest;
    var left = budget;
    var active = list.filter(function (d) { return d.bal > 0.01; });
    active.forEach(function (d) { var p = Math.min(d.min, d.bal, left); d.bal -= p; left -= p; row.pay[d.id] = p; });
    active.slice().sort(cmp).forEach(function (d) {
      if (left <= 0) return;
      var p = Math.min(left, d.bal); d.bal -= p; left -= p; row.pay[d.id] = (row.pay[d.id] || 0) + p;
    });
    if (budget - left <= row.interest + 0.005) return { never: true, rows: rows, interest: round2(interestTotal), minBudget: Math.ceil(row.interest + 1) };
    list.forEach(function (d) { row.balances[d.id] = round2(Math.max(0, d.bal)); if (d.bal <= 0.01 && !d.endYm) d.endYm = ym; });
    rows.push(row);
  }
  var ends = {}; list.forEach(function (d) { ends[d.id] = d.endYm; });
  return { never: false, rows: rows, months: rows.length, endYm: ym, interest: round2(interestTotal), ends: ends };
}

/** Сводка по долгам: оценка остатков, дата свободы при текущих платежах. */
function debtSummary(debts, ops, today) {
  var startYm = ymOf(today), freedom = startYm, total = 0, monthlyInterest = 0, never = false;
  var items = debts.filter(function (d) { return d.active !== false; }).map(function (d) {
    var est = estimateDebt(d, debtPayments(d, ops), today);
    var plan = payoffPlan(est.balance, d.rate, +d.monthly || 0, startYm);
    if (d.inFreedom !== false) { if (plan.never) never = true; else if (plan.endYm > freedom) freedom = plan.endYm; }
    total += est.balance;
    monthlyInterest += accrue(est.balance, d.rate, 30);
    return { debt: d, est: est, plan: plan };
  });
  return { items: items, total: round2(total), freedomYm: never ? '' : freedom, never: never, monthlyInterest: round2(monthlyInterest) };
}

/* ===================== Календарь платежей ===================== */
/* Платеж: {id, name, type, category, amount, rule: 'day'|'range'|'last', dayFrom, dayTo, key, active, confirmed} */

function occurrenceOf(p, ym) {
  var dim = daysInMonth(ym), from, to;
  if (p.rule === 'last') from = to = dim;
  else if (p.rule === 'range') { from = Math.min(+p.dayFrom || 1, dim); to = Math.min(Math.max(+p.dayTo || from, from), dim); }
  else from = to = Math.min(+p.dayFrom || 1, dim);
  return { from: ym + '-' + pad2(from), to: ym + '-' + pad2(to) };
}

/**
 * Статусы платежей месяца. Операция засчитывается платежу, если совпадают тип и категория,
 * примечание подходит под ключ (или содержит название), дата рядом с окном. Каждая операция идет одному платежу.
 */
function paymentStatuses(payments, ops, ym, today) {
  var occ = payments.filter(function (p) { return p.active !== false; }).map(function (p) {
    var o = occurrenceOf(p, ym);
    return { payment: p, from: o.from, to: o.to, status: '', paid: 0, opId: null, paidDate: '' };
  });
  var live = liveOps(ops), pairs = [];
  occ.forEach(function (oc, i) {
    var p = oc.payment, re = p.key ? safeRe(p.key) : null, nm = String(p.name || '').toLowerCase();
    var wFrom = ymdAdd(oc.from, -10), wTo = ymdAdd(oc.to, 5);
    live.forEach(function (o) {
      if (o.type !== p.type || o.category !== p.category || o.date < wFrom || o.date > wTo) return;
      var note = String(o.note || '').toLowerCase();
      if (re && !re.test(note) && note.indexOf(nm) < 0) return;
      var dist = o.date < oc.from ? ymdDiff(o.date, oc.from) : o.date > oc.to ? ymdDiff(oc.to, o.date) : 0;
      var amt = +p.amount ? Math.abs(o.amount - p.amount) / p.amount : 0;
      if (amt > 0.7 && note.indexOf(nm) < 0) return;
      pairs.push({ i: i, op: o, score: dist + amt * 10 });
    });
  });
  pairs.sort(function (a, b) { return a.score - b.score; });
  var usedOp = {};
  pairs.forEach(function (pr) {
    var oc = occ[pr.i];
    if (oc.opId !== null || usedOp[pr.op.id]) return;
    oc.opId = pr.op.id; oc.paid = pr.op.amount; oc.paidDate = pr.op.date; usedOp[pr.op.id] = true;
  });
  occ.forEach(function (oc) {
    if (oc.opId !== null) oc.status = 'paid';
    else if (today > oc.to) oc.status = 'overdue';
    else if (today >= oc.from) oc.status = 'now';
    else if (ymdDiff(today, oc.from) <= 3) oc.status = 'soon';
    else oc.status = 'planned';
  });
  return occ.sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : (a.payment.type === T_INC ? -1 : 1); });
}

/** Что напомнить сегодня: расходные платежи без оплаты, у которых завтра или сегодня начало окна, или завтра последний день. */
function paymentReminders(payments, ops, today) {
  var tomorrow = ymdAdd(today, 1), out = [];
  [ymOf(today), ymOf(tomorrow)].filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (ym) {
    paymentStatuses(payments, ops, ym, today).forEach(function (oc) {
      if (oc.payment.type !== T_EXP || oc.status === 'paid') return;
      var when = '';
      if (oc.from === tomorrow) when = 'завтра';
      else if (oc.from === today) when = 'сегодня';
      else if (oc.to !== oc.from && oc.to === tomorrow) when = 'завтра последний день';
      if (when) out.push({ occ: oc, when: when });
    });
  });
  return out;
}

/* ===================== Счета и капитал ===================== */
/* Счет: {name, currency, balance, date, active}. Остаток введен на дату date (конец дня). */

function opEffect(o, account) {
  if (o.deleted) return 0;
  if (o.type === T_EXP) return o.account === account ? -o.amount : 0;
  if (o.type === T_INC) return o.account === account ? o.amount : 0;
  if (o.type === T_TR) return (o.account2 === account ? o.amount : 0) - (o.account === account ? o.amount : 0);
  return 0;
}

/** Остаток счета на конец дня ymd (в валюте счета). */
function balanceAt(acc, ops, ymd) {
  if (!acc.date) return +acc.balance || 0;
  var b = +acc.balance || 0;
  ops.forEach(function (o) {
    if (ymd >= acc.date) { if (o.date > acc.date && o.date <= ymd) b += opEffect(o, acc.name); }
    else if (o.date > ymd && o.date <= acc.date) b -= opEffect(o, acc.name);
  });
  return b;
}

function capitalAt(accounts, ops, ymd, rates) {
  var t = 0;
  accounts.forEach(function (a) { if (a.active !== false) t += toRub(balanceAt(a, ops, ymd), a.currency, rates); });
  return t;
}

/** Капитал на конец каждого месяца от fromYm до месяца today (последняя точка: сегодня). */
function capitalSeries(accounts, ops, fromYm, today, rates) {
  var out = [], ym = fromYm, last = ymOf(today);
  var known = accounts.some(function (a) { return a.date; });
  if (!known) return out;
  while (ym <= last) {
    var d = ym === last ? today : ymEnd(ym);
    out.push({ ym: ym, date: d, value: round2(capitalAt(accounts, ops, d, rates)) });
    ym = ymAdd(ym, 1);
  }
  return out;
}

/* ===================== Импорт старой таблицы ===================== */
/**
 * rows: строки листа операций как текст [посл, месяц, день, счет, категория, сумма, тип, примечание, неделя].
 * map: {rename: {старое: новое}, rules: [{category, note (regexp), to}], skipNote (regexp)}. Карта лежит только на сервере.
 */
function cleanImportRows(rows, map) {
  map = map || {};
  var skipRe = map.skipNote ? safeRe(map.skipNote) : null;
  var rules = (map.rules || []).map(function (r) { return { category: r.category, re: safeRe(r.note), to: r.to }; });
  var out = [], skipped = 0, bad = 0;
  rows.forEach(function (r) {
    var date = parseRuDate(r[2]);
    if (!date) { if (String(r[2] || '').trim()) bad++; return; }
    var type = String(r[6] || '').trim(), note = String(r[7] || '').trim(), amount = parseRuNumber(r[5]);
    if (skipRe && skipRe.test(note)) { skipped++; return; }
    if ((type !== T_EXP && type !== T_INC) || !(amount > 0)) { bad++; return; }
    var cat = String(r[4] || '').trim();
    var rule = rules.filter(function (x) { return x.category === cat && x.re && x.re.test(note); })[0];
    if (rule) cat = rule.to;
    else if (map.rename && map.rename[cat]) cat = map.rename[cat];
    out.push({ date: date, type: type, account: String(r[3] || '').trim(), category: cat, amount: round2(amount), note: note });
  });
  return { ops: out, skipped: skipped, bad: bad };
}

/* ===================== Проверка входа Telegram ===================== */

function utf8Bytes(str) {
  var s = unescape(encodeURIComponent(str)), out = [];
  for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  return out;
}
function bytesToHex(bytes) { return bytes.map(function (b) { var h = (b & 255).toString(16); return h.length < 2 ? '0' + h : h; }).join(''); }
function decodeQ(s) { return decodeURIComponent(String(s).replace(/\+/g, ' ')); }
function parseInitData(str) {
  var out = {};
  String(str || '').split('&').forEach(function (pair) {
    if (!pair) return;
    var i = pair.indexOf('=');
    if (i < 0) return;
    out[decodeQ(pair.slice(0, i))] = decodeQ(pair.slice(i + 1));
  });
  return out;
}
function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Мини-апп: initData, подпись HMAC-SHA256 с ключом HMAC("WebAppData", token). */
function checkInitData(initData, botToken, nowSec, hmac, maxAgeSec) {
  if (!initData || !botToken) return { ok: false, reason: 'no_init_data' };
  var data = parseInitData(initData);
  if (!data.hash) return { ok: false, reason: 'no_hash' };
  var dcs = Object.keys(data).filter(function (k) { return k !== 'hash'; }).sort().map(function (k) { return k + '=' + data[k]; }).join('\n');
  var calc = bytesToHex(hmac(hmac(utf8Bytes('WebAppData'), botToken), dcs));
  if (!safeEqualHex(calc, data.hash)) return { ok: false, reason: 'bad_hash' };
  if (nowSec - (+data.auth_date || 0) > (maxAgeSec || 86400)) return { ok: false, reason: 'expired' };
  var user = null;
  try { user = JSON.parse(data.user || 'null'); } catch (e) { }
  if (!user || !user.id) return { ok: false, reason: 'no_user' };
  return { ok: true, user: user };
}

/** Браузер: виджет "Войти через Telegram", ключ SHA256(token). login: объект полей виджета. */
function checkLoginWidget(login, botToken, nowSec, hmac, sha256, maxAgeSec) {
  if (!login || typeof login !== 'object' || !botToken || !login.hash) return { ok: false, reason: 'no_login' };
  var keys = Object.keys(login).filter(function (k) { return k !== 'hash' && login[k] !== undefined && login[k] !== null; }).sort();
  var dcs = keys.map(function (k) { return k + '=' + login[k]; }).join('\n');
  var calc = bytesToHex(hmac(sha256(utf8Bytes(botToken)), dcs));
  if (!safeEqualHex(calc, String(login.hash))) return { ok: false, reason: 'bad_hash' };
  if (nowSec - (+login.auth_date || 0) > (maxAgeSec || 604800)) return { ok: false, reason: 'expired' };
  return { ok: true, user: { id: +login.id, first_name: login.first_name } };
}



/** Безопасный калькулятор суммы: + - * /, скобки, запятая или точка. Без eval. Возвращает число (2 знака) или NaN. */
function evalAmount(str) {
  var s = String(str == null ? '' : str).replace(/[\s\u00a0]/g, '').replace(/,/g, '.');
  if (!s) return NaN;
  var pos = 0, bad = false;
  function peek() { return s.charAt(pos); }
  function num() {
    var m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(pos));
    if (!m) { bad = true; return NaN; }
    pos += m[0].length; return parseFloat(m[0]);
  }
  function factor() {
    var c = peek();
    if (c === '-') { pos++; return -factor(); }
    if (c === '(') { pos++; var v = expr(); if (peek() !== ')') { bad = true; return NaN; } pos++; return v; }
    return num();
  }
  function term() {
    var v = factor();
    while (!bad && (peek() === '*' || peek() === '/')) {
      var op = s.charAt(pos++), r = factor();
      if (op === '*') v *= r; else { if (r === 0) { bad = true; return NaN; } v /= r; }
    }
    return v;
  }
  function expr() {
    var v = term();
    while (!bad && (peek() === '+' || peek() === '-')) {
      var op = s.charAt(pos++), r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  var res = expr();
  if (bad || pos !== s.length || !isFinite(res)) return NaN;
  return round2(res);
}

/** Бюджет по категориям расхода за месяц ym: план, факт, остаток, прогноз и статус. */
function categoryBudget(ops, categories, ym, today) {
  var spent = {};
  liveOps(ops).forEach(function (o) {
    if (o.type === T_EXP && ymOf(o.date) === ym) spent[o.category] = (spent[o.category] || 0) + (+o.amount || 0);
  });
  var cur = ymOf(today), dim = daysInMonth(ym);
  var passed = ym === cur ? Math.max(1, +String(today).slice(8, 10)) : dim;
  var items = [], tp = 0, ts = 0, tf = 0;
  categories.forEach(function (c) {
    if (c.type !== T_EXP || c.active === false) return;
    var plan = +c.plan || 0, sp = spent[c.name] || 0;
    if (!plan && !sp) return;
    var fc;
    if (ym < cur) fc = sp;
    else if (ym === cur) fc = c.group === G_FLEX ? sp / passed * dim : Math.max(sp, plan);
    else fc = Math.max(sp, plan);
    var status = (plan > 0 && sp > plan) ? 'over' : (plan > 0 && fc > plan) ? 'risk' : 'ok';
    items.push({ name: c.name, icon: c.icon, group: c.group, plan: plan, spent: sp, left: plan - sp, pct: plan > 0 ? sp / plan : 0, forecast: fc, status: status });
    tp += plan; ts += sp; tf += fc;
  });
  var rank = { over: 0, risk: 1, ok: 2 };
  items.sort(function (a, b) { return rank[a.status] - rank[b.status] || b.spent - a.spent; });
  return { items: items, plan: tp, spent: ts, forecast: tf };
}

/** Стадия дерева капитала по уровню: 1 росток, 2 саженец, 3 молодое дерево, 4 дерево, 5 могучее дерево. */
function treeStage(level) {
  var l = +level || 1;
  if (l <= 2) return { stage: 1, name: 'Росток', nextLevel: 3 };
  if (l <= 4) return { stage: 2, name: 'Саженец', nextLevel: 5 };
  if (l <= 7) return { stage: 3, name: 'Молодое дерево', nextLevel: 8 };
  if (l <= 11) return { stage: 4, name: 'Дерево', nextLevel: 12 };
  return { stage: 5, name: 'Могучее дерево', nextLevel: 0 };
}
