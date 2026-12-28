# Godot Studio · 720p ve sahne keşfi

## Görüntü deneyi

Relay Point’te 1280 × 720, Windows, RTX 3060 Ti, Godot 4.7.2, temiz Chrome profili. Her yol için 3 ölçüm aralığı ısınma + yaklaşık 8 saniye sabit kamera, ardından kristal ve karakter arasında 30 seçim. Bu, çalışan Pi’ı güncellemeden ayrı Studio test ekranında yapılan bir deneydir.

| Yol | Motor FPS | Çözülüp canvas'a çizilen video FPS | Tıklama → Inspector medyan / p95 | Tıklama → canvas işareti medyan / p95 |
| --- | ---: | ---: | ---: | ---: |
| WebGL 2, doğrudan | 154,1 | video yok | 9,7 / 19,3 ms | 6,9 / 10,3 ms |
| Yerel GL Compatibility → H.264 | 120 (sınır) | 72,2 | 14,4 / 19,3 ms | 29,4 / 34,7 ms |
| Yerel Forward+ / Vulkan → H.264 | 120 (sınır) | 72,4 | 16,5 / 19,5 ms | 28,8 / 34,1 ms |

- İlk GL koşusunda oyun durumu geliyor, fakat 25 saniye içinde video başlamıyor. Aynı deney Pi’ın Node sürümüyle tekrar edildiğinde geçti. Farkın nedeni doğrulanmadı. Başarısız deneme dağılıma girmedi. Her yol için bir başarılı kısa koşu var. Üretim güvencesi değil.
- Oyun, seçim durumuna göre görüntünün köşesinde bir test karesi çiziyor. Başlangıç canvas’ta pointerdown; bitiş hedef rengin ilk okunabildiği an. Web için WebGL pikseli, aktarımda tarayıcıda çözülmüş 2D canvas pikseli okunuyor. Okuma da maliyetli; ölçüm fiziksel ekrana kadar gecikme değil. Inspector ayrıca metnin DOM’a yazılma anına göre ölçülür.
- Yerel test yalnız PID ve HWND’si doğrulanmış demo penceresini kullanır. Görüntü için Windows Graphics Capture → D3D11 → NVIDIA H.264 Encoder MFT → yerel WebSocket → WebCodecs; sahne ve girdi için ayrı mesajlar. --wid deneyi ayrı bir Windows pencere sahipliği testidir; tarayıcı içine gömülü native GPU yüzeyi değildir.
- Ham örnekler: `docs/viewport-720p.json`. Tekrar: `npm run lab:web -- --hd`, `npm run lab:gl -- --hd`, `npm run lab:forward -- --hd`. Ortam gereksinimleri: `lab/README.md`. Birlikte değil, sırayla çalıştırın.

## Sahne keşfi

`npm run test:scenes` iki bağımsız test sahnesini geçici kopyalardan headless Godot’ta çalıştırır. `bridge/scene_probe.gd` isim listesi yerine sahne ağacından kimlik, sahip, örnek kaynağı, script, yerel/dünya konumu ve UI köşelerini okur. Bu testler hâlâ Studio ekranından bağımsızdır.

- Harbor: 2D alanın konumu ve scripti, üst üste gelen iki adayda belirsizlik, boş alan.
- Station: aynı koordinatta önce HUD paneli, panel gizlenince soldaki 3D konsol. Sağdaki konsol aynı sahne kaynağından ancak farklı çalışma anı kimliğine ve sahip yoluna sahip.
- Kontrol seçimi, mevcut viewport’un işlediği son fare olayını gerektirir. Fizik seçiminde yalnız çarpışma şekilleri kapsanır. Çarpışmasız çizimler, özel CanvasLayer dönüşümleri, alt viewport’lar ve sahne dışı nesneler için genel çözüm değildir. Başka projelerin kodu otomatik çalıştırılmamalıdır.

## Sıradaki teslim

1. Aynı keşif ve seçim sözleşmesini test Studio’suna bağla. Demo etiketleri gerekmeksizin sahne ağacı, Inspector ve sabit alıntı güncellensin. İki kopyadan yalnız seçileni hedefle; çalışma değişince eski kimliği reddet.
2. Güvenilen proje açma, proje-oturum eşlemesi ve bir nesnede Review → Uygula → Geri al akışını geçici projede doğrula. Kullanıcı izin vermedikçe orijinal dosyaya yazma.
3. Gerçek Pi agent’ına kontrollü gözlem ve oyuncu girdisi ver. Beklenen durumu ve ekran kanıtını kontrol et. Başarısızlık ve yanlış hedefi de sınayarak otomasyon testi ile bağımsız agent kararını ayır.

Web uyumlu sahnelerde doğrudan çizim ilk tercih adayıdır. Native, masaüstü özellikleri gerektiğinde kıyaslanacak alternatif olarak kalır. macOS, büyük sahne ve hareket altında ölçmeden tek bir görüntü yoluna karar vermiyoruz.
