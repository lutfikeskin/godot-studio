# Faz 3.3 · İzinli GDScript ve değişiklik önerisi

Kare paylaşımı ve kaynak paylaşımı iki ayrı onaydır. Kullanıcı alıntıyı metin olarak gönderip hiçbir araç izni vermeyebilir; tersine paylaşım mesaj üretmez veya agent'ı çalıştırmaz.

## Veri akışı

- Sahne ZIP'i gerçekten üretilirken sunucu en fazla 32 açılışın kaynak **kimliklerini** saklar. Açılış belirteci, Pi oturum açma kimliği, kanonik klasör, paketlenmiş sahneler ve uygun .gd dosyalarının adları/SHA-256 özetleri. Kaynak metni bu dizinde tutulmaz. Kayıtlar en fazla 30 dakika geçerli; süresi dolanlar bir sonraki kullanımda temizlenir.
- Sadece sahibi, etkin kareyi paylaştığı görünümde **GDScript’i önizle** ile sunucudan okuma ister. Araca ya da önizleme metoduna bir dosya yolu geçirilemez. İlk kaydın doğrudan betiği ve kaynak sahnesi paket dizininde olmalıdır. Çalışma anından gelen ilişki bir editör veya disk eşleştirme kanıtı değildir: güvenilen oyunlar, görünür yol ve ayrıca açık onay gerekir. Üst betik, eş örnek, bağımlılık veya başka bir dosyaya otomatik geçilmez.
- Sunucu projeyi yeniden doğrular. Paket listesinde kayıtlı anahtarla dosyayı okur; gönderilen yolla dosya açmaz. Dosya kimliği / boyut / tek bağlantı, güncel proje listesi, ilk SHA-256, UTF-8 ve kontrol karakterleri denetlenir. Dosya başına en fazla 24 KiB ve sonuçta JSON dahil 48.000 karakter. Bozuk, değişmiş veya bağlantılı kaynakta kapalı kalır. Diskteki sonraki değişiklikler kopyaya yansımaz.
- Önizleme kişiye tam metni gösterir. Tek kullanımlık onay bileti geçerli görünüm ve kareye bağlıdır. Önizleme iptal edildiğinde bilet düşer; okuma sırasında kapanan, değişen veya süresi dolan kareye veri eklenemez. Onay yalnız görülen kopyayı okumaya açar; süresini uzatmaz.
- Pi ana agent'ının yerel `lutfy__godot__frame__source({run,frame,id})` aracı yalnız hedefe, gerçek konuşma konumu, makine, proje klasörü, session ve thing eşleşince cevap verir. Yanıt `{available:true,data}` içindeki JSON: run, frame, id, script, sha256, text. Aksi halde available:false. Worker dosya açmaz. Araçlar yazmaz; diğer Pi kodlama izinleri bağımsızdır.
- Yalnız kod erişimi ayrıca kesilebilir. Kare kapatılırsa, görünüm bırakılırsa veya orijinal 120 saniye dolarsa iki izin de biter. Agent'ın önceden aldığı yanıtlar silinmez. Pi ve model geçmişi açısından hassas kodları paylaşmayın.
- İstek taslağı, standart proje oturumuna hedef ve hash içeren, açıkça yalnız analiz isteyen bir metin koyar. Kod eklemez, otomatik göndermez. Talimatlar kaynak yorumlarını veri olarak ele alır; bunlar bağımsız bir izin sistemi değildir. Değişiklik önerisi modelin sohbet cevabıdır, kalıcı düzenleme veya otomatik test değildir.

## Doğrulama

`npm run test:library` kaynak kimliği, paket, bağlantı, kodlama ve boyut kontrolleri. `npm run test:agent` geçici gerçek Pi sunucusunda ve worker'da senaryolu modelle yetkili/yetkisiz okumalar, yanlış hedef ve oturum, eski bilet, ikinci görünüm, disk değişikliği ve iptal. Ek süre testi için aynı komutu Node test süresi 185000 ms ve STUDIO_WAIT_EXPIRY=1 ile çalıştırın. `npm run test:projects` gerçek Godot Web + Pi; onay, seçim değişimi, kodsuz gönderilmemiş öneri, kapatma ve değişmemiş proje dosyaları. Harici modele kaynak verilmedi; modelin öneri kalitesi ölçülmedi.
