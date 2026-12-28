# Faz 3.1 · Salt okunur kare paylaşımı

Bu metin kare iznini anlatır. [Faz 3.3](source-review.md) tek GDScript kopyası için **ayrı** bir izin ekler; tree ve inspect kaynak içermez.

**Kapsam:** Godot Studio içinde bir proje oturumunun ana agent’ına kullanıcının onayladığı sabit bir Inspect karesini açmak. MCP, sürekli sahne akışı veya yeni sohbet altyapısı yoktur. Yerel Relay Point demosu bu araçlara bağlanmaz.

## Kullanıcı akışı

1. Node seçimi yalnızca Inspector’ı günceller. **Alıntıla** o andaki metni ve sınırlı yapılandırılmış veriyi yerel bellekte sabitler. Bu iki adım agent’a bilgi açmaz.
2. Metni göndermek için **Taslağa ekle** ve normal Pi gönderim düğmesi kullanılır. Bu, araç erişimine izin vermez.
3. İsteğe bağlı ayrı izin: doğru proje oturumunda **Agent araçlarıyla paylaş…** bölümünü açıp gönderilecek JSON’u ve hedefi kontrol edin. **Kareyi paylaş · 2 dk** o anda bu oturumun ana agent’ına okuma hakkı verir; sohbet mesajı oluşturmaz, model çağırmaz. Çalışan bir agent veriyi hemen isteyebilir.
4. **Erişimi kapat** gelecekteki okumaları durdurur. Inspect dışına geçmek, çalışma veya oturum değiştirmek ve bağlı görünümü kapatmak da izni sonlandırır. Sunucuda üst sınır 120 saniyedir. Daha önce okunan araç çıktıları Pi geçmişinde kalabilir. Aynı oturumdaki ikinci bir görünüm ilk iznin üzerine yazamaz.

## Sözleşme

- roam/context.ts: yalnızca seçilen nesne, ebeveyni, 12 doğrudan çocuk ve aynı kaynak içindeki eşdeğer 4 örnek. En çok 18 kayıt, 48.000 karakter. Adres, tür, konum/rect, kaynak ve betik yolu ile geçicilik ve görünürlük bilgisi. Dosya içeriği, makine/klasör, ekran görüntüsü veya isteğe bağlı ek anahtar döndürülmez. Proje adları ve yolları güvenilmeyen veridir.
- roam/frame-access.ts: kullanıcının açtığı oturumda kalıcı, içeriği olmayan bir araç bağlantısı. Varsayılan kurulumda hiçbir yere otomatik eklenmez. Erişim süresi bitince araçlar hâlâ listelenebilir ama paylaşılmış veri yoktur.
- roam/frame-server.ts: bağlantıdan ayrı, sadece oturum açmış Pi sahibi tarafından verilen ve sunucu belleğinde yaşayan izin. Oturum başına tek kayıt, sunucu başına en fazla 32. Geçici görünüm kapanınca yalnız o görünümün izni silinir.
- roam/worker.ts: Pi’ın normal thingHarness arayüzü ve scope: main. Çalışma klasörü ve makine araç argümanı değil, açık Pi konuşmasından alınır. Bir oturum başka bir oturumun kaydını kullanamaz.
- **lutfy__godot__frame__tree({})**: kısmi ağaç ve güncel paylaşımın run/frame değerleri. **lutfy__godot__frame__inspect({run,frame,id})**: tam eşleşme ile bir nesne. id daima metindir. İki araç da JSON veri metni veya available:false döndürür. Bunlar canlı sahne doğrulaması veya düzenleme izni değildir.
- Studio’nun iki aracı terminal, kaynak okuma, girdi veya yazma yetkisi vermez. Pi’ın diğer araçlarının erişimini de azaltmaz. Kapsamlı Review/Auto denetimi ve dosya değişiklikleri sonraki çalışmadır.

## Doğrulama

- npm run test:agent: gerçek geçici Pi sunucusu, iki Pi worker’ı ve betikli sahte model. İzin öncesi, farklı klasör/oturum, farklı sekmeden üzerine yazma, eski çalışma, eski kare, bilinmeyen nesne, iptal ve görünümün bırakılması sınandı. Doğru kişiden ve konumdan paylaşılan örnek okunabildi. Ziyaretçinin izin nesnesini açamadığı denetlendi. Harici sağlayıcı çağrılmadı.
- npm run test:projects: ayrı sunucuda headless Chrome ve Godot Web. Gerçek RightConsole/Shell, ebeveyni, LeftConsole/Shell ve ilgisiz HUD’ın dışarıda kaldığı önizleme; paylaşım, seçim değişiminden bağımsızlık, iptal, paylaşımı yenileme, oturum geçişi ve değişmemiş proje dosyaları sınandı. Bu UI testi ile worker testi ayrıdır; gerçek bir modelle uçtan uca oynanış testi değildir. İki dakikanın dolması duvar saatiyle beklenmedi.
- Son paket: build, lint (22), check, test:library (11), test:scenes (10), test:display (2), test:agent, test:page, test:projects ve test:viewport geçti. Windows yerel yakalama ve macOS bu tur kapsam dışı.
- Canlı Pi: 36 dosya eşleşti. .cache/release-frames.hashes.json, .cache/previous-frames-mkqN7C. Apply 9: sadece lutfy.godot, sunucu/worker/web başarılı, yeniden başlatma yok. Bu normal Pi oturumunda paylaşım yapılmadı ve namespace sunulmadı. Manifest 0.2.0 olarak kaldı.
