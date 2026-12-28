# Faz 3.2 · Godot Studio sahne ağacı

Bu değişiklik Godot’un renderer’ını değil, Inspect ile çalışan sahne arasındaki veri akışını değiştirir. Relay Point küçük sabit demo protokolünü kullanmaya devam eder. Proje önizlemesi Godot 4.7.2 Web / WebGL 2, kapalı bir iframe ve MessagePort kullanır. Harici agent servisi veya MCP yoktur.

## Ne değişti?

- İlk cevapta kök, ilk sayfa, varsa seçili hedefin ayrıntısı gelir. 64 veya daha az düğümlü küçük ağaçlar tek cevapta tamamlanabilir. Büyük ağacın tamamı tıklama başına taranmaz. Üretimde `Probe.snapshot` çağrısı yoktur. Eski 2.000 sınırı sadece eski ölçüm / fixture yolu içindir.
- `bridge/outline.gd`: ordinal konum ve gerçek çocuk sayısı içeren 48'lik sayfalar; ID'ler metin. Seçim, ataları, hedefin olduğu sayfayı ve ilk çocuk sayfasını getirir. Kaynak örneği kökleri ve arama sırası ekranda çizilen daldan bağımsız, her karede yaklaşık 1 ms / 240 kayıt bütçesiyle hazırlanır. İlk arama ek olarak en fazla 128'lik dilimler ister (yaklaşık 1,1 ms üretim bütçesi; JSON, aktarım ve JS dahil değil). En çok 20.000 dizin kaydı. Arama tamamlanmadan “eşleşme yok” denmez. 20.000 üzerinde sonuçlar açıkça kısmi. Çok yoğun ağaç değişiklikleri taramayı yeniden başlatabilir.
- Godot ekleme, kaldırma, yeniden adlandırma ve izlenen dallardaki sıra değişikliklerini işaretler. Yeniden çizim için değişiklikler biriktirilir; arka plan yenilemesi en fazla 4 Hz. Revizyonu değişen dalın eski torunları silinir. Kök, bilinmeyen yol, çoklu hasar veya eksik paket durumunda yalnızca seyrek başlangıç durumu tekrar istenir. Yalnız transform değişiminde ağaç yeniden üretilmez; Inspect'te seçili öğe değiştiyse 4 Hz'e kadar tek detay gönderilir.
- `roam/outline.ts`: iframe başına ayrı akış. Paket sırası, çalışma, revizyon, ID, yol ve kayıt biçimi denetlenir. Eski paketler uygulanmaz. Normal gezinme önbelleği 1.536 satırdan sonra son 960 satır, seçili öğe ve gerekli üstleri koruyarak soğuk kayıtları atar. Arama dizini normal satır planına karışmaz. Saklı tüm düğümler için ayrı DOM elemanı oluşturulmaz.
- `roam/node-tree.tsx`: en çok 48 satır, üst/alt boşluklar ve eksik aralıklar. Kaydırma, klavye, seçim ve üst yol aynı sırayı kullanır. Çocuk menüsü de sayfalıdır. Alıntı, görünür satırlardan üretilmez. Godot isteğin işlendiği tek karede hedef, üstleri, ilk 12 çocuk ve en fazla 4 eş örneği okur. En çok 64 kaynak kökü karşılaştırılır; gerekirse kısmi notu yazılır. Agent için ayrı izne bağlı kısmi veri üst sınırı 18 kayıt ve 48.000 karakter. Otomatik sohbet veya paylaşım yok.
- Inspect duraklatılmışken varsayılan 60 Hz fizik saati geçici 120 Hz olur. Bu, fizik sorgularını güvenli tick dışına çıkarmadan seçim beklemesini azaltır. Play'den önce saat geri alınır. Özel frekans veya betiğin değiştirdiği farklı frekans korunur. Duraklamada da çalışan betikler bu saat farkını görebilir. Sahne yükleme ve kaynak türü sınırları devam eder. 128 katman / 1.024 karakter yol sınırı vardır.

## Gerçek Pi ölçümü

`npm run build`, ardından Pi'nin Node 26'sıyla `npm run test:tree`. İsteğe bağlı olarak `-- <aday-plugin-dizini>`. Geçici proje kopyası, gerçek test Pi sunucusu, headless Chrome, ANGLE D3D11 / RTX 3060 Ti, 1496 × 950 tarayıcı. Karma Node / Node2D, 30 alt seviye, listenin sonunda iki çarpışma hedefi. Playwright dönüşümlü gerçek fare girişleri; iki ısınma sonrası her boyutta iki ayrı koşu × 50 tıklama. Başlangıç iframe'de pointerdown, bitiş ana belgede seçili satır **ve Inspector yolu** eşleştiği MutationObserver bildirimi. Ayrı saat kökenleri düzeltildi. Her seferinde görünürlük, kimlik, yol, X koordinatı ve iki çocuk ayrıca doğrulandı. Yüzdelikler en yakın üst sıraya göre. Ham veriler: [scene-engine.json](scene-engine.json).

| Düğüm | N | p50 | p95 | En uzun | Hedef hatası |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2.000 | 100 | 11,2 ms | 17,3 ms | 25,3 ms | 0 |
| 10.000 | 100 | 10,7 ms | 16,9 ms | 24,5 ms | 0 |

Aynı yeni mimariyle, Inspect saatini değiştirmeden önceki tek koşuda (50'şer tıklama) p50 / p95 sırasıyla 14,2 / 27,4 ve 16,5 / 25,2 ms idi. Ayrı [önceki laboratuvar çalışmasındaki](tree-study.md) 136 ms eski tam-sahne medyanı sadece ağaç satırına kadardı; birebir aynı deney değildir. Eski Lens, ağaç, stil ve plan referansı `lab/tree-study/reference/` altında tutuluyor; native, web ve clicks yolları düşük tekrar sayısıyla yeniden çalıştırıldı.

Aday koşularında iframe requestAnimationFrame aralıklarının p95'i 10,2–12,6 ms idi. Kullanıcı arayüzü üzerinden 900. sıraya atlama ve satırın bulunması 44–119 ms; hazır olmayan dizinde ilk kez arama, Türkçe eşleme ve derin yol bulunması birlikte 2.000'de 165–257 ms, 10.000'de 906–923 ms. Bu son iki ölçü Playwright beklemelerini içerir. Soğuk ilk açma ve toplam sayıya ulaşma 6,2–7,5 sn; aynı Pi'de sonraki sahneye geçiş 1,7–1,9 sn. Bu değerlerle boyutlar arasında yükleme karşılaştırması yapılamaz. Scroll sırasında sürekli FPS, fiziksel girişten ekrana süre, gerçek ağır oyun, 100.000 düğüm veya macOS testi değildir.

## Regresyonlar

`npm run test:scenes`: gerçek headless 2D/3D Godot Lens; yenileme, sıra, yeniden ebeveynleme, ad değişikliği, aynı yolda yeni kimlik, Undo, eski yol / revizyon, saat, görünmeyen eş örnek ve sınırlı alıntı; TS paket kaybı, aralık, seçim ve önbellek testleri. `test:projects`, `test:agent`, `test:page`, `test:viewport`, `test:library`, `test:display`, `check`, `lint`. Kullanıcı oyunları üzerinde deney yok.
