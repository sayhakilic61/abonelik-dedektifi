# Abonelik Dedektifi

![CI](https://github.com/sayhakilic61/abonelik-dedektifi/actions/workflows/ci.yml/badge.svg)
![Lisans](https://img.shields.io/badge/Lisans-T%C3%BCm%20Haklar%C4%B1%20Sakl%C4%B1-8A2BE2)
![Bağımlılık: 0](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-0-0b5563.svg)

Banka ya da kart ekstreni (CSV) bırakırsın; **unuttuğun abonelikleri, sessizce gelen zamları ve iki kez çekilen ödemeleri** gösterir. Dosya tarayıcıda okunur, hiçbir yere gönderilmez.

**Dene:** https://sayhakilic61.github.io/abonelik-dedektifi/

> **EN:** Drop a bank statement CSV and it finds forgotten subscriptions, silent price hikes and double charges. Runs entirely in the browser with zero dependencies; the page's Content-Security-Policy forbids network connections, so your statement cannot leave the device.

![Ekran görüntüsü](docs/ekran.png)

## Ne bulur?

| Bulgu | Nasıl anlar |
|---|---|
| Abonelik | Haftalık, aylık, 3 aylık ya da yıllık düzenli çekim ve sabit tutar |
| Zam | Aynı aboneliğin tutarında basamak artışı: tarih, yüzde ve yıllık fark |
| Fatura | Düzenli tarih, değişken tutar (elektrik, su). Abonelik toplamına katılmaz |
| Çift çekim | Aynı işyeri, aynı tutar, en fazla 1 gün ara. İadesi gelmişse ve toplu taşıma gibi sık tekrarlarda uyarmaz |
| Taksit | `3/6 TAKSIT` gibi satırlar abonelik sayılmaz, kalan borç ayrıca gösterilir |

Kullanmadıklarının işaretini kaldırınca fiş yeniden hesaplanır. Kalanları, 2 gün önceden hatırlatan bir takvim dosyası (`.ics`) olarak indirebilirsin.

## Nasıl çalışır?

```mermaid
flowchart LR
    CSV[Ekstre CSV] --> A[Kod çözme<br/>UTF-8 / windows-1254]
    A --> B[Ayırıcı, sütun ve<br/>işaret yönü tespiti]
    B --> C[İşyeri adını<br/>sadeleştirme]
    C --> D{Aralıklar düzenli mi?<br/>medyan + tolerans}
    D -->|tutar sabit| E[Abonelik + zam]
    D -->|tutar değişken| F[Fatura]
    D -->|hayır| G[Tutara göre kümele<br/>ve yeniden dene]
    G --> D
```

Yapay zekâ ya da dış servis yok. Her sonuç, ekrandaki noktalardan elle doğrulanabilir.

## Güvenlik ve gizlilik

- `Content-Security-Policy: default-src 'none'; connect-src 'none'`: sayfanın ağ bağlantısı açmasını tarayıcı engeller.
- Ekstredeki metin yalnızca `textContent` ile basılır; dosyaya gizlenmiş HTML çalışmaz.
- Kart ve hesap numarası gibi uzun sayılar maskelenir.
- Çerez, `localStorage`, analitik ve üçüncü taraf kod yoktur. Sekmeyi kapatınca veri gider.
- Bu kurallar `tests/engine.test.js` içinde test edilir; biri bozulursa CI kırılır.

## Çalıştırma

`index.html` dosyasını aç, bu kadar. Testler için Node.js 20 ve üzeri yeterli:

```bash
git clone https://github.com/sayhakilic61/abonelik-dedektifi.git
cd abonelik-dedektifi
node --test tests/*.test.js
```

Denemek için [`ornek/ornek-ekstre.csv`](ornek/ornek-ekstre.csv) hazır. İçindeki bütün işyerleri uydurmadır.

## Sınırlar

- Testteki 200 yapay ekstrede kesinlik 0,997, duyarlılık 1,000. Bu veriler üretilmiştir; gerçek ekstrelerde sonuç daha düşük olabilir.
- Aylık abonelik için en az 3, yıllık için en az 2 çekim gerekir.
- Aynı işyerinde birden çok abonelik varken biri zamlanırsa eski fiyat "bitmiş", yeni fiyat ayrı abonelik görünebilir.
- PDF ve Excel okunmaz; önce CSV olarak kaydet.
- Finansal tavsiye değildir. Kişisel bir projedir, hiçbir bankayla bağlantısı yoktur.

## Lisans

**Tüm Hakları Saklıdır.** Kod yalnızca görüntüleme ve inceleme içindir; yazılı izin olmadan kopyalanamaz, değiştirilemez, dağıtılamaz veya başka projelerde kullanılamaz. Ayrıntılar ve FSEK uyarısı: [LICENSE](LICENSE). Canlı sayfayı kullanmak serbesttir.
