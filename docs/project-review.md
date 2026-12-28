# Faz 4.2 · Proje Review, sahneler ve çoklu dosya

Bir oyunun tüm açılabilir **metin kaynaklarını** gözden geçirmek, parçaları tek tek okumak ve onları bağlayan bir değişiklik paketini hazırlamak için. [Kullanım ve izinler](../roam/README.md) · [Tek GDScript Review](review-editing.md) · [Örnek oyun](../examples/orbit-post/project.godot) · [ZIP](../examples/orbit-post.zip)

## Tasarım kararı

Yerel Godot MCP Pro 1.17.1 araç dizini, tools-reference ve agent iş akışı belgeleri tekrar karşılaştırıldı. Daha önce çalışan oyunda durum ve kullanıcı girdisi sınanmıştı. Bu aşamada yeni bir MCP sunucusu kurulmadı, bu düzenleme araçlarının her biri MCP Pro üzerinde çalıştırılmadı, eklentiden kod veya dağıtım dosyası alınmadı.

| Referansta ayrı işler | Studio’daki karşılığı |
| --- | --- |
| get_filesystem_tree, get_scene_dependencies, find_script_references, search_in_files | Onaylı sabit proje haritası, ilişkiler, sayfalı kaynaklar ve arama |
| create_scene, batch_add_nodes, update_property, add_scene_instance | Bellekte sahne üretimi, sıralı add / set / instance |
| create_script, edit_script, attach_script | Aynı taslakta GDScript üretme, metin düzenleme ve attach |
| save_scene, save_all | Oturum sahibinin incelediği dosya kümesine tek onay; çalışan editörün açık tamponlarına erişim yok |
| play_scene, kontrol ve durum doğrulama | Kullanıcı tarafından yeniden açma, Inspect/Play ve ayrı kontrollü testler |

Kaynak dosyaları doğrudan Godot 4 metin formatında kalır. Üretim için Godot editörünün açık olması, başka bir araç servisi, MCP veya bir autoload kurulumu gerekmez. Projeyi başka bir yerde açmak için **project.godot** yeterlidir. Studio’nun gözlem kodu cihazdaki oyuna veya dışa aktarılan ZIP’e eklenmez.

## Agent sözleşmesi

**Proje Review** yalnızca görünür manifestin onaylanmasıyla başlar. Düğüm alıntısı, tek kare paylaşımı, tek betik izni, sahneyi çalıştırma ve projeyi listeleme bu izni vermez. Ayrı onay olmadan normal Pi oturumunun araç izinleri değişmez.

- **project({})**: ana ve seçili sahne, önizleme boyutu, taslak sürüm kimliği, değişen anahtarlar ve 16 satırlık sayfalar. İlk sayfada işlem şeması ve örnek var. Anahtarlar res:// öneki olmayan göreli kaynak adlarıdır. **project({key})**: taslaktaki son metin, SHA-256 ve kullananlar; 12.000 UTF-16 birimlik dilimler. **project({key,links:true})**: bulunan sabit bağımlılıkların iki yönünde gezin. **project({find})**: sabit metin araması, dosya/satır/kesit. Sayfa varsa nextOffset sonraki çağrının offset değeridir.
- **stage({revision,key,mode,body})**: disk değil, o oturumun taslağı. scene modunda gövde, sıralı sahne işlemlerinden oluşan JSON dizisinin metnidir. Yeni sahnede ilk add kökü tanımlar; sonraki adımlar önceki düğümleri kullanabilir. instance diğer sahneyi kopyalamaz; PackedScene bağlantısı kurar. set özellik değiştirir. attach betik bağlar. file tam GDScript veya .tscn metni, replace benzersiz düz metin değişimi, reset yalnız o dosyadaki taslağı sıfırlar. Her başarılı çağrıdan dönen yeni sürüm kullanılmalıdır.
- **submit({revision,summary})**: ana/aktif sahne ve değişenlerin bilinen sabit bağımlılıkları, eksikler ve döngüsel sahne başvuruları denetlenir. GDScript derlemesi ya da Godot ayrıştırıcısının yerine geçmez. Dondurulan sürüm açıkça onaylanmadan başka yazma mümkün değildir. Reddetmek proje taslağını temizler, yeni bir taslak sürümü verir.
- Araç adları Pi’da lutfy__godot__frame__ ile başlar. Mevcut seçimi sorgulayan, keyfî klasör okuyan, kabuk çalıştıran veya dosya paketini onaylayan bir agent aracı eklenmedi. Projedeki kod ve yorumlar güvenilmeyen veridir.

## Yetki, süre, yazma ve geri alma

- Sahne açılış kaydıyla doğrulanan klasördeki desteklenen dosyalar sunucuda sınırlı belleğe alınır. Kullanıcı onayından önce envanter beş dakika geçerli. Onayla ana agent, aynı Pi oturumu, araç bağlantısı, makine ve klasörde en fazla 15 dakika okur. Proje izni verirken sunucudaki Review kilidi de kurulur. Seçimden bağımsızdır. Uygulama, görünümün bırakılması, paylaşımı geri çekme veya süre sonu erişimi düşürür. Onaylanmamış paket düşer; uygulanmış geri alma kaydı ve Review kilidi izin süresinden bağımsızdır. Çıkış açık bir karardır.
- Review koruması etkin Pi worker’ındaki Godot araç bağlantısına ve Durable çağrı kancasına bağlıdır. Daha önce başlamış işleri, diğer oturumları veya haricî programları durdurmaz. Eklenti/bağlantı devre dışıysa korumaya güvenilmemelidir. Kalıcı sürüm geçmişi veya işletim sistemi izolasyonu değildir.
- Paket en çok 24 dosya ve önceki/sonraki metinler toplam 192 KiB. Tek adımın gövdesi en çok 48.000 karakter. Yeni kaynaklar kökte, basit isimli .gd ve .tscn. Düzenlenebilir mevcut dosyalar tarama listesinden gelir. project.godot içeriği agent’a kapalı; .tres ve shader kaynakları salt okunur. Altyapı 512 kaynak, 3 MiB, bu izin için dosya başına 128 KiB UTF-8. Dinamik yüklemeler, haricî içe aktarılmış varlıklar ve karmaşık ayarlar desteklenmez.
- Apply, alıcıya gelen dosyaları değil, sahibi tarafından kontrol edilen sunucu kopyasını kullanır. Tek dosya ve proje akışı yazma kilitlerini paylaşır. Uygulamadan önce proje dosya kümesi/içerikleri, ayar dosyası özeti, hedef dosyaların sürümleri ve yeni adların boş olması denetlenir. Tüm dosyalar hazırlanıp geçici klasörlerde doğrulanır. Herkese açık bir hedef adında üzerine yazan rename kullanılmaz. İşlem sıradan bir hatada ters sırayla geri sarılır. Yeni bir yazıcı veya disk hatası geri sarmayı önlerse dosya ve kurtarma konumu bildirilir.
- Bu, birden fazla dosyayı aynı anda değiştiren çökme dayanımlı atomik bir işlem **değildir**. Başka bir uygulama ara durumu görebilir; çalışırken dışarıdan yazmayın. .studio-review-* dizinleri yarıda kalan işlemlerin kurtarma kopyalarını içerebilir. Yerel sabit bağlantı desteği gerekir. Tam ACL/özel öznitelik koruması yoktur. Tek Undo kaydı sunucu/eklenti belleğindedir. Son hedeflerden biri değiştiyse diğerlerine de dokunulmaz. Uygulama veya geri alma yeni oyun kodunu kendisi çalıştırmaz. Haricî Godot editörü çalışıyorsa değişikliği algılayabilir; özellikle @tool koduna dikkat edin.
- ZIP’te bu oturumun paylaşılmış taslağı değil, önizlemenin alındığı sıradaki proje kaynakları ve asıl project.godot bulunur. Gizli ayar ve anahtarları kontrol etmeden arşivi başkalarına göndermeyin.

## Doğrulama · Windows / Godot 4.7.2

- **npm run test:workbench**: 23 test. 2D ve 3D kurucu, sahne örnekleme, geçersiz yollar ve özellikler, döngü, salt okunur kaynaklar, yeni adlar, çakışma, geri sarma, paket geri alma, sayfalama ve özel ayar metninin paylaşılmaması. Yeni bir oyunu arşivleyip ayrı dizinde başsız Godot ile çalıştırma.
- **npm run test:agent**: geçici Pi’da gerçek worker ve senaryolu test sağlayıcısı. Diğer oturum ve izin öncesi erişim reddi, projeyi okuma, iki dosyayı hazırlayıp onaya sunma, yetki kaldırma, reddetme, uygulama ve geri alma. Normal read, edit, write, bash ve iç içe write kısıtları.
- **npm run test:projects**: izole gerçek Pi ve başsız Chrome. Boş proje, bağlı oturum, ayrı onay, gönderilmemiş istek, 5 dosya, onay öncesi değişmeyen disk, güncellenen sahne listesi, iki yönde bağımlılık gezintisi, ZIP, ayrı pilot sahnesi, ana sahnede sağ ok ile gerçek oyun hedefi, tam geri alma.
- **Yörünge Postası**: ayrı bir model agent’a Türkçe oyun tarifi, boş 640×360 başlangıç ve beklenen kontrol koşulları verildi. Aynı workbench işlevlerini izole komut bağdaştırıcısı üzerinden kullanıp altı dosya tasarladı. Web fontundaki iki eksik yön simgesi daha sonra metinle değiştirildi. İşlemler [test vektöründe](../test/orbit-post.json). STUDIO_ORBIT=1 ONLY_WORKBENCH=1 ile test:projects: bu vektör gerçek Pi araç sözleşmesi ve Review arayüzünden tekrar geçti; girişler yalnızca oyuncu tuşlarıydı. [Erken varış](orbit-early.png) 000, [teslimat](orbit-won.png) 100 ve Victory, [R ile sıfırlama](orbit-reset.png) 000. ZIP’teki 7 dosya örnekle bayt bayt eşit. Geçici klasörde Godot --headless --import ve çalıştırma hatasız. Bu tek örnek, canlı sohbet modelinin her tarifi bitireceği garantisi değildir.
- **test:tree**: GPU destekli izole Chrome’da 50’şer tıklama. Satır ve Inspector DOM görünümüne kadar p50/p95: 2.000 node 9,5/14,2 ms; 10.000 node 9,1/13,7 ms. Ağır bir oyun veya fiziksel ekran gecikmesi ölçümü değildir. macOS kurulumu/işlemleri henüz doğrulanmadı.
