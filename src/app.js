/* Arayüz. Ekstreden gelen her metin textContent ile basılır; HTML olarak yorumlanmaz. */
(function () {
  'use strict';
  const D = window.Dedektif, $ = (id) => document.getElementById(id);
  const money = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const date = (t, o) => new Date(t).toLocaleDateString('tr-TR', { timeZone: 'UTC', ...(o || { day: 'numeric', month: 'long' }) });
  const PER = { weekly: 'haftada', monthly: 'ayda', quarterly: '3 ayda', yearly: 'yılda' };
  const SVG = 'http://www.w3.org/2000/svg';
  let text = null, sign = null, result = null;
  const off = new Set();

  function el(tag, cls, txt, kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined && txt !== null) e.textContent = txt;
    (kids || []).forEach((k) => k && e.appendChild(k));
    return e;
  }

  // Kanıt şeridi: x = zaman, y = tutar. Zam, noktaların basamak atlaması olarak görünür.
  function strip(r) {
    const W = 260, H = 34, s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.setAttribute('class', 'strip'); s.setAttribute('role', 'img'); s.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    s.setAttribute('aria-label', `${r.count} çekim`);
    const span = Math.max(1, result.end - result.start), a = r.points.map((p) => p.amount), lo = Math.min(...a), hi = Math.max(...a);
    const x = (t) => 6 + (t - result.start) / span * (W - 12), y = (v) => hi / lo < 1.02 ? H / 2 : H - 7 - (v - lo) / (hi - lo) * (H - 14);
    const pts = r.points.map((p) => [x(p.t), y(p.amount)]);
    const line = document.createElementNS(SVG, 'path');
    line.setAttribute('d', pts.map((p, i) => i ? `H${p[0].toFixed(1)}V${p[1].toFixed(1)}` : `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(''));
    s.appendChild(line);
    pts.forEach((p, i) => {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('cx', p[0].toFixed(1)); c.setAttribute('cy', p[1].toFixed(1)); c.setAttribute('r', '3.4');
      if (i && r.kind === 'subscription' && a[i] / a[i - 1] > 1.03) c.setAttribute('class', 'hike');
      const t = document.createElementNS(SVG, 'title'); t.textContent = `${date(r.points[i].t)}: ${money(a[i])}`; c.appendChild(t);
      s.appendChild(c);
    });
    return s;
  }

  function row(r, i, checkable) {
    const li = el('li', 'row');
    const head = el('div', 'row-head');
    if (checkable) {
      const id = 'sub-' + i, box = el('input');
      box.type = 'checkbox'; box.id = id; box.checked = !off.has(i);
      box.addEventListener('change', () => { box.checked ? off.delete(i) : off.add(i); li.classList.toggle('cut', !box.checked); receipt(); });
      const lab = el('label', 'name', r.name); lab.htmlFor = id;
      head.append(box, lab);
    } else head.append(el('span', 'name', r.name));
    head.append(el('span', 'amt', `${PER[r.period]} ${r.kind === 'bill' ? '~' : ''}${money(r.amount)}`));
    li.append(head, strip(r));
    const info = [r.kind === 'bill' ? 'Tutarı değişen fatura' : null, r.active ? `sıradaki ${date(r.next)}` : `son çekim ${date(r.points[r.count - 1].t, { day: 'numeric', month: 'long', year: 'numeric' })}`, `eşleşme %${r.confidence}`];
    li.append(el('p', 'meta', info.filter(Boolean).join(', ')));
    return li;
  }

  function receipt() {
    const subs = result.recurring.map((r, i) => ({ r, i })).filter(({ r }) => r.active && r.kind === 'subscription');
    const kept = subs.filter(({ i }) => !off.has(i)), year = kept.reduce((a, { r }) => a + r.yearly, 0);
    const saved = subs.reduce((a, { r }) => a + r.yearly, 0) - year;
    $('r-lines').replaceChildren(...subs.map(({ r, i }) => el('li', off.has(i) ? 'cut' : '', null, [el('span', '', r.name), el('span', '', money(r.yearly))])));
    $('r-range').textContent = `${date(result.start, { day: 'numeric', month: 'short', year: 'numeric' })} – ${date(result.end, { day: 'numeric', month: 'short', year: 'numeric' })}, yıllık tutarlar`;
    $('r-month').textContent = money(year / 12);
    $('r-year').textContent = money(year);
    $('r-cut').textContent = saved > 0 ? `İptal edersen yılda ${money(saved)} cebinde kalır.` : '';
    $('ics').disabled = !kept.length;
  }

  function render() {
    const alerts = [];
    result.duplicates.forEach((d) => alerts.push(el('li', 'dup', null, [
      el('strong', '', `${d.name}: ${money(d.amount)} iki kez çekilmiş olabilir`),
      el('p', '', d.t1 === d.t2 ? `İkisi de ${date(d.t1)} tarihinde. Fişini kontrol et; tek alışverişse bankana itiraz edebilirsin.` : `${date(d.t1)} ve ${date(d.t2)}. Fişini kontrol et; tek alışverişse bankana itiraz edebilirsin.`)])));
    result.recurring.filter((r) => r.active && r.change && r.change.pct > 0).sort((a, b) => b.change.pct - a.change.pct).forEach((r) => alerts.push(el('li', 'up', null, [
      el('strong', '', `${r.name}: %${Math.round(r.change.pct)} zamlanmış`),
      el('p', '', `${date(r.change.t)} itibarıyla ${money(r.change.from)} yerine ${money(r.change.to)}. Yıllık farkı ${money((r.change.to - r.change.from) * r.yearly / r.amount)}.`)])));
    $('alerts').replaceChildren(...(alerts.length ? alerts : [el('li', '', 'Zam ya da çift çekim izi yok.')]));
    const all = result.recurring.map((r, i) => [r, i]);
    const live = all.filter(([r]) => r.active), ended = all.filter(([r]) => !r.active);
    $('subs').replaceChildren(...(live.length ? live.map(([r, i]) => row(r, i, r.kind === 'subscription')) : [el('li', 'row', 'Düzenli tekrar eden çekim bulunamadı. En az 3 aylık ekstre daha iyi sonuç verir.')]));
    $('ended').replaceChildren(...ended.map(([r, i]) => row(r, i, false)));
    $('s-ended').hidden = !ended.length;
    $('inst').replaceChildren(...result.installments.map((p) => el('li', '', `${p.name}: ${p.no}/${p.of} ödendi, kalan ${money(p.remaining)}`)));
    $('s-inst').hidden = !result.installments.length;
    receipt();
    $('out').hidden = false;
  }

  function investigate() {
    try {
      const s = D.readStatement(text, sign ? { sign } : {});
      if (!s.tx.length) throw new Error('Dosyada okunabilen harcama yok.');
      off.clear(); sign = s.sign; result = D.analyze(s.tx, s.refunds);
      render();
      $('msg').className = 'msg'; $('msg').textContent = `${s.tx.length} harcama incelendi.`;
      $('foot').textContent = `${s.skipped ? s.skipped + ' satır okunamadığı için atlandı. ' : ''}Sonuçlar tahmindir; iptal ya da itirazdan önce ekstrenle karşılaştır.`;
    } catch (e) {
      $('out').hidden = true;
      $('msg').className = 'msg err'; $('msg').textContent = e.message;
    }
  }

  async function load(file) {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Dosya 10 MB sınırını aşıyor.');
      text = D.decode(await file.arrayBuffer()); sign = null; investigate();
    } catch (e) { $('out').hidden = true; $('msg').className = 'msg err'; $('msg').textContent = e.message; }
  }

  // Örnek ekstre: tamamen uydurma işyerleri. ornek/ornek-ekstre.csv ile aynı üreteç.
  function sample() {
    const L = ['Tarih;Açıklama;Tutar'], add = (d, m, n, a) => L.push(`${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.2026;${n};${a.toFixed(2).replace('.', ',')}`);
    for (let m = 1; m <= 9; m++) {
      add(4, m, 'FILMKUTUSU.COM ISTANBUL', m < 5 ? 149.99 : 229.99);
      add(7, m, 'NOTABULUT PREMIUM', m < 7 ? 59.99 : 74.99);
      add(12, m, 'SPORHANE UYELIK', 890);
      add(15, m, 'DEPOLA BULUT 200GB', 39.99);
      add(18, m, 'MIRILDA MOBIL UYGULAMA', 119.99);
      add(21, m, 'SEHIR ELEKTRIK FATURA', [612, 588, 540, 431, 377, 402, 655, 701, 498][m - 1]);
      if (m < 5) add(23, m, 'DIL KURSUM ONLINE', 199);
      if (m > 5) add(9, m, `TEKNO CARSI ${m - 5}/6 TAKSIT`, 1450);
    }
    // Düzensiz alışveriş: dedektif bunları abonelik sanmamalı
    let seed = 11; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    [['MAHALLE MARKET', 26], ['KOSE FIRIN', 17], ['SEMT ECZANE', 5], ['LOKANTA 34', 11]].forEach(([n, c]) => {
      for (let i = 0; i < c; i++) add(1 + rnd(28), 1 + rnd(9), n, 45 + rnd(80000) / 100);
    });
    add(16, 8, 'KIRTASIYE DUNYASI', 384.5); add(16, 8, 'KIRTASIYE DUNYASI', 384.5);
    return L.join('\n');
  }

  $('file').addEventListener('change', (e) => { load(e.target.files[0]); e.target.value = ''; });
  $('demo').addEventListener('click', () => { text = sample(); sign = null; investigate(); });
  $('flip').addEventListener('click', () => { sign = sign === 'minus' ? 'plus' : 'minus'; investigate(); });
  $('ics').addEventListener('click', () => {
    const items = result.recurring.filter((r, i) => r.active && r.kind === 'subscription' && !off.has(i));
    const now = Date.now(), url = URL.createObjectURL(new Blob([D.toICS(items, now, now - now % D.DAY)], { type: 'text/calendar' }));
    const a = el('a'); a.href = url; a.download = 'abonelik-yenilemeleri.ics'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const drop = $('drop');
  ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
  window.addEventListener('dragover', () => drop.classList.add('over'));
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  window.addEventListener('drop', (e) => { drop.classList.remove('over'); load(e.dataTransfer.files[0]); });
  window.__ornek = sample;
})();
