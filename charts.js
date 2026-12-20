/* charts.js: графики на ECharts (загружается только при открытии графиков). Цвета берутся из CSS-переменных темы. */
(function () {
  'use strict';
  var EC_URL = 'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js';
  var loading = null, inst = [];

  function load() {
    if (window.echarts) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = EC_URL; s.async = true;
      s.onload = res; s.onerror = function () { loading = null; rej(new Error('Не загрузилась библиотека графиков')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
  function theme() {
    var s = []; for (var i = 1; i <= 8; i++) s.push(css('--s' + i));
    return { text: css('--text'), text2: css('--text-2'), muted: css('--muted'), line: css('--line'), surface: css('--surface-solid'), surface2: css('--surface-2'),
      series: s, other: css('--other'), good: css('--good'), bad: css('--bad'), gold: css('--gold'), dark: document.documentElement.dataset.theme === 'dark' };
  }
  var FONT = 'Manrope, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
  function money(v) { return fmtMoney(v); }
  function base(t) {
    return {
      backgroundColor: 'transparent', textStyle: { fontFamily: FONT, color: t.text2 }, animationDuration: 450,
      tooltip: { backgroundColor: t.surface, borderColor: t.line, borderWidth: 1, textStyle: { color: t.text, fontSize: 13 }, confine: true, extraCssText: 'border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.18);' },
      grid: { left: 6, right: 14, top: 34, bottom: 6, containLabel: true }
    };
  }
  function ax(t, extra) {
    return Object.assign({ axisLine: { lineStyle: { color: t.line } }, axisTick: { show: false }, axisLabel: { color: t.muted, fontSize: 11 }, splitLine: { lineStyle: { color: t.line, type: [3, 4] } } }, extra || {});
  }
  function yMoney(t) { return ax(t, { type: 'value', axisLabel: { color: t.muted, fontSize: 11, formatter: function (v) { return fmtShort(v); } }, axisLine: { show: false } }); }
  function legend(t, top) { return { top: top || 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { color: t.text2, fontSize: 12 } }; }
  function mk(el) { var c = echarts.init(el, null, { renderer: 'svg' }); inst.push(c); return c; }
  function disposeAll() { inst.forEach(function (c) { try { c.dispose(); } catch (e) { } }); inst = []; }
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { inst.forEach(function (c) { c.resize(); }); }, 120); });

  /** Цвет категории закреплен за ней (ранг по сумме за все время), не зависит от фильтров. */
  function colorMap(S, t) {
    var tot = {};
    liveOps(S.ops).forEach(function (o) { if (o.type === T_EXP) tot[o.category] = (tot[o.category] || 0) + o.amount; });
    var names = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }), m = {};
    names.forEach(function (n, i) { m[n] = i < 8 ? t.series[i] : t.other; });
    return function (n) { return m[n] || t.other; };
  }
  function iconOf(S, type, name) { var c = S.categories.filter(function (x) { return x.type === type && x.name === name; })[0]; return c && c.icon ? c.icon + ' ' : ''; }

  /* 1. Кольцевая: расходы месяца по категориям */
  function donut(el, S, ym, excl) {
    var t = theme(), col = colorMap(S, t), m = monthTotals(S.ops, excl)[ym];
    if (!m || !m.expense) return empty(el, 'За этот месяц расходов нет');
    var items = Object.keys(m.byCat).map(function (k) { return { name: k, value: Math.round(m.byCat[k]) }; }).sort(function (a, b) { return b.value - a.value; });
    var top = items.slice(0, 7), rest = items.slice(7).reduce(function (s, x) { return s + x.value; }, 0);
    var data = top.map(function (x) { return { name: x.name, value: x.value, itemStyle: { color: col(x.name) } }; });
    if (rest) data.push({ name: 'Остальное', value: rest, itemStyle: { color: t.other } });
    var wide = el.clientWidth > 520;
    if (!wide) el.style.height = (el.clientWidth * 0.62 + 40 + Math.ceil(data.length / 2) * 22) + 'px';
    var c = mk(el), o = base(t);
    o.tooltip.trigger = 'item';
    o.tooltip.formatter = function (p) { return iconOf(S, T_EXP, p.name) + '<b>' + p.name + '</b><br>' + money(p.value) + ' · ' + p.percent.toFixed(0) + '%'; };
    o.legend = Object.assign(legend(t), wide ? { orient: 'vertical', right: 0, left: 'auto', top: 'middle' } : { bottom: 0, top: 'auto', left: 'center' });
    o.legend.formatter = function (n) { var d = data.filter(function (x) { return x.name === n; })[0]; return n + '  ' + fmtShort(d ? d.value : 0); };
    var cy = wide ? el.clientHeight / 2 : el.clientWidth * 0.31 + 4;
    o.title = { text: fmtShort(m.expense), subtext: 'расход', left: wide ? '30%' : '50%', top: cy - 22, textAlign: 'center',
      textStyle: { color: t.text, fontSize: 22, fontWeight: 800, fontFamily: FONT }, subtextStyle: { color: t.muted, fontSize: 12 }, itemGap: 2 };
    var R = wide ? Math.min(el.clientHeight, el.clientWidth * 0.6) / 2 - 8 : el.clientWidth * 0.3;
    o.series = [{ type: 'pie', radius: [R * 0.7, R], center: wide ? ['30%', '50%'] : ['50%', cy], padAngle: 1.2, itemStyle: { borderRadius: 5, borderColor: t.surface, borderWidth: 2 },
      label: { show: false }, emphasis: { scale: true, scaleSize: 6 }, data: data }];
    c.setOption(o);
  }

  /* 2. Накопительные траты по дням: этот месяц, среднее за 3 прошлых, план */
  function cumulative(el, S, ym, excl, today) {
    var t = theme(), dim = daysInMonth(ym), daily = dailyExpense(S.ops, excl);
    function cum(m, upTo) { var s = 0, out = []; for (var d = 1; d <= daysInMonth(m); d++) { var k = m + '-' + pad2(d); if (upTo && k > upTo) break; s += daily[k] || 0; out.push(Math.round(s)); } return out; }
    var cur = cum(ym, ym === ymOf(today) ? today : '');
    var prev = [1, 2, 3].map(function (i) { return cum(ymAdd(ym, -i)); });
    var avg = []; for (var d = 0; d < dim; d++) { var s = 0, n = 0; prev.forEach(function (p) { var v = p[Math.min(d, p.length - 1)]; if (v !== undefined) { s += v; n++; } }); avg.push(n ? Math.round(s / n) : null); }
    var plan = 0; S.categories.forEach(function (c) { if (c.type === T_EXP && c.active !== false && !(excl && excl[c.name])) plan += +c.plan || 0; });
    var days = []; for (var i = 1; i <= dim; i++) days.push(i);
    var c = mk(el), o = base(t);
    o.legend = legend(t);
    o.tooltip.trigger = 'axis';
    o.tooltip.valueFormatter = function (v) { return v === null || v === undefined ? '-' : money(v); };
    o.xAxis = ax(t, { type: 'category', data: days, boundaryGap: false, splitLine: { show: false } });
    o.yAxis = yMoney(t);
    o.series = [
      { name: 'Этот месяц', type: 'line', data: cur, showSymbol: false, symbolSize: 8, lineStyle: { width: 2.5, color: t.series[1] }, itemStyle: { color: t.series[1] },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: t.series[1] + '55' }, { offset: 1, color: t.series[1] + '00' }] } } },
      { name: 'Среднее за 3 мес', type: 'line', data: avg, showSymbol: false, lineStyle: { width: 2, color: t.series[0] }, itemStyle: { color: t.series[0] } },
      { name: 'План', type: 'line', data: days.map(function (d) { return Math.round(plan * d / dim); }), showSymbol: false, lineStyle: { width: 1.5, type: [6, 4], color: t.muted }, itemStyle: { color: t.muted } }
    ];
    c.setOption(o);
  }

  /* 3. Доходы и расходы по месяцам + сальдо */
  function trend(el, S, endYm, excl, n) {
    var t = theme(), mt = monthTotals(S.ops, excl), months = [];
    for (var i = (n || 12) - 1; i >= 0; i--) months.push(ymAdd(endYm, -i));
    var first = Object.keys(mt).sort()[0] || endYm;
    months = months.filter(function (m) { return m >= first; });
    var inc = months.map(function (m) { return Math.round((mt[m] || {}).income || 0); });
    var exp = months.map(function (m) { return Math.round((mt[m] || {}).expense || 0); });
    var c = mk(el), o = base(t);
    o.legend = legend(t);
    o.tooltip.trigger = 'axis'; o.tooltip.axisPointer = { type: 'shadow', shadowStyle: { color: t.line + '55' } };
    o.tooltip.valueFormatter = money;
    o.xAxis = ax(t, { type: 'category', data: months.map(ymShort), splitLine: { show: false } });
    o.yAxis = yMoney(t);
    o.series = [
      { name: 'Доход', type: 'bar', data: inc, barMaxWidth: 16, barGap: '20%', itemStyle: { color: t.series[2], borderRadius: [4, 4, 0, 0] } },
      { name: 'Расход', type: 'bar', data: exp, barMaxWidth: 16, itemStyle: { color: t.series[1], borderRadius: [4, 4, 0, 0] } },
      { name: 'Сальдо', type: 'line', data: inc.map(function (v, i) { return v - exp[i]; }), symbol: 'circle', symbolSize: 8, lineStyle: { width: 2, color: t.series[0] },
        itemStyle: { color: t.series[0], borderColor: t.surface, borderWidth: 2 } }
    ];
    c.setOption(o);
  }

  /* 4. Капитал по месяцам */
  function capital(el, series) {
    var t = theme();
    if (!series.length) return empty(el, 'Введи остатки счетов в настройках, и здесь появится линия капитала');
    var c = mk(el), o = base(t);
    o.tooltip.trigger = 'axis'; o.tooltip.valueFormatter = money;
    o.xAxis = ax(t, { type: 'category', data: series.map(function (p) { return ymShort(p.ym); }), boundaryGap: false, splitLine: { show: false } });
    o.yAxis = Object.assign(yMoney(t), { scale: true });
    o.series = [{ name: 'Капитал', type: 'line', data: series.map(function (p) { return Math.round(p.value); }), smooth: .25, symbol: 'circle', symbolSize: 8,
      lineStyle: { width: 2.5, color: t.gold }, itemStyle: { color: t.gold, borderColor: t.surface, borderWidth: 2 },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: t.gold + '66' }, { offset: 1, color: t.gold + '00' }] } } }];
    c.setOption(o);
  }

  /* 5. Тепловая карта трат по дням */
  function heat(el, S, year, excl) {
    var t = theme(), daily = dailyExpense(S.ops, excl), data = [], vals = [];
    Object.keys(daily).forEach(function (d) { if (d.slice(0, 4) === String(year)) { data.push([d, Math.round(daily[d])]); vals.push(daily[d]); } });
    if (!data.length) return empty(el, 'Нет трат за ' + year);
    vals.sort(function (a, b) { return a - b; });
    var p90 = vals[Math.floor(vals.length * .9)] || 1;
    var c = mk(el), o = base(t), narrow = el.clientWidth < 700;
    var ramp = t.dark ? ['#1c2a3d', '#184f95', '#2a78d6', '#5598e7', '#9ec5f4'] : ['#e3eefc', '#b7d3f6', '#6da7ec', '#2a78d6', '#104281'];
    o.tooltip.formatter = function (p) { return ymdHuman(p.value[0]) + '<br><b>' + money(p.value[1]) + '</b>'; };
    o.visualMap = { min: 0, max: Math.round(p90), calculable: false, orient: 'horizontal', right: 0, top: 0, itemWidth: 10, itemHeight: 90, inRange: { color: ramp }, textStyle: { color: t.muted, fontSize: 11 },
      formatter: function (v) { return fmtShort(v); } };
    o.calendar = { top: 46, left: narrow ? 26 : 34, right: 8, cellSize: ['auto', narrow ? 11 : 15], range: String(year), orient: 'horizontal',
      itemStyle: { color: t.surface2, borderColor: t.surface, borderWidth: 2 }, splitLine: { show: false },
      dayLabel: { firstDay: 1, nameMap: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], color: t.muted, fontSize: 10 },
      monthLabel: { nameMap: MONTHS_SHORT, color: t.muted, fontSize: 11 }, yearLabel: { show: false } };
    o.series = [{ type: 'heatmap', coordinateSystem: 'calendar', data: data }];
    c.setOption(o);
  }

  /* 6. План и факт по категориям */
  function planFact(el, S, ym, excl) {
    var t = theme(), m = monthTotals(S.ops, excl)[ym] || { byCat: {} };
    var rows = S.categories.filter(function (c) { return c.type === T_EXP && c.active !== false && !(excl && excl[c.name]) && ((+c.plan > 0) || m.byCat[c.name]); })
      .map(function (c) { return { name: c.name, plan: +c.plan || 0, fact: Math.round(m.byCat[c.name] || 0) }; })
      .sort(function (a, b) { return Math.max(b.plan, b.fact) - Math.max(a.plan, a.fact); }).slice(0, 12).reverse();
    if (!rows.length) return empty(el, 'Нет плана и трат');
    el.style.height = Math.max(220, rows.length * 30 + 60) + 'px';
    var c = mk(el), o = base(t);
    o.legend = legend(t); o.legend.data = ['Факт', 'План'];
    o.grid.right = 70;
    o.tooltip.trigger = 'axis'; o.tooltip.axisPointer = { type: 'shadow', shadowStyle: { color: t.line + '55' } };
    o.tooltip.formatter = function (ps) { var r = rows[ps[0].dataIndex]; var d = r.fact - r.plan; return '<b>' + r.name + '</b><br>Факт: ' + money(r.fact) + '<br>План: ' + money(r.plan) + (r.plan ? '<br>' + (d > 0 ? 'Перерасход ' : 'Осталось ') + money(Math.abs(d)) : ''); };
    o.yAxis = ax(t, { type: 'category', data: rows.map(function (r) { return r.name; }), splitLine: { show: false }, axisLabel: { color: t.text2, fontSize: 12, width: 120, overflow: 'truncate' } });
    o.xAxis = Object.assign(yMoney(t), { axisLabel: { show: false } });
    o.series = [
      { name: 'Факт', type: 'bar', barMaxWidth: 14, data: rows.map(function (r) { return { value: r.fact, itemStyle: { color: r.plan && r.fact > r.plan ? t.bad : t.series[0], borderRadius: [0, 4, 4, 0] } }; }),
        label: { show: true, position: 'right', color: t.text2, fontSize: 11, formatter: function (p) { var r = rows[p.dataIndex]; return fmtShort(r.fact) + (r.plan && r.fact > r.plan ? ' ▲' : ''); } }, itemStyle: { color: t.series[0] } },
      { name: 'План', type: 'scatter', symbol: 'rect', symbolSize: [3, 20], data: rows.map(function (r) { return r.plan || null; }), itemStyle: { color: t.text }, z: 3 }
    ];
    c.setOption(o);
  }

  /* 7. Водопад месяца: доход -> категории -> итог */
  function waterfall(el, S, ym, excl) {
    var t = theme(), m = monthTotals(S.ops, excl)[ym];
    if (!m || (!m.income && !m.expense)) return empty(el, 'Нет операций за месяц');
    var cats = Object.keys(m.byCat).map(function (k) { return { name: k, value: m.byCat[k] }; }).sort(function (a, b) { return b.value - a.value; });
    var top = cats.slice(0, 6), rest = cats.slice(6).reduce(function (s, x) { return s + x.value; }, 0);
    if (rest) top.push({ name: 'Остальное', value: rest });
    var labels = ['Доход'], hp = [0], cp = [Math.round(m.income)], hn = [0], cn = [0], colors = [t.series[2]], tips = ['+' + money(m.income)], level = m.income;
    top.forEach(function (x) {
      var from = level, to = level - x.value;
      labels.push(x.name); colors.push(t.series[1]); tips.push('\u2212' + money(x.value));
      if (to >= 0) { hp.push(Math.round(to)); cp.push(Math.round(from - to)); hn.push(0); cn.push(0); }
      else if (from > 0) { hp.push(0); cp.push(Math.round(from)); hn.push(0); cn.push(Math.round(to)); }
      else { hp.push(0); cp.push(0); hn.push(Math.round(from)); cn.push(Math.round(to - from)); }
      level = to;
    });
    labels.push('Итог'); colors.push(level >= 0 ? t.good : t.bad); tips.push((level >= 0 ? 'Остаток +' : 'Минус ') + money(Math.abs(level)));
    hp.push(0); hn.push(0); cp.push(level >= 0 ? Math.round(level) : 0); cn.push(level < 0 ? Math.round(level) : 0);
    var c = mk(el), o = base(t);
    o.tooltip.trigger = 'axis'; o.tooltip.axisPointer = { type: 'shadow', shadowStyle: { color: t.line + '55' } };
    o.tooltip.formatter = function (ps) { var i = ps[0].dataIndex; return '<b>' + labels[i] + '</b><br>' + tips[i]; };
    o.xAxis = ax(t, { type: 'category', data: labels, splitLine: { show: false }, axisLabel: { color: t.muted, fontSize: 11, interval: 0, width: 70, overflow: 'truncate', rotate: el.clientWidth < 600 ? 35 : 0 } });
    o.yAxis = yMoney(t);
    function colored(arr) { return arr.map(function (v, i) { return { value: v, itemStyle: { color: colors[i], borderRadius: 4 } }; }); }
    var ghost = { type: 'bar', stack: 'w', itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, tooltip: { show: false } };
    o.series = [
      Object.assign({ data: hp }, ghost),
      { type: 'bar', stack: 'w', barMaxWidth: 34, data: colored(cp) },
      Object.assign({ data: hn }, ghost),
      { type: 'bar', stack: 'w', barMaxWidth: 34, data: colored(cn) }
    ];
    c.setOption(o);
  }

  /* 8. Привычки: сколько отмечено в день */
  function habitsHeat(el, game, habits, today) {
    var t = theme(), from = ymdAdd(today, -182), data = [], d = from;
    var ids = habits.map(function (h) { return h.id; });
    while (d <= today) {
      var n = 0; ids.forEach(function (id) { if (game.sets[id] && game.sets[id][d]) n++; });
      data.push([d, n]); d = ymdAdd(d, 1);
    }
    var c = mk(el), o = base(t);
    var ramp = t.dark ? ['#232321', '#14523b', '#199e70', '#5fd3a7'] : ['#efeee8', '#a8e0c8', '#1baf7a', '#0b6e4a'];
    o.tooltip.formatter = function (p) { return ymdHuman(p.value[0]) + '<br><b>' + p.value[1] + ' из ' + ids.length + '</b>'; };
    o.visualMap = { type: 'piecewise', show: false, pieces: [0, 1, 2, 3].map(function (v, i) { return { value: v, color: ramp[Math.min(i, 3)] }; }).concat([{ gt: 3, color: ramp[3] }]) };
    o.calendar = { top: 22, left: 26, right: 8, cellSize: ['auto', 13], range: [from, today], itemStyle: { color: t.surface2, borderColor: t.surface, borderWidth: 2 }, splitLine: { show: false },
      dayLabel: { firstDay: 1, nameMap: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], color: t.muted, fontSize: 10 }, monthLabel: { nameMap: MONTHS_SHORT, color: t.muted, fontSize: 11 }, yearLabel: { show: false } };
    o.series = [{ type: 'heatmap', coordinateSystem: 'calendar', data: data }];
    c.setOption(o);
  }

  /* 9. Прогноз остатков долгов (лавина по кредиткам) */
  function debtArea(el, plan, debts) {
    var t = theme();
    if (!plan.rows.length) return empty(el, 'Нет долгов для прогноза');
    var c = mk(el), o = base(t);
    o.legend = legend(t);
    o.tooltip.trigger = 'axis'; o.tooltip.valueFormatter = money;
    o.xAxis = ax(t, { type: 'category', data: plan.rows.map(function (r) { return ymShort(r.ym); }), boundaryGap: false, splitLine: { show: false } });
    o.yAxis = yMoney(t);
    o.series = debts.map(function (d, i) {
      var color = t.series[i % 8];
      return { name: d.name, type: 'line', stack: 'd', showSymbol: false, lineStyle: { width: 1.5, color: color }, itemStyle: { color: color },
        areaStyle: { color: color, opacity: .35 }, data: plan.rows.map(function (r) { return Math.round(r.balances[d.id] || 0); }) };
    });
    c.setOption(o);
  }

  /* 10. Калькулятор: остаток по месяцам */
  function payoffLine(el, rows) {
    var t = theme();
    if (!rows.length) return empty(el, 'Долга нет');
    var c = mk(el), o = base(t);
    o.tooltip.trigger = 'axis'; o.tooltip.valueFormatter = money;
    o.xAxis = ax(t, { type: 'category', data: rows.map(function (r) { return ymShort(r.ym); }), boundaryGap: false, splitLine: { show: false } });
    o.yAxis = yMoney(t);
    o.series = [{ name: 'Остаток', type: 'line', data: rows.map(function (r) { return Math.round(r.balance); }), showSymbol: false, lineStyle: { width: 2.5, color: t.gold }, itemStyle: { color: t.gold },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: t.gold + '66' }, { offset: 1, color: t.gold + '00' }] } } }];
    c.setOption(o);
  }

  function empty(el, text) { el.innerHTML = '<div class="chart-empty">' + text + '</div>'; }

  window.Charts = { load: load, disposeAll: disposeAll, donut: donut, cumulative: cumulative, trend: trend, capital: capital, heat: heat,
    planFact: planFact, waterfall: waterfall, habitsHeat: habitsHeat, debtArea: debtArea, payoffLine: payoffLine };
})();
