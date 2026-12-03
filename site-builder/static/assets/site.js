/* Магазин: кошик, сторінка товару, фільтри, пошук, оформлення. Без бібліотек. */
(function () {
  'use strict';
  var S = window.SHOP || { lang: 'uk', s: {} };
  var L = S.s;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var fmt = function (n) { return Math.round(n).toLocaleString('uk-UA').replace(/\s/g, ' ') + ' ' + S.cur; };
  var escH = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var track = function (name, data) {
    try { if (window.gtag) window.gtag('event', name, data || {}); } catch (e) {}
    try { if (window.fbq) { var map = { add_to_cart: 'AddToCart', purchase: 'Purchase', view_item: 'ViewContent', begin_checkout: 'InitiateCheckout' }; if (map[name]) window.fbq('track', map[name], data && data.value ? { value: data.value, currency: 'UAH' } : {}); } } catch (e) {}
  };

  /* ---------- Діалоги ---------- */
  function openDlg(id) {
    var d = document.getElementById(id);
    if (!d || d.open) return;
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    if (id === 'cart') renderCart();
  }
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open]');
    if (o && !o.disabled) { e.preventDefault(); openDlg(o.getAttribute('data-open')); return; }
    var c = e.target.closest('[data-close]');
    if (c) { var d = c.closest('dialog'); if (d) d.close(); return; }
    if (e.target.tagName === 'DIALOG') e.target.close(); // клік по затемненню
  });

  var toastT;
  function toast(msg, action) {
    var t = $('[data-toast]');
    if (!t) return;
    t.innerHTML = '<span>' + escH(msg) + '</span>' + (action ? '<button type="button">' + escH(action.label) + '</button>' : '');
    if (action) $('button', t).onclick = function () { t.hidden = true; action.fn(); };
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, 4000);
  }

  /* ---------- Кошик (localStorage) ---------- */
  var KEY = 'shop_cart_v1';
  function load() { try { var v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function save(items) { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} updateCount(); }
  function lineKey(it) { return it.id + '|' + it.color + '|' + it.size; }
  function addItem(it) {
    var items = load();
    var k = lineKey(it);
    var ex = items.filter(function (x) { return lineKey(x) === k; })[0];
    if (ex) ex.qty = Math.min(20, ex.qty + 1); else items.push(Object.assign({ qty: 1 }, it));
    save(items);
  }
  function total(items) { return items.reduce(function (s, x) { return s + x.price * x.qty; }, 0); }
  function updateCount() {
    var n = load().reduce(function (s, x) { return s + x.qty; }, 0);
    $$('[data-cart-count]').forEach(function (el) { el.textContent = n; el.hidden = !n; });
  }
  function itemUrl(it) { return S.home + it.slug + '/'; }
  function itemsHtml(items, editable) {
    return items.map(function (it, i) {
      return '<div class="cart-item"><a href="' + itemUrl(it) + '"><img src="' + escH(it.img) + '" alt="" width="84" height="105"></a><div>' +
        '<h3><a href="' + itemUrl(it) + '">' + escH(it.name[S.lang] || it.name.uk) + '</a></h3>' +
        '<p class="meta">' + escH(L.color) + ': ' + escH(it.colorNames[S.lang] || it.colorNames.uk) + ' · ' + escH(L.size) + ': ' + escH(it.size) + (editable ? '' : ' · ' + it.qty + ' шт.') + '</p>' +
        '<div class="row">' + (editable
          ? '<span class="qty"><button type="button" data-q="-1" data-i="' + i + '" aria-label="−">−</button><output>' + it.qty + '</output><button type="button" data-q="1" data-i="' + i + '" aria-label="+">+</button></span>'
          : '') + '<strong>' + fmt(it.price * it.qty) + '</strong></div>' +
        (editable ? '<button type="button" class="btn-link rm" data-rm="' + i + '">' + escH(L.remove) + '</button>' : '') +
        '</div></div>';
    }).join('');
  }
  function renderCart() {
    var list = $('[data-cart-list]');
    if (!list) return;
    var items = load();
    list.innerHTML = items.length ? itemsHtml(items, true) : '<p class="empty">' + escH(L.cartEmpty) + '</p>';
    $('[data-cart-foot]').hidden = !items.length;
    $('[data-cart-total]').textContent = fmt(total(items));
  }
  document.addEventListener('click', function (e) {
    var q = e.target.closest('[data-q]');
    var r = e.target.closest('[data-rm]');
    if (!q && !r) return;
    var items = load();
    if (q) {
      var i = +q.getAttribute('data-i');
      items[i].qty = Math.max(1, Math.min(20, items[i].qty + +q.getAttribute('data-q')));
    } else items.splice(+r.getAttribute('data-rm'), 1);
    save(items);
    renderCart();
    renderCheckout();
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { updateCount(); renderCart(); } });
  updateCount();

  /* ---------- Телефон ---------- */
  function normPhone(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.indexOf('380') === 0) d = d.slice(2);
    else if (d.indexOf('80') === 0 && d.length === 11) d = d.slice(1);
    if (d.length === 9) d = '0' + d;
    return /^0\d{9}$/.test(d) ? '+38' + d : null;
  }
  function validate(form) {
    var ok = true;
    $$('.field', form).forEach(function (f) {
      var inp = $('input, textarea, select', f);
      if (!inp) return;
      var old = $('.err', f); if (old) old.remove();
      f.classList.remove('is-err');
      var msg = '';
      if (inp.required && !inp.value.trim()) msg = L.required;
      else if (inp.name === 'phone' && (inp.required || inp.value.trim()) && !normPhone(inp.value)) msg = L.phoneInvalid;
      if (msg) {
        ok = false; f.classList.add('is-err');
        var e = document.createElement('span'); e.className = 'err'; e.textContent = msg; f.appendChild(e);
      }
    });
    var bad = $('.is-err input, .is-err textarea', form);
    if (bad) bad.focus();
    return ok;
  }
  function sendOrder(payload) {
    return fetch(S.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }); });
  }
  function payloadItems(items) {
    return items.map(function (it) { return { article: it.article, name: it.name.uk, color: it.colorNames.uk, size: it.size, price: it.price, qty: it.qty }; });
  }

  /* ---------- Сторінка товару ---------- */
  var pd = $('#pdata');
  if (pd) initProduct(JSON.parse(pd.textContent));

  function initProduct(P) {
    var form = $('[data-buy]');
    var track$ = $('[data-track]'), thumbs = $('[data-thumbs]'), dots = $('[data-dots]');
    var hint = $('[data-size-hint]'), stockEl = $('[data-stock]');
    var colorOf = function () { var k = (form.querySelector('input[name=color]:checked') || {}).value; return P.colors.filter(function (c) { return c.key === k; })[0] || P.colors[0]; };
    var sizeOf = function () { return (form.querySelector('input[name=size]:checked') || {}).value || ''; };
    var qty = function (c, s) { return ((P.stock || {})[c] || {})[s] || 0; };

    function renderGallery(c) {
      track$.innerHTML = c.photos.map(function (ph, i) {
        return '<li class="g-slide"><img src="' + ph.w480 + '" srcset="' + ph.w480 + ' 480w, ' + ph.w960 + ' 960w" sizes="(max-width: 900px) 100vw, 55vw" alt="' + escH(P.name[S.lang] + ' — ' + c.name + ', фото ' + (i + 1)) + '" width="960" height="1200"' + (i ? ' loading="lazy"' : '') + '></li>';
      }).join('') + (P.video ? '<li class="g-slide g-video"><video src="' + escH(P.video) + '" controls playsinline preload="none" poster="' + c.photos[0].w960 + '"></video></li>' : '');
      thumbs.innerHTML = c.photos.map(function (ph, i) { return '<li><button type="button" data-goto="' + i + '"' + (i ? '' : ' aria-current="true"') + ' aria-label="' + (i + 1) + '"><img src="' + ph.w480 + '" alt="" width="96" height="120"></button></li>'; }).join('')
        + (P.video ? '<li><button type="button" data-goto="' + c.photos.length + '" class="g-vthumb" aria-label="video"><img src="' + c.photos[0].w480 + '" alt="" width="96" height="120"><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></span></button></li>' : '');
      dots.innerHTML = c.photos.concat(P.video ? [0] : []).map(function (_, i) { return '<li' + (i ? '' : ' class="on"') + '></li>'; }).join('');
      track$.scrollLeft = 0;
      if (typeof gSync === 'function') gSync();
    }
    function syncSizes(c) {
      $$('.size-opt', form).forEach(function (lab) {
        var inp = $('input', lab);
        var n = qty(c.key, inp.value);
        lab.classList.toggle('is-out', !n);
        inp.disabled = !n;
        if (!n && inp.checked) inp.checked = false;
        lab.title = n ? '' : L.soldOutSize;
      });
    }
    function syncStock() {
      var c = colorOf(), s = sizeOf();
      var any = P.sizes.some(function (z) { return qty(c.key, z) > 0; });
      var n = s ? qty(c.key, s) : null;
      stockEl.className = 'stock-line';
      if (!any) { stockEl.textContent = L.outOfStock; stockEl.classList.add('is-out'); }
      else if (n !== null && n > 0 && n <= 2) { stockEl.textContent = L.lastItems; stockEl.classList.add('is-low'); }
      else stockEl.textContent = L.inStock;
    }
    function setUrl() {
      var c = colorOf(), s = sizeOf();
      var q = '?color=' + encodeURIComponent(c.key) + (s ? '&size=' + encodeURIComponent(s) : '');
      history.replaceState(null, '', location.pathname + q);
    }
    form.addEventListener('change', function (e) {
      if (e.target.name === 'color') {
        var c = colorOf();
        $('[data-color-name]').textContent = c.name;
        renderGallery(c); syncSizes(c);
      }
      if (e.target.name === 'size') hint.textContent = '';
      syncStock(); setUrl();
    });

    // Посилання з Google Shopping веде на конкретний колір і розмір: ?color=…&size=…
    var params = new URLSearchParams(location.search);
    var pc = params.get('color'), ps = params.get('size');
    if (pc) { var ci = form.querySelector('input[name=color][value="' + CSS.escape(pc) + '"]'); if (ci) { ci.checked = true; $('[data-color-name]').textContent = colorOf().name; renderGallery(colorOf()); } }
    syncSizes(colorOf());
    if (ps) { var si = form.querySelector('input[name=size][value="' + CSS.escape(ps) + '"]'); if (si && !si.disabled) si.checked = true; }
    syncStock();

    // Галерея: точки, мініатюри, лічильник і стрілки стежать за прокруткою
    var countEl = $('[data-count]'), navs = $$('[data-step]');
    var gIdx = function () { return Math.round(track$.scrollLeft / (track$.clientWidth || 1)); };
    var gLen = function () { return colorOf().photos.length + (P.video ? 1 : 0); };
    function gSync() {
      var i = gIdx(), n = gLen();
      // відео на паузу, коли гортають на фото
      var v = track$.querySelector('video'); if (v && i < n - 1 && !v.paused) v.pause();
      $$('li', dots).forEach(function (d, k) { d.classList.toggle('on', k === i); });
      $$('button', thumbs).forEach(function (b, k) {
        if (k === i) { b.setAttribute('aria-current', 'true'); if (b.scrollIntoView && thumbs.scrollHeight > thumbs.clientHeight) b.scrollIntoView({ block: 'nearest' }); }
        else b.removeAttribute('aria-current');
      });
      if (countEl) { countEl.textContent = (i + 1) + ' / ' + n; countEl.hidden = n < 2; }
      (navs || []).forEach(function (b) { b.hidden = n < 2; b.disabled = +b.getAttribute('data-step') < 0 ? i === 0 : i >= n - 1; });
    }
    function gGo(i) { track$.scrollTo({ left: track$.clientWidth * Math.max(0, Math.min(gLen() - 1, i)), behavior: 'smooth' }); }
    track$.addEventListener('scroll', gSync, { passive: true });
    thumbs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-goto]'); if (!b) return;
      gGo(+b.getAttribute('data-goto'));
    });
    navs.forEach(function (b) { b.addEventListener('click', function () { gGo(gIdx() + +b.getAttribute('data-step')); }); });
    $('.g-main').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); gGo(gIdx() + (e.key === 'ArrowRight' ? 1 : -1)); }
    });
    gSync();

    function needSize() {
      if (sizeOf()) return false;
      hint.textContent = L.chooseSize;
      var g = $('.size-opts', form);
      g.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var first = $('input[name=size]:not(:disabled)', form); if (first) first.focus({ preventScroll: true });
      return true;
    }
    function currentItem() {
      var c = colorOf();
      return { id: P.id, slug: P.slug, article: P.article, name: P.name, price: P.price, color: c.key, colorNames: c.names, size: sizeOf(), img: c.photos[0].w480 };
    }
    function addToCart() {
      if (needSize()) return;
      addItem(currentItem());
      track('add_to_cart', { value: P.price, currency: 'UAH', items: [{ item_id: P.article }] });
      toast(L.added, { label: S.lang === 'ru' ? 'Корзина' : 'Кошик', fn: function () { openDlg('cart'); } });
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); addToCart(); });
    $('[data-buybar-btn]').addEventListener('click', addToCart);
    track('view_item', { value: P.price, currency: 'UAH', items: [{ item_id: P.article }] });

    // Нижня панель: показуємо, коли основні кнопки пішли за екран
    // (перевіряємо положення при кожному прокручуванні: IntersectionObserver пропускав швидкі прокрутки
    // і переходи за якорем, коли кнопки «перестрибували» край екрана)
    var bar = $('[data-buybar]'), acts = $('.pp-actions'), barTick = false;
    function barCheck() { barTick = false; bar.classList.toggle('on', acts.getBoundingClientRect().bottom < 0); }
    function barQueue() { if (!barTick) { barTick = true; requestAnimationFrame(barCheck); } }
    window.addEventListener('scroll', barQueue, { passive: true });
    window.addEventListener('resize', barQueue);
    barCheck();

    // Повноекранний перегляд фото поточного кольору
    var zd = document.getElementById('zoom'), zt = $('[data-zoom-track]'), zc = $('[data-zoom-count]');
    function zoomIdx() { return Math.round(zt.scrollLeft / (zt.clientWidth || 1)); }
    function zoomCount() { zc.textContent = (zoomIdx() + 1) + ' / ' + colorOf().photos.length; }
    function openZoom(i) {
      var c = colorOf();
      zt.innerHTML = c.photos.map(function (ph) { return '<li><img src="' + ph.w960 + '" alt="' + escH(P.name[S.lang] + ' — ' + c.name) + '" width="960" height="1200"></li>'; }).join('');
      if (zd.showModal) zd.showModal(); else zd.setAttribute('open', '');
      zt.scrollLeft = zt.clientWidth * (i || 0);
      zoomCount();
    }
    zt.addEventListener('scroll', zoomCount, { passive: true });
    $$('[data-zoom-step]').forEach(function (b) { b.addEventListener('click', function () { zt.scrollTo({ left: zt.clientWidth * (zoomIdx() + +b.getAttribute('data-zoom-step')), behavior: 'smooth' }); }); });
    zd.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') zt.scrollTo({ left: zt.clientWidth * (zoomIdx() + (e.key === 'ArrowRight' ? 1 : -1)), behavior: 'smooth' });
    });
    $('[data-zoom]').addEventListener('click', function () { openZoom(Math.min(gIdx(), colorOf().photos.length - 1)); });
    track$.addEventListener('click', function (e) { var li = e.target.closest('.g-slide'); if (li && !li.classList.contains('g-video')) openZoom($$('.g-slide', track$).indexOf(li)); });

    // «Запитати»: Viber/Telegram не вміють вставити текст у чат — копіюємо посилання з артикулом
    $$('[data-ask]').forEach(function (a) {
      a.addEventListener('click', function () {
        var c = colorOf(), s = sizeOf();
        var text = P.name[S.lang] + ' (' + (S.lang === 'ru' ? 'арт.' : 'арт.') + ' ' + P.article + '), ' + c.name + (s ? ', ' + s : '') + '\n' + location.href;
        try { navigator.clipboard.writeText(text); toast(L.askCopied); } catch (err) {}
      });
    });

    // Недавно переглянуті (останні 8, без поточного)
    try {
      var RK = 'shop_recent_v1';
      var rec = JSON.parse(localStorage.getItem(RK) || '[]').filter(function (x) { return x.s !== P.slug; });
      var box = $('[data-recent]');
      if (rec.length && box) {
        $('[data-recent-grid]', box).innerHTML = rec.slice(0, 4).map(function (x) {
          var href = S.home + x.s + '/';
          return '<article class="card"><a class="card-media" href="' + href + '" tabindex="-1"><img src="' + x.i + '" alt="" width="960" height="1200" loading="lazy"></a><div class="card-body"><h3 class="card-title"><a href="' + href + '">' + escH(x.n[S.lang] || x.n.uk) + '</a></h3><p class="card-price"><span class="price">' + fmt(x.p) + '</span></p></div></article>';
        }).join('');
        box.hidden = false;
      }
      rec.unshift({ s: P.slug, n: P.name, i: P.colors[0].photos[0].w480, p: P.price });
      localStorage.setItem(RK, JSON.stringify(rec.slice(0, 8)));
    } catch (err) {}

    // Відгуки: «показати ще» і форма (відгук іде в CRM на перевірку)
    var more = $('[data-more-reviews]');
    if (more) more.addEventListener('click', function () { $$('[data-reviews] li[hidden]').forEach(function (li) { li.hidden = false; }); more.remove(); });
    var rf = $('[data-review]');
    if (rf && S.review) {
      rf.addEventListener('submit', function (e) {
        e.preventDefault();
        var rating = (rf.querySelector('input[name=rating]:checked') || {}).value;
        var rh = $('[data-rating-hint]', rf);
        rh.textContent = rating ? '' : L.rvChooseRating;
        if (!validate(rf) || !rating) return;
        var btn = $('button[type=submit]', rf), label = btn.textContent;
        btn.disabled = true; btn.textContent = L.sending;
        fetch(S.review, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          product: P.id, slug: P.slug, rating: +rating, name: rf.name.value.trim(), size: rf.size.value, text: rf.text.value.trim(),
          phone: rf.phone.value.trim() ? normPhone(rf.phone.value) : '', website: rf.website.value, lang: S.lang }) })
          .then(function (r) { if (!r.ok) throw new Error(r.status); })
          .then(function () { rf.outerHTML = '<p class="rv-done"><strong>' + escH(L.rvThanks) + '</strong></p>'; })
          .catch(function () { btn.disabled = false; btn.textContent = label; toast(L.rvError); });
      });
    }

    // Швидке замовлення: розмір не обов'язковий — менеджер уточнить
    var qd = document.getElementById('quick');
    qd.addEventListener('close', function () {});
    $('[data-open="quick"]').addEventListener('click', function () {
      var it = currentItem();
      $('[data-quick-item]').textContent = P.name[S.lang] + ' — ' + colorOf().name + (it.size ? ', ' + it.size : '') + ' — ' + fmt(P.price);
    });
    var qf = $('[data-quick]');
    qf.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validate(qf)) return;
      var btn = $('button[type=submit]', qf), label = btn.textContent;
      btn.disabled = true; btn.textContent = L.sending;
      var it = currentItem(); it.qty = 1;
      sendOrder({ quick: true, name: qf.name.value.trim(), phone: normPhone(qf.phone.value), website: qf.website.value,
        items: payloadItems([it]), lang: S.lang, page: location.href })
        .then(function () {
          track('purchase', { value: P.price, currency: 'UAH' });
          qf.parentNode.querySelector('.muted').textContent = L.thanksText;
          qf.innerHTML = '<p><strong>' + escH(L.thanksTitle) + '</strong></p>';
        })
        .catch(function () { btn.disabled = false; btn.textContent = label; toast(L.orderError); });
    });
  }

  /* ---------- Фільтри каталогу ---------- */
  var ff = $('[data-filters]');
  if (ff) initFilters(ff);

  function initFilters(f) {
    var grid = $('.grid');
    var cards = $$('.card', grid);
    var countEl = $('[data-count]'), empty = $('[data-empty]'), reset = $('.f-reset', f);
    var plural = function (n) { var a = n % 10, b = n % 100; var w = L.products; var form = (a === 1 && b !== 11) ? 0 : (a >= 2 && a <= 4 && (b < 10 || b >= 20)) ? 1 : 2; return n + ' ' + w[form].replace(/^\d+\s/, ''); };
    function apply(push) {
      var sizes = $$('input[name=size]:checked', f).map(function (i) { return i.value; });
      var colors = $$('input[name=color]:checked', f).map(function (i) { return i.value; });
      var sort = f.sort.value;
      var shown = 0;
      cards.forEach(function (c) {
        var cs = c.getAttribute('data-sizes').split(' '), cc = c.getAttribute('data-colors').split(' ');
        var ok = (!sizes.length || sizes.some(function (s) { return cs.indexOf(s) > -1; })) &&
                 (!colors.length || colors.some(function (s) { return cc.indexOf(s) > -1; }));
        c.hidden = !ok; if (ok) shown++;
      });
      var sorted = cards.slice().sort(function (a, b) {
        if (sort === 'cheap') return a.dataset.price - b.dataset.price;
        if (sort === 'expensive') return b.dataset.price - a.dataset.price;
        if (sort === 'new') return (b.dataset.new - a.dataset.new) || (a.dataset.order - b.dataset.order);
        return a.dataset.order - b.dataset.order;
      });
      sorted.forEach(function (c) { grid.appendChild(c); });
      countEl.textContent = plural(shown);
      empty.hidden = shown > 0;
      reset.hidden = !(sizes.length || colors.length || sort);
      if (push) {
        var q = new URLSearchParams();
        sizes.forEach(function (s) { q.append('size', s); });
        colors.forEach(function (s) { q.append('color', s); });
        if (sort) q.set('sort', sort);
        var qs = q.toString();
        history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
      }
    }
    var p = new URLSearchParams(location.search);
    p.getAll('size').forEach(function (v) { var i = f.querySelector('input[name=size][value="' + CSS.escape(v) + '"]'); if (i) i.checked = true; });
    p.getAll('color').forEach(function (v) { var i = f.querySelector('input[name=color][value="' + CSS.escape(v) + '"]'); if (i) i.checked = true; });
    if (p.get('sort')) f.sort.value = p.get('sort');
    f.addEventListener('change', function () { apply(true); });
    f.addEventListener('reset', function () { setTimeout(function () { apply(true); }, 0); });
    apply(false);
  }

  /* ---------- Пошук ---------- */
  var sf = $('[data-search]');
  if (sf) {
    var out = $('[data-search-results]');
    var idx = null;
    var norm = function (s) { return String(s).toLowerCase().replace(/[’'ʼ`]/g, '').replace(/ё/g, 'е'); };
    var run = function (q) {
      var words = norm(q).split(/\s+/).filter(Boolean);
      if (!words.length) { out.innerHTML = ''; return; }
      var res = idx.filter(function (p) {
        var hay = norm([p.a, p.n.uk, p.n.ru, p.k].join(' '));
        return words.every(function (w) { return hay.indexOf(w) > -1; });
      }).sort(function (a, b) { return b.in - a.in; });
      out.innerHTML = res.length ? '<div class="grid">' + res.map(function (p) {
        var href = S.home + p.s + '/';
        var sale = p.o > p.p;
        return '<article class="card' + (p.in ? '' : ' is-out') + '"><a class="card-media" href="' + href + '" tabindex="-1"><img src="' + p.i + '" alt="" width="960" height="1200" loading="lazy"></a><div class="card-body"><h3 class="card-title"><a href="' + href + '">' + escH(p.n[S.lang]) + '</a></h3><p class="card-price"><span class="price' + (sale ? ' is-sale' : '') + '">' + fmt(p.p) + '</span>' + (sale ? '<s class="price-old">' + fmt(p.o) + '</s>' : '') + '</p></div></article>';
      }).join('') + '</div>' : '<p class="empty">' + escH(L.searchEmpty) + '</p>';
    };
    var q0 = new URLSearchParams(location.search).get('q') || '';
    sf.q.value = q0;
    fetch('/search.json').then(function (r) { return r.json(); }).then(function (j) { idx = j; run(sf.q.value); });
    var tm;
    sf.q.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(function () { if (idx) run(sf.q.value); history.replaceState(null, '', location.pathname + (sf.q.value ? '?q=' + encodeURIComponent(sf.q.value) : '')); }, 150); });
    sf.addEventListener('submit', function (e) { e.preventDefault(); if (idx) run(sf.q.value); });
  }

  /* ---------- Нова пошта: підказки міст і відділень (через CRM) ---------- */
  // Якщо CRM недоступна — поля працюють як звичайний текст, замовлення все одно приймається.
  function initAutocomplete(form) {
    if (!S.np) return;
    var cityBox = $('[data-ac=city]', form), whBox = $('[data-ac=warehouse]', form);
    var whList = null, whFor = '';
    function bind(box, load, onPick) {
      var inp = $('input[role=combobox]', box), ref = $('input[type=hidden]', box), ul = $('.ac-list', box);
      var items = [], active = -1, tm;
      function close() { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); active = -1; }
      function render(list) {
        items = list;
        if (!list.length) { close(); return; }
        ul.innerHTML = list.map(function (it, i) { return '<li role="option" id="' + ul.id + '-' + i + '" data-i="' + i + '">' + escH(it.label) + (it.sub ? '<small>' + escH(it.sub) + '</small>' : '') + '</li>'; }).join('');
        ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
      }
      function pick(i) {
        var it = items[i]; if (!it) return;
        inp.value = it.label; ref.value = it.ref; close();
        var f = inp.closest('.field'); f.classList.remove('is-err'); var er = $('.err', f); if (er) er.remove();
        if (onPick) onPick(it);
      }
      inp.addEventListener('input', function () {
        ref.value = '';
        clearTimeout(tm);
        tm = setTimeout(function () { load(inp.value.trim()).then(render).catch(close); }, 220);
      });
      inp.addEventListener('focus', function () { if (box === whBox && whFor) load(inp.value.trim()).then(render).catch(close); });
      inp.addEventListener('keydown', function (e) {
        if (ul.hidden) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          $$('li', ul).forEach(function (li, k) { li.classList.toggle('on', k === active); });
          inp.setAttribute('aria-activedescendant', ul.id + '-' + active);
        } else if (e.key === 'Enter' && active > -1) { e.preventDefault(); pick(active); }
        else if (e.key === 'Escape') close();
      });
      ul.addEventListener('mousedown', function (e) { var li = e.target.closest('li'); if (li) { e.preventDefault(); pick(+li.getAttribute('data-i')); } });
      inp.addEventListener('blur', function () { setTimeout(close, 150); });
    }
    var get = function (url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    bind(cityBox, function (q) {
      if (q.length < 2) return Promise.resolve([]);
      return get(S.np + '/cities?q=' + encodeURIComponent(q)).then(function (list) {
        return list.map(function (c) { return { ref: c.ref, label: c.name, sub: c.area ? c.area + (S.lang === 'ru' ? ' обл.' : ' обл.') : '' }; });
      });
    }, function (city) {
      whFor = city.ref; whList = null;
      var wi = $('input[role=combobox]', whBox); wi.value = ''; $('input[type=hidden]', whBox).value = ''; wi.focus();
    });
    bind(whBox, function (q) {
      if (!whFor) return Promise.resolve([]);
      return get(S.np + '/warehouses?cityRef=' + encodeURIComponent(whFor) + '&q=' + encodeURIComponent(q)).then(function (list) {
        return list.map(function (w) { return { ref: w.ref, label: w.name }; });
      });
    });
  }

  /* ---------- Оформлення ---------- */
  var co = $('[data-checkout]');
  function renderCheckout() {
    if (!co) return;
    var items = load();
    var list = $('[data-co-list]');
    list.innerHTML = items.length ? itemsHtml(items, true) : '<p class="empty">' + escH(L.cartEmpty) + ' <a href="' + S.home + 'katalog/">' + escH(L.all) + '</a></p>';
    $('[data-co-total]').textContent = fmt(total(items));
    $('button[type=submit]', co).disabled = !items.length;
  }
  if (co) {
    renderCheckout();
    if (load().length) track('begin_checkout', { value: total(load()), currency: 'UAH' });
    var cf = $('[data-co-form]');
    initAutocomplete(cf);
    cf.addEventListener('submit', function (e) {
      e.preventDefault();
      var items = load();
      if (!items.length || !validate(cf)) return;
      var btn = $('button[type=submit]', cf), label = btn.textContent;
      btn.disabled = true; btn.textContent = L.sending;
      var sum = total(items);
      sendOrder({ name: cf.name.value.trim(), phone: normPhone(cf.phone.value), city: cf.city.value.trim(), warehouse: cf.warehouse.value.trim(), city_ref: cf.city_ref.value, warehouse_ref: cf.warehouse_ref.value,
        comment: cf.comment.value.trim(), payment: 'cod', website: cf.website.value, items: payloadItems(items), lang: S.lang, page: location.href })
        .then(function () {
          track('purchase', { value: sum, currency: 'UAH' });
          save([]);
          co.hidden = true;
          $('[data-thanks]').hidden = false;
          window.scrollTo(0, 0);
        })
        .catch(function () { btn.disabled = false; btn.textContent = label; toast(L.orderError); });
    });
  }
})();
