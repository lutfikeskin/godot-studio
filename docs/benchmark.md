# Relay Point · Windows ilk performans karşılaştırması

**Amaç:** Bu küçük 3D sahnede, 2D gösterge açıkken Pi’ın içine doğrudan çizilen gerçek Godot Web, 60 kare/s hedefine ulaşabiliyor mu? Bu denemede GPU kullanılırken evet. Daha büyük sahneler, masaüstü oyun uyumluluğu ve macOS için henüz sonuç yok.

| Ortam | Ortalama motor FPS | 1 sn p95 kare aralığı (min–maks) | rAF p95 | Seçim medyan / p95 |
|---|---:|---:|---:|---:|
| Godot 4.7.2 Windows, GL Compatibility | 476,1 | 2,6–3,4 ms | — | — |
| Bağımsız Chrome, WASM/WebGL 2 | 173,8 | 7,2–19,5 ms | 10,9 ms | 11,6 / 15,8 ms |
| Pi Roam 1.12.0, aynı Chrome + WebGL 2 | 143,5 | 9,1–11,5 ms | 10,8 ms | 12,0 / 18,8 ms |

## Yöntem

- Windows, NVIDIA GeForce RTX 3060 Ti. Web: Chrome 159.0.8154.113, headless, donanım hızlandırmalı ANGLE / Direct3D 11. Pi: izole test sunucusu, kullanıcının Pi kurulumu değil. Web hedefi tek iş parçacıklı, resmi release şablonu. Masaüstü: aynı demo projesinin geçici kopyasını Godot çalıştırılabilir dosyasıyla, headless olmadan, ekran dışına konumlandırılmış pencerede çalıştırma. Bu bir masaüstü release export kıyaslaması değil.
- Üç durumda da 704 × 672 iç çözünürlük, aynı sabit kamera, kristal animasyonu, gölgeler ve 2D gösterge. 3 saniyelik ısınmanın ardından 8 adet yaklaşık birer saniyelik pencere, ortam başına tek koşu. Godot `RenderingServer.frame_post_draw` sinyalinde `Time.get_ticks_usec()` ile duvar saati aralığı. FPS = toplam kare / toplam saniye. Tablodaki kare aralığı değerleri, her pencere için ayrı hesaplanan p95’lerin en küçüğü ve en büyüğü. Tarayıcıda ayrıca `requestAnimationFrame` aralıkları alındı. Bunlar GPU bitişini, fiziksel monitöre basılan kare sayısını veya klavye gecikmesini ölçmez.
- Sonra Playwright ile kristal ve gezgin dönüşümlü olarak 30 kez tıklandı. Çerçevedeki `pointerdown` başlangıcından, dış sayfadaki Inspector metni değişimine (`MutationObserver`) kadar ölçüldü. İşletim sistemi öncesi giriş ve ekranın ışık üretmesi bu ölçümün dışındadır. Masaüstü sürümde eşdeğer bir React Inspector olmadığı için bu değer karşılaştırılamaz.
- Pi’ın standart sayfa testinde Chromium `--disable-gpu` ile açılır. Microsoft Basic Render Driver’ın bu sahnede yaklaşık 20 FPS vermesi bu yüzdendir. Bu test fonksiyonellik içindir. Performans koşusu aynı test sunucusunu GPU etkin Chrome ile açar ve kullanılan gerçek adaptörü kaydeder. Donanım hızlandırması varsayılmamalıdır.
- Ham sonuç: `docs/windows-relay.json`. Tekrarlama: `npm run build` ardından `npm run bench` (özel Node ve Godot sürümleri için `README.md`). Kullanılan dosyalar: `scripts/benchmark.mjs`, `godot/relay.gd`. Test görüntüleri: `docs/pi-studio.png`, `docs/level-complete.png`.

## Ne kanıtlamaz?

Bu, tek bir sahnenin kısa süreli fizibilite deneyi. Sonuçlar arasındaki farkı yalnız Pi’a yüklemek veya doğrudan çizimin her koşulda masaüstü kadar hızlı olacağını varsaymak doğru olmaz. Bir sonraki karşılaştırmada yük altında hareketli kamera, büyük 2D ve 3D projeler, 1080p/HiDPI, tekrar koşuları, CPU/GPU ve bellek kullanımına ek olarak gerçek ekrana kadar gecikme ölçülmeli. Native özellikleri gerektiren projeler için görüntü ve giriş yolu kararı henüz verilmedi.
