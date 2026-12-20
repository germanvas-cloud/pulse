/* Picker: календарь и combobox без зависимостей (ES5). window.Picker = { calendar, combo } */
(function () {
  'use strict';

  var MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var WD = ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'];
  var uid = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); }
  function parse(s) {
    var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!p) return null;
    return { y: +p[1], m: +p[2] - 1, d: +p[3] };
  }
  function utc(y, m, d) { return new Date(Date.UTC(y, m, d)); }
  function addDays(ymd, n) {
    var p = parse(ymd), t = utc(p.y, p.m, p.d + n);
    return fmt(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  }
  function daysIn(y, m) { return utc(y, m + 1, 0).getUTCDate(); }
  // день недели с понедельника: 0..6
  function wdMon(y, m, d) { return (utc(y, m, d).getUTCDay() + 6) % 7; }
  function todayYmd() {
    var t = new Date();
    return fmt(t.getFullYear(), t.getMonth(), t.getDate());
  }

  /* ---------- Календарь ---------- */
  function calendar(container, opts) {
    opts = opts || {};
    var marks = opts.marks || {};
    var today = opts.today || todayYmd();
    var sel = parse(opts.value) ? opts.value : '';
    var focusYmd = sel || today;
    var fp = parse(focusYmd);
    var vy = fp.y, vm = fp.m;
    var root = el('div', 'pk-cal');
    var gridEl = null;
    container.appendChild(root);

    function showMonth(y, m) {
      var t = utc(y, m, 1);
      vy = t.getUTCFullYear(); vm = t.getUTCMonth();
    }
    function render(doFocus) {
      root.textContent = '';
      var head = el('div', 'pk-head');
      var prev = el('button', 'pk-nav', '‹');
      prev.type = 'button'; prev.setAttribute('aria-label', 'Предыдущий месяц');
      var next = el('button', 'pk-nav', '›');
      next.type = 'button'; next.setAttribute('aria-label', 'Следующий месяц');
      var title = el('div', 'pk-title', MONTHS[vm] + ' ' + vy);
      title.setAttribute('aria-live', 'polite');
      prev.addEventListener('click', function () { shiftMonth(-1); });
      next.addEventListener('click', function () { shiftMonth(1); });
      head.appendChild(prev); head.appendChild(title); head.appendChild(next);
      root.appendChild(head);

      gridEl = el('div', 'pk-grid');
      gridEl.setAttribute('role', 'grid');
      gridEl.setAttribute('aria-label', MONTHS[vm] + ' ' + vy);
      for (var i = 0; i < 7; i++) {
        var w = el('div', 'pk-wd' + (i > 4 ? ' pk-we' : ''), WD[i]);
        w.setAttribute('aria-hidden', 'true');
        gridEl.appendChild(w);
      }
      var start = addDays(fmt(vy, vm, 1), -wdMon(vy, vm, 1));
      // видимый месяц должен содержать фокусный день, иначе фокус ставим на 1 число
      var fpp = parse(focusYmd);
      if (fpp.y !== vy || fpp.m !== vm) focusYmd = fmt(vy, vm, Math.min(fpp.d, daysIn(vy, vm)));
      for (var k = 0; k < 42; k++) {
        var ymd = addDays(start, k), p = parse(ymd);
        var cls = 'pk-day';
        if (p.m !== vm) cls += ' pk-out';
        if (k % 7 > 4) cls += ' pk-we';
        if (ymd === today) cls += ' pk-today';
        if (ymd === sel) cls += ' pk-sel';
        if (marks[ymd]) cls += ' pk-mark';
        var b = el('button', cls, String(p.d));
        b.type = 'button';
        b.setAttribute('data-ymd', ymd);
        b.setAttribute('role', 'gridcell');
        b.setAttribute('aria-label', p.d + ' ' + MONTHS_GEN[p.m] + ' ' + p.y);
        if (ymd === sel) b.setAttribute('aria-selected', 'true');
        b.tabIndex = ymd === focusYmd ? 0 : -1;
        gridEl.appendChild(b);
      }
      root.appendChild(gridEl);
      if (doFocus) focusDay();
    }
    function focusDay() {
      var b = gridEl && gridEl.querySelector('[data-ymd="' + focusYmd + '"]');
      if (b) b.focus();
    }
    function shiftMonth(n) {
      var p = parse(focusYmd);
      var t = utc(p.y, p.m + n, 1);
      var y = t.getUTCFullYear(), m = t.getUTCMonth();
      focusYmd = fmt(y, m, Math.min(p.d, daysIn(y, m)));
      showMonth(y, m);
      render(false);
    }
    function moveFocus(ymd) {
      focusYmd = ymd;
      var p = parse(ymd);
      showMonth(p.y, p.m);
      render(true);
    }
    function pick(ymd) {
      sel = ymd; focusYmd = ymd;
      var p = parse(ymd);
      showMonth(p.y, p.m);
      render(true);
      if (opts.onPick) opts.onPick(ymd);
    }

    function onKey(e) {
      var t = e.target;
      var cur = t && t.getAttribute && t.getAttribute('data-ymd');
      if (!cur) return;
      var p = parse(cur), key = e.key, next = null;
      if (key === 'ArrowLeft') next = addDays(cur, -1);
      else if (key === 'ArrowRight') next = addDays(cur, 1);
      else if (key === 'ArrowUp') next = addDays(cur, -7);
      else if (key === 'ArrowDown') next = addDays(cur, 7);
      else if (key === 'Home') next = addDays(cur, -wdMon(p.y, p.m, p.d));
      else if (key === 'End') next = addDays(cur, 6 - wdMon(p.y, p.m, p.d));
      else if (key === 'PageUp' || key === 'PageDown') {
        var tt = utc(p.y, p.m + (key === 'PageUp' ? -1 : 1), 1);
        var y = tt.getUTCFullYear(), m = tt.getUTCMonth();
        next = fmt(y, m, Math.min(p.d, daysIn(y, m)));
      } else if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
        e.preventDefault();
        pick(cur);
        return;
      }
      if (next) { e.preventDefault(); moveFocus(next); }
    }
    function onClick(e) {
      var t = e.target;
      while (t && t !== root && !(t.getAttribute && t.getAttribute('data-ymd'))) t = t.parentNode;
      if (t && t !== root) pick(t.getAttribute('data-ymd'));
    }
    // свайп по сетке
    var sx = 0, sy = 0, touching = false;
    function onTs(e) {
      if (!e.touches || e.touches.length !== 1) return;
      touching = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }
    function onTe(e) {
      if (!touching) return;
      touching = false;
      var c = e.changedTouches && e.changedTouches[0];
      if (!c) return;
      var dx = c.clientX - sx, dy = c.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) shiftMonth(dx < 0 ? 1 : -1);
    }
    root.addEventListener('keydown', onKey);
    root.addEventListener('click', onClick);
    root.addEventListener('touchstart', onTs, { passive: true });
    root.addEventListener('touchend', onTe, { passive: true });

    render(false);
    return {
      set: function (ymd) {
        var p = parse(ymd);
        if (!p) return;
        sel = ymd; focusYmd = ymd; showMonth(p.y, p.m); render(false);
      },
      focus: function () { focusDay(); },
      destroy: function () {
        root.removeEventListener('keydown', onKey);
        root.removeEventListener('click', onClick);
        root.removeEventListener('touchstart', onTs);
        root.removeEventListener('touchend', onTe);
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  /* ---------- Combobox ---------- */
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\u0451/g, "\u0435"); }

  // позиция совпадения и качество: 1 начало слова, 2 середина, 0 нет
  function matchInfo(label, q) {
    var n = norm(label), i = n.indexOf(q);
    if (i < 0) return null;
    var best = i, rank = 2, from = 0;
    while ((i = n.indexOf(q, from)) >= 0) {
      if (i === 0 || /[\s\-_\/.,()]/.test(n.charAt(i - 1))) { best = i; rank = 1; break; }
      from = i + 1;
    }
    return { pos: best, rank: rank };
  }

  function combo(input, opts) {
    opts = opts || {};
    var items = (opts.items || []).slice();
    var maxVisible = opts.maxVisible || 8;
    var openOnFocus = opts.openOnFocus !== false;
    var emptyText = opts.emptyText || 'Ничего не найдено';
    var selected = null;
    var isOpen = false;
    var view = []; // показанные пункты (без заголовков)
    var activeIdx = -1;
    var id = 'pk-lb-' + (++uid);
    var parent = input.parentNode;
    var list = el('ul', 'pk-list');
    list.id = id; list.setAttribute('role', 'listbox');
    list.hidden = true;
    parent.appendChild(list);

    if (opts.placeholder) input.setAttribute('placeholder', opts.placeholder);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', id);
    input.setAttribute('autocomplete', 'off');

    function findByValue(v) {
      for (var i = 0; i < items.length; i++) if (String(items[i].value) === String(v)) return items[i];
      return null;
    }
    function syncInput() { input.value = selected ? String(selected.label) : ''; }

    function query() {
      var v = input.value;
      // если в поле показан выбранный пункт, показываем весь список
      if (selected && v === String(selected.label)) return '';
      return norm(v.replace(/^\s+|\s+$/g, ''));
    }
    function filter() {
      var q = query(), res = [], i;
      if (!q) {
        // группы по порядку первого появления
        var order = [], byG = {};
        for (i = 0; i < items.length; i++) {
          var g = items[i].group || '';
          if (!byG[g]) { byG[g] = []; order.push(g); }
          byG[g].push({ item: items[i], q: '' });
        }
        for (i = 0; i < order.length; i++) res = res.concat(byG[order[i]]);
        return res;
      }
      var r1 = [], r2 = [];
      for (i = 0; i < items.length; i++) {
        var mi = matchInfo(items[i].label, q);
        if (!mi) continue;
        (mi.rank === 1 ? r1 : r2).push({ item: items[i], q: q, pos: mi.pos });
      }
      return r1.concat(r2);
    }
    function addHighlighted(node, label, q, pos) {
      label = String(label);
      if (!q) { node.appendChild(document.createTextNode(label)); return; }
      node.appendChild(document.createTextNode(label.slice(0, pos)));
      node.appendChild(el('mark', null, label.slice(pos, pos + q.length)));
      node.appendChild(document.createTextNode(label.slice(pos + q.length)));
    }
    function render() {
      var rows = filter(), lastG = null, i;
      list.textContent = '';
      view = [];
      for (i = 0; i < rows.length; i++) {
        var it = rows[i].item;
        if (!rows[i].q && it.group && it.group !== lastG) {
          var gh = el('li', 'pk-grp', it.group);
          gh.setAttribute('role', 'presentation');
          list.appendChild(gh);
        }
        lastG = it.group || null;
        var idx = view.length;
        var li = el('li', 'pk-opt');
        li.id = id + '-o' + idx;
        li.setAttribute('role', 'option');
        li.setAttribute('data-i', String(idx));
        var isSel = selected && String(selected.value) === String(it.value);
        li.setAttribute('aria-selected', isSel ? 'true' : 'false');
        if (isSel) li.className += ' pk-selected';
        if (it.icon) li.appendChild(el('span', 'pk-ic', it.icon));
        var lab = el('span', 'pk-lbl');
        addHighlighted(lab, it.label, rows[i].q, rows[i].pos);
        li.appendChild(lab);
        if (it.hint) li.appendChild(el('span', 'pk-hint', it.hint));
        list.appendChild(li);
        view.push(it);
      }
      if (!view.length) {
        var em = el('li', 'pk-empty', emptyText);
        em.setAttribute('role', 'presentation');
        list.appendChild(em);
      }
      // подсветка: выбранный, иначе первый
      activeIdx = -1;
      if (query()) activeIdx = view.length ? 0 : -1;
      else if (selected) {
        for (i = 0; i < view.length; i++) if (String(view[i].value) === String(selected.value)) { activeIdx = i; break; }
      }
      list.style.maxHeight = (maxVisible * 40 + 8) + 'px';
      setActive(activeIdx, true);
    }
    function setActive(i, noScroll) {
      var old = list.querySelector('.pk-active');
      if (old) old.classList.remove('pk-active');
      activeIdx = i;
      if (i < 0) { input.removeAttribute('aria-activedescendant'); return; }
      var n = document.getElementById(id + '-o' + i);
      if (!n) return;
      n.classList.add('pk-active');
      input.setAttribute('aria-activedescendant', n.id);
      if (!noScroll || true) {
        var top = n.offsetTop, bot = top + n.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top - 4;
        else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight + 4;
      }
    }
    function position() {
      var cs = window.getComputedStyle ? window.getComputedStyle(parent) : null;
      if (cs && cs.position === 'static') parent.style.position = 'relative';
      var rect = input.getBoundingClientRect();
      var h = list.offsetHeight;
      var below = window.innerHeight - rect.bottom;
      var up = below < h + 12 && rect.top > below;
      // ширина не меньше minWidth (опция), при нехватке места справа список выравнивается по правому краю поля
      var w = Math.max(input.offsetWidth, opts.minWidth || 0);
      list.style.width = w + 'px';
      list.style.left = (rect.left + w > window.innerWidth - 8 ? input.offsetLeft + input.offsetWidth - w : input.offsetLeft) + 'px';
      if (up) {
        list.classList.add('pk-up');
        list.style.top = 'auto';
        list.style.bottom = (parent.clientHeight - input.offsetTop + 4) + 'px';
      } else {
        list.classList.remove('pk-up');
        list.style.bottom = 'auto';
        list.style.top = (input.offsetTop + input.offsetHeight + 4) + 'px';
      }
    }
    function open() {
      if (!isOpen) {
        isOpen = true;
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        document.addEventListener('pointerdown', onDocDown, true);
        window.addEventListener('resize', position);
      }
      render();
      position();
      setActive(activeIdx);
    }
    function close() {
      if (!isOpen) return;
      isOpen = false;
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('resize', position);
      syncInput();
    }
    function choose(it) {
      selected = it;
      syncInput();
      close();
      if (opts.onPick) opts.onPick(it);
    }
    function onDocDown(e) {
      if (e.target === input || list.contains(e.target)) return;
      close();
    }
    function onInput() { if (!isOpen) open(); else { render(); position(); } }
    function onKey(e) {
      var k = e.key;
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) { open(); return; }
        if (!view.length) return;
        var n = activeIdx + (k === 'ArrowDown' ? 1 : -1);
        if (n >= view.length) n = 0;
        if (n < 0) n = view.length - 1;
        setActive(n);
      } else if (k === 'Enter') {
        if (!isOpen) return;
        e.preventDefault();
        if (view.length === 1) choose(view[0]);
        else if (activeIdx >= 0) choose(view[activeIdx]);
      } else if (k === 'Escape' || k === 'Esc') {
        if (isOpen) { e.stopPropagation(); e.preventDefault(); close(); }
      } else if (k === 'Tab') {
        close();
      }
    }
    function onFocus() { if (openOnFocus && !isOpen) open(); }
    function onClickInput() { if (!isOpen) open(); }
    function onListDown(e) { e.preventDefault(); } // не терять фокус input
    function onListClick(e) {
      var t = e.target;
      while (t && t !== list && !(t.getAttribute && t.getAttribute('data-i'))) t = t.parentNode;
      if (t && t !== list) choose(view[+t.getAttribute('data-i')]);
    }
    function onListMove(e) {
      var t = e.target;
      while (t && t !== list && !(t.getAttribute && t.getAttribute('data-i'))) t = t.parentNode;
      if (t && t !== list) {
        var i = +t.getAttribute('data-i');
        if (i !== activeIdx) setActive(i, true);
      }
    }
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKey);
    input.addEventListener('focus', onFocus);
    input.addEventListener('click', onClickInput);
    list.addEventListener('mousedown', onListDown);
    list.addEventListener('click', onListClick);
    list.addEventListener('mousemove', onListMove);

    if (opts.value != null) { selected = findByValue(opts.value); syncInput(); }

    return {
      open: open,
      close: close,
      setItems: function (arr) {
        items = (arr || []).slice();
        if (selected) { selected = findByValue(selected.value); syncInput(); }
        if (isOpen) { render(); position(); }
      },
      setValue: function (v) {
        selected = findByValue(v);
        syncInput();
        if (isOpen) render();
      },
      destroy: function () {
        close();
        input.removeEventListener('input', onInput);
        input.removeEventListener('keydown', onKey);
        input.removeEventListener('focus', onFocus);
        input.removeEventListener('click', onClickInput);
        ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant'].forEach(function (a) { input.removeAttribute(a); });
        if (list.parentNode) list.parentNode.removeChild(list);
      }
    };
  }

  window.Picker = { calendar: calendar, combo: combo };
})();
