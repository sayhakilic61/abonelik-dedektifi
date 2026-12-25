'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../src/engine.js');

const day = (s) => D.parseDate(s);
const run = (csv, o) => { const s = D.readStatement(csv, o); return { ...s, ...D.analyze(s.tx, s.refunds) }; };
const csv = (rows) => 'Tarih;Açıklama;Tutar\n' + rows.map((r) => r.join(';')).join('\n');
const monthly = (name, amounts, d = '05', from = 1) => amounts.map((a, i) => [`${d}.${String(from + i).padStart(2, '0')}.2026`, name, String(a).replace('.', ',')]);

test('tutar biçimleri', () => {
  const cases = { '1.234,56': 1234.56, '1,234.56': 1234.56, '-89,99 TL': -89.99, '₺1.250': 1250, '12,5': 12.5, '1234.56': 1234.56, '(45,00)': -45, '45,00-': -45, '1.234.567,89': 1234567.89, '0,500': 0.5, 'abc': null, '': null, '1.2.3': null };
  for (const [k, v] of Object.entries(cases)) assert.equal(D.parseAmount(k), v, k);
});

test('tarih biçimleri ve geçersiz tarihler', () => {
  assert.equal(day('05.03.2026'), Date.UTC(2026, 2, 5));
  assert.equal(day('2026-03-05'), Date.UTC(2026, 2, 5));
  assert.equal(day('5/3/26 14:22'), Date.UTC(2026, 2, 5));
  assert.equal(day('31.02.2026'), null);
  assert.equal(day('merhaba'), null);
});

test('ay önce yazılmış (ABD) tarihler dosyanın tamamından anlaşılır', () => {
  const r = D.readStatement('Date,Description,Amount\n03/05/2026,X STORE,-10.00\n03/25/2026,Y STORE,-10.00');
  assert.equal(r.tx[0].t, Date.UTC(2026, 2, 5));
});

test('banka üst bilgisi, tırnak ve ayırıcı', () => {
  const r = D.readStatement('Hesap Sahibi;ORNEK\nDönem;2026\n\nİşlem Tarihi;Açıklama;Tutar;Bakiye\n05.01.2026;"MARKET; ""ŞUBE""";-1.250,00;500,00\n06.01.2026;FIRIN;-20,00;480,00');
  assert.equal(r.tx.length, 2);
  assert.equal(r.tx[0].desc, 'MARKET; "ŞUBE"');
  assert.equal(r.tx[0].amount, 1250);
});

test('borç/alacak sütunları', () => {
  const r = D.readStatement('Tarih;Açıklama;Borç;Alacak\n05.01.2026;KIRA;9.000,00;\n06.01.2026;MAAS;;50.000,00');
  assert.deepEqual([r.tx.length, r.refunds.length], [1, 1]);
});

test('işaret yönü: hesap ekstresi eksi, kart ekstresi artı', () => {
  assert.equal(D.readStatement(csv([['01.01.2026', 'A', '-5'], ['02.01.2026', 'B', '-5'], ['03.01.2026', 'MAAS', '900']])).sign, 'minus');
  assert.equal(D.readStatement(csv([['01.01.2026', 'A', '5'], ['02.01.2026', 'B', '5'], ['03.01.2026', 'IADE', '-5']])).sign, 'plus');
});

test('başlıksız dosya içerikten tanınır', () => {
  assert.equal(D.readStatement('05.01.2026;KAHVECI NO1;45,00;1000,00\n06.01.2026;FIRIN KOSE;20,00;980,00').tx[0].amount, 45);
});

test('zam bulunur, yıllık tutar son fiyattan hesaplanır', () => {
  const r = run(csv(monthly('FILMKUTUSU.COM', [99.99, 99.99, 99.99, 149.99, 149.99])));
  assert.equal(r.recurring.length, 1);
  const s = r.recurring[0];
  assert.equal(s.kind, 'subscription');
  assert.equal(s.change.t, Date.UTC(2026, 3, 5));
  assert.ok(Math.abs(s.change.pct - 50) < 0.1);
  assert.ok(Math.abs(s.yearly - 149.99 * 12) < 0.01);
});

test('değişken tutar fatura sayılır', () => {
  assert.equal(run(csv(monthly('ELEKTRIK DAGITIM', [410, 520, 365, 610, 455]))).recurring[0].kind, 'bill');
});

test('düzensiz market alışverişi abonelik değildir', () => {
  const r = run(csv([['02.01.2026', 'MAHALLE MARKET', '120'], ['05.01.2026', 'MAHALLE MARKET', '340'], ['19.01.2026', 'MAHALLE MARKET', '88'], ['22.01.2026', 'MAHALLE MARKET', '510'], ['14.02.2026', 'MAHALLE MARKET', '75']]));
  assert.equal(r.recurring.length, 0);
});

test('aynı işyerinde iki ayrı abonelik ayrılır', () => {
  assert.equal(run(csv([...monthly('ELMA HIZMET', [40, 40, 40, 40]), ...monthly('ELMA HIZMET', [130, 130, 130, 130])])).recurring.length, 2);
});

test('biten abonelik toplama girmez', () => {
  const r = run(csv([...monthly('ESKI DERGI', [50, 50, 50]), ['20.07.2026', 'FIRIN', '10']]));
  assert.equal(r.recurring[0].active, false);
  assert.equal(r.totals.yearlySubs, 0);
});

test('taksit abonelik sayılmaz, kalan borç hesaplanır', () => {
  const r = run(csv([1, 2, 3].map((n) => [`10.0${n}.2026`, `TEKNO MAGAZA ${n}/6 TAKSIT`, '500'])));
  assert.equal(r.recurring.length, 0);
  assert.deepEqual([r.installments[0].left, r.installments[0].remaining], [3, 1500]);
});

test('çift çekim bulunur; iadesi gelmişse bildirilmez; toplu taşıma elenir', () => {
  const dup = [['10.01.2026', 'KITAPCI', '250'], ['10.01.2026', 'KITAPCI', '250'], ['12.01.2026', 'FIRIN', '12']];
  assert.equal(run(csv(dup)).duplicates.length, 1);
  assert.equal(run(csv([...dup, ['14.01.2026', 'KITAPCI', '-250']])).duplicates.length, 0);
  assert.equal(run(csv(Array.from({ length: 12 }, () => ['10.01.2026', 'SEHIR KART', '27']))).duplicates.length, 0);
});

test('ay sonu taşması: 31 Ocak + 1 ay = 28 Şubat', () => {
  assert.equal(D.nextDate(Date.UTC(2026, 0, 31), 'monthly'), Date.UTC(2026, 1, 28));
});

test('kart numarası maskelenir', () => {
  const out = D.maskNumbers('POS 4111 1111 1111 1111 MARKET');
  assert.ok(!out.includes('4111 1111') && out.includes('•••• 1111'));
});

test('takvim: enjeksiyon kaçışlanır, satırlar 75 baytı aşmaz', () => {
  const ics = D.toICS([{ name: 'KÖTÜ\r\nEND:VCALENDAR;, ' + 'Ş'.repeat(80), amount: 10, period: 'monthly', next: Date.UTC(2026, 0, 5) }], 0, Date.UTC(2026, 5, 1));
  assert.equal(ics.split('\r\n').filter((l) => l === 'END:VCALENDAR').length, 1);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260605'));
});

test('windows-1254 çözülür, Excel ve PDF anlaşılır hata verir', () => {
  assert.equal(D.decode(Uint8Array.from([0xde, 0xfd, 0xf0]).buffer), 'Şığ');
  assert.throws(() => D.decode(Uint8Array.from([0x50, 0x4b, 3, 4]).buffer), /Excel/);
  assert.throws(() => D.decode(Uint8Array.from([0x25, 0x50, 0x44]).buffer), /PDF/);
});

test('bozuk girdi çökertmez, 50 bin satır makul sürede biter', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 300; i++) {
    const s = Array.from({ length: 200 }, () => ';,"\n\t.-0123456789aŞ/'[Math.floor(rnd() * 20)]).join('');
    try { run(s); } catch (e) { assert.match(e.message, /sütunları bulunamadı/); }
  }
  const rows = Array.from({ length: 50000 }, (_, i) => [`${String(1 + i % 28).padStart(2, '0')}.${String(1 + i % 12).padStart(2, '0')}.2026`, 'ISYERI ' + 'abcdefghij'[i % 10] + 'abcdefghij'[(i >> 4) % 10], String(1 + i % 977)]);
  const t = process.hrtime.bigint(); run(csv(rows));
  assert.ok(Number(process.hrtime.bigint() - t) / 1e9 < 10);
});

test('sentetik doğruluk: 200 rastgele ekstre', () => {
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const names = 'ALFA BETA GAMA DELTA EPSILON ZETA TETA KAPA LAMBDA OMEGA'.split(' ');
  let tp = 0, fp = 0, fn = 0;
  for (let k = 0; k < 200; k++) {
    const rows = [], truth = new Set();
    names.slice(0, 5).forEach((n) => { // gün kayması ve olası zam içeren gerçek abonelikler
      truth.add(n + ' AKIS'); const base = 40 + rnd() * 400, d = 3 + Math.floor(rnd() * 20), hike = rnd() < 0.4 ? 3 + Math.floor(rnd() * 5) : 99;
      for (let m = 0; m < 9; m++) rows.push([`${String(d + Math.floor(rnd() * 3)).padStart(2, '0')}.0${m + 1}.2026`, n + ' AKIS', (base * (m >= hike ? 1.3 : 1)).toFixed(2).replace('.', ',')]);
    });
    names.slice(5).forEach((n) => { // rastgele alışveriş
      for (let i = 0, c = 4 + Math.floor(rnd() * 20); i < c; i++) rows.push([`${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}.0${1 + Math.floor(rnd() * 9)}.2026`, n + ' MAGAZA', (10 + rnd() * 900).toFixed(2).replace('.', ',')]);
    });
    const found = new Set(run(csv(rows)).recurring.filter((r) => r.active).map((r) => r.name));
    for (const n of truth) found.has(n) ? tp++ : fn++;
    for (const n of found) if (!truth.has(n)) fp++;
  }
  const precision = tp / (tp + fp), recall = tp / (tp + fn);
  console.log(`kesinlik=${precision.toFixed(3)} duyarlilik=${recall.toFixed(3)} (tp=${tp} fp=${fp} fn=${fn})`);
  assert.ok(precision > 0.95 && recall > 0.95);
});

test('güvenlik: dış kaynak yok, HTML enjeksiyon kapısı yok', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = ['engine.js', 'app.js'].map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8')).join('\n');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(src|href)="https?:[^"]+\.(js|css)/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage/);
});

test('örnek ekstre arayüzdeki hikâyeyi üretir', () => {
  const r = run(fs.readFileSync(path.join(__dirname, '..', 'ornek', 'ornek-ekstre.csv'), 'utf8'));
  assert.ok(r.recurring.filter((x) => x.kind === 'subscription' && x.active).length >= 5);
  assert.ok(r.recurring.some((x) => x.change) && r.recurring.some((x) => !x.active));
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.installments.length, 1);
});
