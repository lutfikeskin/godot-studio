# Yerel Windows testleri

Görünür pencere açan testlerden önce `scripts/display.mjs` ekranları yeniden keşfeder. Bilgisayara özgü kural proje kökünde `display.local.json` dosyasındadır (sürüm kontrolüne girmez). `monitor` alanı bir Windows monitör model kimliği, `leftOfPrimary` ise ana ekranın tamamen solunda olma koşuludur. Aynı modelden iki ekran eşleşirse, ekran yoksa veya pencere alana sığmazsa test başlamaz. Ekran indeksi sabit değildir. Genel Windows ekran ayarları değiştirilmez.

- `npm run test:display`: görünür pencere açmadan ekran seçimi ve yanlış ekrana düşmeme kontrolü.
- `npm run lab:window`: ayrı ve Win32 sahibi bağlı (`--wid`) Godot pencereleri. `--wid`, Windows üzerinde gerçek bir tarayıcı içine gömme değil; bir pencere sahipliği ilişkisi kurar. Bu nedenle hem sahip pencere hem de oyun ayrı ayrı hedeflenir ve konumları denetlenir.
- `npm run lab:forward`: geçici Relay Point kopyasında Vulkan/Forward+, sadece PID ve HWND’si doğrulanmış demo penceresinden Windows Graphics Capture, D3D11 → Media Foundation donanım kodlayıcısı → H.264 → yerel WebSocket → WebCodecs. Ekran yakalama alternatifi yoktur. Kurulu FFmpeg’de gfxcapture ve h264_mf gerekir. Sunucu yalnız test boyunca 127.0.0.1'de çalışır.
- `npm run lab:web`: doğrudan WebGL 2 karşılaştırması; `npm run build` sonrasında çalıştırın. Test için üretilen özel paket yalnız geçici tarayıcı profilinde kullanılır.

Test işareti sağ üstteki küçük karedir. Gerçek seçime göre Godot’un çizdiği bu karenin renk değişimi, tıklamadan sonra ilk okunabildiği anda zamanlanır. Fiziksel ekranın tarama süresi dahil değildir. İki yöntemin piksel okuma yolları ve renderer’ları farklıdır. Tarayıcı headless çalışır. Bu deney kodu çalışan Pi eklentisine dahil edilmedi.
