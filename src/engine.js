/*
 * Abonelik Dedektifi - analiz motoru
 * Saf fonksiyonlar: DOM yok, ağ yok, bağımlılık yok. Tarayıcıda ve Node'da aynı dosya çalışır.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Dedektif = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400000;
  const MAX_ROWS = 50000;

  // ---------- metin ----------
  const TR = { 'ı': 'i', 'İ': 'i', 'ş': 's', 'Ş': 's', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
  const fold = (s) => String(s).replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => TR[c]).toLowerCase();

  // Açıklamada kart/hesap numarası geçerse ekranda ve takvimde maskelenir.
  const maskNumbers = (s) => String(s).replace(/\d(?:[ -]?\d){11,25}/g, (m) => '•••• ' + m.replace(/\D/g, '').slice(-4));

  // ---------- CSV ----------
  function parseCSV(text, delim) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
        } else cell += c;
      } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
      else if (c === delim) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n') {
        row.push(cell.trim()); cell = '';
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (rows.length >= MAX_ROWS) return rows;
      } else if (c !== '\r') cell += c;
    }
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function detectDelimiter(text) {
    const head = text.split('\n').slice(0, 40).join('\n');
    let best = ';', bestScore = -1;
    for (const d of [';', '\t', ',', '|']) {
      const counts = new Map();
      for (const r of parseCSV(head, d)) if (r.length >= 3) counts.set(r.length, (counts.get(r.length) || 0) + 1);
      const score = Math.max(0, ...counts.values()); // aynı sütun sayısına sahip satır adedi
      if (score > bestScore) { best = d; bestScore = score; }
    }
    return best;
  }

  // ---------- tarih ve tutar ----------
  function parseDate(raw, monthFirst) {
    const s = String(raw).trim();
    let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T ].*)?$/.exec(s);
    let y, mo, d;
    if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else {
      m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?:[T ].*)?$/.exec(s);
      if (!m) return null;
      [d, mo, y] = monthFirst ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]];
      if (y < 100) y += 2000;
    }
    const t = Date.UTC(y, mo - 1, d), dt = new Date(t);
    return dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? t : null;
  }

  function parseAmount(raw) {
    let s = String(raw).replace(/[\s\u00a0]/g, '').replace(/(TRY|TL|₺|USD|EUR|\$|€)/gi, '').replace(/[−–]/g, '-');
    if (!s) return null;
    let sign = 1;
    if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
    if (s.endsWith('-')) { sign = -1; s = s.slice(0, -1); }
    if (s[0] === '-') { sign = -1; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const dot = s.lastIndexOf('.'), com = s.lastIndexOf(',');
    if (dot >= 0 && com >= 0) {
      const dec = dot > com ? '.' : ',';
      s = s.split(dec === '.' ? ',' : '.').join('').replace(',', '.');
    } else if (dot >= 0 || com >= 0) {
      const sep = dot >= 0 ? '.' : ',', parts = s.split(sep);
      // 1.234 ya da 1.234.567 -> binlik ayırıcı; 12,5 ya da 1234.56 -> ondalık
      const thousands = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3 && parts[0] !== '0';
      if (parts.length > 2 && !thousands) return null;
      s = thousands ? parts.join('') : parts.join('.');
    }
    const n = Number(s);
    return Number.isFinite(n) ? sign * n : null;
  }

  // ---------- sütunları tanı ----------
  function findColumns(rows) {
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const h = rows[i].map(fold), c = { header: i };
      const pick = (re, not) => h.findIndex((x) => re.test(x) && !(not && not.test(x)));
      c.date = pick(/tarih|date/);
      c.debit = pick(/borc|debit|cikan|withdraw/);
      c.credit = pick(/alacak|credit|giren|deposit/, /card|kart/);
      c.amount = pick(/tutar|amount|miktar/, /bakiye|balance/);
      c.desc = pick(/aciklama|description|merchant|isyeri|uye is|detay|islem/, /tarih|date|tutar|amount|no\b|tipi|type/);
      if (c.date >= 0 && c.desc >= 0 && (c.amount >= 0 || c.debit >= 0)) return c;
    }
    // Başlık yoksa içerikten tahmin et
    const sample = rows.slice(0, 60), width = Math.max(0, ...sample.map((r) => r.length));
    let date = -1, amount = -1, desc = -1, bd = 0, ba = 0, bl = 0;
    for (let k = 0; k < width; k++) {
      const v = sample.map((r) => r[k] || '');
      const nd = v.filter((x) => parseDate(x) !== null).length;
      const na = v.filter((x) => parseDate(x) === null && parseAmount(x) !== null).length;
      const nl = v.reduce((a, x) => a + (/[a-zçğıöşü]{2}/i.test(x) ? x.length : 0), 0);
      if (nd > bd) { bd = nd; date = k; }
      if (na > ba) { ba = na; amount = k; } // eşitlikte ilk sütun: bakiye genelde sondadır
      if (nl > bl) { bl = nl; desc = k; }
    }
    return date >= 0 && amount >= 0 && desc >= 0 ? { header: -1, date, amount, desc, debit: -1, credit: -1 } : null;
  }

  /** CSV metni -> { tx:[{t,desc,amount}], refunds, skipped, sign } ; amount her zaman pozitif harcamadır */
  function readStatement(text, opts) {
    opts = opts || {};
    text = String(text).replace(/^\uFEFF/, '');
    const rows = parseCSV(text, detectDelimiter(text));
    const col = findColumns(rows);
    if (!col) throw new Error('Tarih, açıklama ve tutar sütunları bulunamadı.');
    const body = rows.slice(col.header + 1);
    const monthFirst = body.some((r) => { const m = /^(\d{1,2})[-./](\d{1,2})[-./]\d{2,4}/.exec(r[col.date] || ''); return m && +m[2] > 12; });
    const raw = [];
    let skipped = 0;
    for (const r of body) {
      const t = parseDate(r[col.date] || '', monthFirst), desc = (r[col.desc] || '').replace(/\s+/g, ' ').slice(0, 200);
      let a = null, fixedSign = false;
      if (col.debit >= 0) {
        const b = parseAmount(r[col.debit] || ''), cr = col.credit >= 0 ? parseAmount(r[col.credit] || '') : null;
        if (b) { a = Math.abs(b); fixedSign = true; } else if (cr) { a = -Math.abs(cr); fixedSign = true; }
      }
      if (a === null && col.amount >= 0) a = parseAmount(r[col.amount] || '');
      if (t === null || !a || !desc) { skipped++; continue; }
      raw.push({ t, desc, a, fixedSign });
    }
    // Hesap ekstresinde harcama eksi, kart ekstresinde artıdır: çoğunluk hangi işaretteyse harcama odur.
    const free = raw.filter((x) => !x.fixedSign);
    const neg = free.filter((x) => x.a < 0).length;
    const sign = opts.sign || (neg > free.length - neg ? 'minus' : 'plus');
    const tx = [], refunds = [];
    for (const x of raw) {
      const v = x.fixedSign || sign === 'plus' ? x.a : -x.a;
      (v > 0 ? tx : refunds).push({ t: x.t, desc: x.desc, amount: Math.abs(v) });
    }
    const byDate = (a, b) => a.t - b.t;
    return { tx: tx.sort(byDate), refunds: refunds.sort(byDate), skipped, sign };
  }

  // ---------- işyeri adı ----------
  const NOISE = new Set(('pos sanal alisveris harcama odeme odemesi otomatik talimat talimati islem islemi kart karti kredi banka taksit tk ' +
    'istanbul ankara izmir bursa antalya tr tur turkiye turkey www com net org http https as ltd sti san tic ve ref no provizyon ' +
    'internet mobil web bill recurring subscription abonelik aboneligi ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik').split(' '));

  function merchantKey(desc) {
    const words = fold(desc).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !NOISE.has(w) && !/\d{3,}/.test(w) && !/^\d+$/.test(w));
    return words.slice(0, 2).join(' ') || fold(desc).trim();
  }

  function merchantName(list) {
    const key = merchantKey(list[list.length - 1].desc).split(' ');
    const words = maskNumbers(list[list.length - 1].desc).split(/[\s*/_.]+/);
    const nice = key.map((k) => words.find((w) => fold(w).replace(/[^a-z0-9]/g, '') === k) || k);
    return nice.join(' ').toLocaleUpperCase('tr-TR');
  }

  const installment = (desc) => {
    const f = fold(desc);
    if (!/taksit|\btk\b|installment/.test(f)) return null;
    const m = /(\d{1,2})\s*[/.]\s*(\d{1,2})/.exec(f);
    return m && +m[1] >= 1 && +m[1] <= +m[2] && +m[2] >= 2 && +m[2] <= 36 ? { no: +m[1], of: +m[2] } : null;
  };

  // ---------- periyot ----------
  const PERIODS = [
    { id: 'weekly', days: 7, tol: 1, min: 5, perYear: 365.25 / 7 },
    { id: 'monthly', days: 30.44, tol: 5, min: 3, perYear: 12 },
    { id: 'quarterly', days: 91.3, tol: 9, min: 3, perYear: 4 },
    { id: 'yearly', days: 365.25, tol: 12, min: 2, perYear: 1 }
  ];
  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  function findPeriod(list) {
    if (list.length < 2) return null;
    const gaps = list.slice(1).map((x, i) => (x.t - list[i].t) / DAY), mid = median(gaps);
    for (const p of PERIODS) {
      if (list.length < p.min || Math.abs(mid - p.days) > p.tol) continue;
      const ok = gaps.filter((g) => Math.abs(g - p.days) <= p.tol).length;
      const skipped = gaps.filter((g) => Math.abs(g - 2 * p.days) <= p.tol * 1.5).length;
      const regularity = (ok + skipped * 0.5) / gaps.length;
      if (regularity >= 0.75) return { p, regularity };
    }
    return null;
  }

  // Sabit mi (abonelik), değişken mi (fatura)?
  function amountShape(list) {
    const ratios = list.slice(1).map((x, i) => x.amount / list[i].amount);
    const jumps = ratios.filter((r) => Math.abs(r - 1) > 0.02).length;
    const drift = ratios.every((r) => Math.abs(r - 1) <= 0.06); // döviz kuru oynaması
    const fewSteps = jumps <= Math.max(1, Math.floor(ratios.length * 0.34)) && ratios.every((r) => r > 0.4 && r < 2.6);
    return drift || fewSteps ? 'fixed' : 'variable';
  }

  function addMonths(t, n) {
    const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(d.getUTCDate(), last));
  }
  const nextDate = (t, id) => id === 'weekly' ? t + 7 * DAY : addMonths(t, id === 'monthly' ? 1 : id === 'quarterly' ? 3 : 12);

  function clusterByAmount(list) {
    const s = [...list].sort((a, b) => a.amount - b.amount), out = [[]];
    s.forEach((x, i) => {
      if (i && x.amount / s[i - 1].amount > 1.06) out.push([]);
      out[out.length - 1].push(x);
    });
    return out.map((c) => c.sort((a, b) => a.t - b.t));
  }

  // ---------- çift çekim ----------
  function findDuplicates(list, refunds) {
    const pairs = [], keep = [];
    for (const x of list) {
      const prev = [...keep].reverse().find((k) => x.t - k.t <= DAY && Math.abs(k.amount - x.amount) < 0.005);
      if (prev) pairs.push({ first: prev, second: x }); else keep.push(x);
    }
    // Aynı yerde sık sık aynı tutar (toplu taşıma, kahve) çift çekim değildir.
    if (pairs.length > 2) return { keep: list, pairs: [] };
    const key = list.length ? merchantKey(list[0].desc) : '';
    const open = pairs.filter((p) => !refunds.some((r) => merchantKey(r.desc) === key && Math.abs(r.amount - p.second.amount) < 0.005 && r.t >= p.second.t && r.t - p.second.t <= 30 * DAY));
    return { keep, pairs: open };
  }

  // ---------- ana analiz ----------
  function analyze(tx, refunds) {
    refunds = refunds || [];
    const end = tx.reduce((m, x) => Math.max(m, x.t), -Infinity), start = tx.reduce((m, x) => Math.min(m, x.t), Infinity);
    const groups = new Map(), plans = new Map();
    for (const x of tx) {
      const inst = installment(x.desc), key = merchantKey(x.desc);
      if (inst) {
        const k = key + '|' + inst.of + '|' + Math.round(x.amount);
        const cur = plans.get(k);
        if (!cur || inst.no > cur.no) plans.set(k, { name: merchantName([x]), amount: x.amount, no: inst.no, of: inst.of, t: x.t });
        continue;
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    }

    const recurring = [], duplicates = [];
    for (const list of groups.values()) {
      const { keep, pairs } = findDuplicates(list, refunds);
      for (const p of pairs) duplicates.push({ name: merchantName([p.second]), amount: p.second.amount, t1: p.first.t, t2: p.second.t });

      const series = [];
      const whole = findPeriod(keep);
      if (whole && !(whole.p.id === 'weekly' && amountShape(keep) === 'variable')) series.push({ list: keep, ...whole });
      else for (const c of clusterByAmount(keep)) {
        const f = findPeriod(c);
        if (f && amountShape(c) === 'fixed') series.push({ list: c, ...f });
      }
      for (const s of series) {
        const shape = amountShape(s.list);
        if (s.p.id === 'yearly' && shape === 'variable') continue;
        const first = s.list[0], last = s.list[s.list.length - 1];
        const next = nextDate(last.t, s.p.id);
        const active = end - last.t <= (s.p.days * 1.35 + 3) * DAY;
        let change = null;
        if (shape === 'fixed' && Math.abs(last.amount / first.amount - 1) > 0.03) {
          const at = s.list.find((x, i) => i && Math.abs(x.amount / s.list[i - 1].amount - 1) > 0.02);
          change = { from: first.amount, to: last.amount, pct: (last.amount / first.amount - 1) * 100, t: (at || last).t };
        }
        const typical = shape === 'fixed' ? last.amount : s.list.reduce((a, x) => a + x.amount, 0) / s.list.length;
        const evidence = Math.min(1, s.list.length / (s.p.min + 3));
        recurring.push({
          name: merchantName(s.list), sample: maskNumbers(last.desc), kind: shape === 'fixed' ? 'subscription' : 'bill',
          period: s.p.id, amount: typical, yearly: typical * s.p.perYear, count: s.list.length, active, next, change,
          confidence: Math.round((0.65 * s.regularity + 0.35 * evidence) * 100), points: s.list.map((x) => ({ t: x.t, amount: x.amount }))
        });
      }
    }
    recurring.sort((a, b) => b.active - a.active || b.yearly - a.yearly);
    duplicates.sort((a, b) => b.t2 - a.t2);
    const live = recurring.filter((r) => r.active), subs = live.filter((r) => r.kind === 'subscription');
    const sum = (l) => l.reduce((a, r) => a + r.yearly, 0);
    return {
      start, end, count: tx.length, recurring, duplicates,
      installments: [...plans.values()].map((p) => ({ ...p, left: p.of - p.no, remaining: (p.of - p.no) * p.amount })).filter((p) => p.left > 0 && end - p.t <= 45 * DAY),
      totals: { yearlySubs: sum(subs), monthlySubs: sum(subs) / 12, yearlyBills: sum(live.filter((r) => r.kind === 'bill')) }
    };
  }

  // ---------- takvim (.ics) ----------
  const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const icsDate = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
  function icsFold(line) { // RFC 5545: satır en fazla 75 bayt
    const enc = new TextEncoder();
    let out = '', n = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (n + b > 74) { out += '\r\n '; n = 1; }
      out += ch; n += b;
    }
    return out;
  }
  const RRULE = { weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY' };

  function toICS(items, now, today) {
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//sayhakilic61//Abonelik Dedektifi//TR', 'CALSCALE:GREGORIAN'];
    const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    items.forEach((r, i) => {
      let t = r.next;
      for (let k = 0; today && t < today && k < 600; k++) t = nextDate(t, r.period);
      L.push('BEGIN:VEVENT', `UID:abonelik-${i}-${icsDate(r.next)}@dedektif.local`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(t)}`, `DTEND;VALUE=DATE:${icsDate(t + DAY)}`, `RRULE:${RRULE[r.period]}`,
        `SUMMARY:${icsText(`${r.name} yenileniyor (${r.amount.toFixed(2).replace('.', ',')})`)}`,
        'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(r.name + ' - hâlâ kullanıyor musun?')}`, 'TRIGGER:-P2D', 'END:VALARM', 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.map(icsFold).join('\r\n') + '\r\n';
  }

  // Eski Türkçe ekstreler çoğu zaman windows-1254 kodludur.
  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('Bu bir Excel dosyası. Excel\'de "Farklı Kaydet > CSV" ile çevirip tekrar dene.');
    if (b[0] === 0x25 && b[1] === 0x50) throw new Error('Bu bir PDF. Bankandan CSV olarak indirip tekrar dene.');
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1254').decode(b); }
  }

  return { parseCSV, detectDelimiter, parseDate, parseAmount, readStatement, merchantKey, installment, analyze, toICS, decode, maskNumbers, nextDate, DAY };
});
