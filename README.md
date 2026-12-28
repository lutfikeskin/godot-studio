# Godot Studio · 0.2 / Projeler

Pi Roam içinde Godot sahnesi, Inspector ve proje oturumları. Godot 4.7.2 WebAssembly + WebGL 2 doğrudan canvas’a çizer. Hazır bir MCP aracı, yerel video aktarımı ya da sahnenin JavaScript’te yeniden yapılmış kopyası yoktur.

**Pi Home → Godot Studio** ile proje kitaplığını açın. Proje aç / Yeni oyun / Son projeler seçeneklerini, çalıştırma izinlerini ve dosya sınırlarını [eklenti kılavuzu](roam/README.md) ve [0.2 doğrulama notları](docs/projects.md) açıklar.

[Kod incelemesi ve düzeltmeler](docs/review-0.2.md) · [Faz 3: salt okunur kare](docs/agent-frame.md) · [Faz 3.2: sahne ağacı ve Pi ölçümleri](docs/scene-engine.md) · [Faz 3.3: GDScript incelemesi](docs/source-review.md) · [Faz 4.1: Review / Apply / Undo](docs/review-editing.md) · [Faz 4.2: Proje kapsamı ve çoklu sahne](docs/project-review.md) · [Faz 4.3: Taslağı oyna, ölç, düzelt](docs/playtest.md) · [R01–R12: Kod incelemesi sonrası doğrulama](docs/review-4.3.md)

**Örnek oyun:** [Yörünge Postası](examples/orbit-post/project.godot) · [Godot 4 kaynak ZIP](examples/orbit-post.zip). Boş 2D başlangıcından üç sahne ve üç GDScript. Sol/sağ ok: uç, paketi al ve istasyona bırak. R: teslimattan sonra yeniden başla.

## Ayrı Relay Point demosu

Derlenmiş dosyalar varsa bu dizinde `node scripts/serve.mjs` çalıştırın ve http://127.0.0.1:4378/ adresini açın. Durdurmak için Ctrl+C. Tarayıcı demosu mesaj göndermez; alıntıyı kopyalamanızı sağlar. Pi’a takılan sürüm ise Pi’ın kendi mesaj alanını kullanır. Relay Point iki ortamda da bulunur. Yerel sunucuda Pi proje yöneticisi yoktur.

1. Turuncu kristale veya sol üstteki 2D göstergeye tıklayın. Soldaki sahne ağacı ve Inspector değişir.
2. Bir nesnenin konumunu değiştirin ve Enter’a basın. Alıntıla’ya basıp sonra konumu değiştirin. Taslak önceki değerleri korur.
3. Orta tuşla döndürün, Shift + orta tuşla kaydırın, sağ tuş + WASD ile gezinin, tekerlekle yaklaşın. Kamera simgeleri odaklama ve başlangıca dönüş içindir.
4. Play → WASD ile kristali toplayın → kapıya yaklaşın → E. Inspect ile aynı oyun durumuna geri dönün.

## Yeniden üretim

- Godot **4.7.2 stable**. Gerekirse `GODOT_BIN` ile çalıştırılabilir dosyayı belirtin. Node.js **26.15.1+** Pi testleri içindir. Yerel sunucu Node 24.22.1 ile de çalışır. Windows’ta Pi’ın kendi Node sürümü kullanılabilir.
- Kök dizinde `npm ci --ignore-scripts`, ardından `npm run build`. Derleyici resmi Godot paketinden yalnızca tek iş parçacıklı Web şablonunu bir HTTP Range isteğiyle alır, SHA-256 değerini kontrol eder ve .cache altında saklar. Önbellek kullanılamıyorsa 4.7.2 TPZ içindeki templates/web_nothreads_release.zip dosyasını .cache/ içine koyun. Üretim geçici bir proje kopyasında yapılır.
- `npm run check`: TypeScript ve Pi plugin doğrulaması. Windows’ta Pi’ın test aracının geçici klasörlerindeki dizin bağlantıları için işlem ömrüyle sınırlı junction uyumluluğu kullanılır. Pi kurulumuna yama yapılmaz.
- `npm run test:viewport`: yerel sunucu, temiz Chrome profili ve gerçek tarayıcı girdisiyle seçim, konum, alıntı, geri alma ve bölüm hedefi. `CHROMIUM_BIN` ile Chrome/Chromium bulunabilir.
- `npm run test:scenes`: geçici Godot test sahnelerinde 2D, 3D, HUD ve örnek kimlikleri. `npm run test:library`: dosya, paketleme ve iletişim sınırları. `npm run test:projects`: ayrı Pi + headless Chrome’da gerçek proje etkileşimleri.
- `npm run test:workbench` ve `npm run test:playtest`: UID eşleşmesi, temiz Godot içe aktarımı, sıralı sahne yazımı, paket/Undo kimlikleri ve girişler. Ek tarayıcı senaryosu (Git Bash): `STUDIO_REVIEW_FIXES=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects`.
- `npm run test:agent`: gerçek Pi worker, sahte model ve geçici iki oturumla izin sınırları.
- `npm run test:page`: bağımsız Pi sunucusunda Home kartı → gerçek iframe → Inspector → Pi başlangıç mesaj alanı ve ayrı bir oturumda Geçit → oturum mesaj alanı. Taslaklar karışmamalı, imzasız ve kullanılmış bağlantılar 401 almalı. Gönder düğmesine basmaz. Her iki testte ekran görüntüleri .cache/ altında.
- `npm run bench`: masaüstü Godot, bağımsız Web ve GPU etkin test Pi’ında 704×672, 3 saniye ısınma + yaklaşık 8 saniye ölçüm. Masaüstü çalıştırma gerçek bir görüntü sürücüsü kullanır ve kısa süreli bir pencere oluşturur; yalnızca Pi ölçümü için `npm run bench -- pi`. Sonuçlar `.cache/benchmark.json` içinde. İlk koşu için `docs/benchmark.md` dosyasına bakın.
- Pi için plugin klasörü `roam/`. Giriş: `roam/web.tsx`, görünüm: `roam/studio.tsx`, protokol: `roam/protocol.ts`, gerçek oyun: `godot/relay.tscn`, `godot/relay.gd`. Pi, her dosya için ayrı tek kullanımlık bağlantı verir; `scripts/web-loader.mjs` yalnız dışa aktarılmış JS yükleyicisinde bu yolları çözer. Yerel oyun projesi veya özel içerik statik demo dosyalarına eklenmemelidir. Bkz. `roam/README.md`.

## Deneyin sınırları

Bu, tasarımın tamamı değil, çalışır bir teknik kesit. Playwright testi gerçek klavye olaylarını otomatik yollar; bağımsız bir modelin her oyunu kendi başına çözdüğü anlamına gelmez. Demo, özel oyun mantığını korur; açılan projelerin 2D/3D ve HUD keşfi ayrı bir genel köprü kullanır. Konum denemeleri bellektedir. Kalıcı sahne yazımı, native editör senkronizasyonu, macOS ölçümleri ve geniş varlık desteği henüz yoktur. Web hedefi tüm masaüstü renderer’larını, C# veya native eklentileri desteklemez.

FPS ve p95 göstergeleri son aralıktaki gerçek saatle ölçülen `frame_post_draw` çağrılarını gösterir; monitöre ulaşan kare sayısını veya girdiden ekrana gecikmeyi göstermez. Grafik yolu seçilmeden amaçlanan iki platformda da karşılaştırma yapılmalıdır.

Derleme çıktısı Godot Engine içerir: [MIT ve üçüncü taraf bildirimleri](https://godotengine.org/license/).
