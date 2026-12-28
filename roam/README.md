# Godot Studio

**Home → Godot Studio**. Pi Roam içinde, seçtiğiniz küçük Godot 4 projelerini gerçek Godot 4.7.2 WebAssembly / WebGL 2 motoruyla inceleyin. Yerel proje özellikleri, yalnız oturum açmış Pi sahipleri için. MCP, haricî Godot eklentisi veya yerel Godot kurulumu gerekmez.

- **Proje aç:** Bu cihazdaki klasörü veya project.godot yolunu belirtin. Sahneleri bul kod çalıştırmaz. Bir .tscn seçip yalnızca güvendiğiniz projeleri çalıştırın. Sahne duraklatılır; ilk yüklemedeki kod, örneğin _ready(), ve duraklamadan bağımsız kod çalışabilir. Güvenilmeyen projeler için uygun değildir.
- **Yeni oyun:** Mevcut bir üst klasörde yeni isimle 2D Körfez, 3D Plato, Boş 2D veya Boş 3D oluşturun. Bu işlem diske standart Godot 4 dosyaları yazar. Aynı isimli bir klasör veya başka bir oyunun içi kabul edilmez. Projede Studio köprüsü tutulmaz.
- **Son projeler:** İsim değil bu cihazdaki klasör eşleştirilir. Bulunamazsa özel bir Pi projesi açılır. Tarayıcı son 20 proje kimliğini ve son sahne/oturum tercihlerini kullanıcı bazında tutar; yalnız hâlâ erişilebilen Pi kayıtları gösterilir. Oturum geçmişi Pi’dadır. Normalde yeni oturum ilk mesaj gönderilirken oluşur. Boş bir sohbette alıntı eklemek için **Projeye bağlı oturum aç** ile doğru klasörde bir oturum oluşturun. Bu adım mesaj göndermez; ilk mesaj alanındaki diğer metinler taşınmaz.
- **Inspect:** Tıklayın veya ağaçtan seçin. 2D’de orta tuşla kaydırın. 3D’de orta tuşla döndürün; Shift ile kaydırın; sağ tuş ve WASD ile dolaşın. Tekerlekle yaklaşın. 2D/3D konumunu girip Enter’a basın. Geri alma Inspect süresince geçerlidir. Yalnız düzenlenen ekseni geri alır; değer sonradan değişmişse eski konumu zorla yazmaz. Sahne değiştirmek, projeden ayrılmak veya yenilemek geçici değişiklikleri siler.
- **Sahne ağacı:** Ok işaretleri yalnızca dalları açıp kapatır. Yanındaki sayı doğrudan alt düğüm sayısıdır. Tıklanan nesneye giden yol açılır. Üstteki yol çubuğundan bir üst düğüme, Inspector listesinden bir alt düğüme geçin. Aramada aynı adlı sonuçlar kendi dallarında kalır. Ok tuşlarıyla dolaşıp Enter ile seçin. Alıntıda ilk 12 doğrudan alt düğüm ve aynı PackedScene kaynağından gelen ilgili örneklerin en fazla 4 yolu ayrıca belirtilir.
- **Play:** Klavye kontrolü için oyun alanına tıklayın. 2D başlangıç sahnesinde yön tuşlarını kullanın. Inspect aynı oyun durumunu duraklatır.
- **Alıntıla:** Projelerde sabit bir önizleme açar; Taslağa ekle, seçili düğümün o andaki bağlamını Pi mesaj alanına ekler. Seçim ve alıntı mesaj göndermez. Proje verisini göndermeden önce metni ve hedef oturumu kontrol edin.
- **Relay Point:** Demo da alıntıyı önce önizlemede gösterir. Bağımsız bir oturumda uygulamayı açtığınızda demo gösterilebilir; ev simgesi proje kitaplığına döner.

## Agent’a sınırlı kare paylaşımı

Varsayılan olarak kapalıdır. Mevcut proje oturumunda **Alıntıla → Agent araçlarıyla paylaş…** ile okunacak verinin tamamını önizleyin. **Kareyi paylaş · 2 dk** düğmesi, bu oturumdaki ana agent’ın aşağıdaki iki araçla söz konusu kareyi hemen okuyabilmesine izin verir. Mesaj göndermez veya agent’ı başlatmaz. Yalnızca metin göndermek için bu izin gerekli değildir.

- **tree:** Hedef node, doğrudan ebeveyn, en fazla 12 çocuk ve aynı kaynağın 4 benzer örneği. Bu, bütün sahne değildir.
- **inspect:** Aynı çalışma kimliği, kare numarası ve node kimliğiyle paylaşılan bir nesnenin bilgileri. Script yolu bulunabilir ama bu iki araç kaynak içeriği, ekran görüntüsü, dosya sistemi veya oyun komutlarına erişemez.
- **Erişimi kapat** yeni okumaları keser. Play, sahne veya oturum değişikliği de bağlantıyı bırakır. Sunucudaki yetki en çok 120 saniyedir. Aynı oturumu başka sekmede paylaşmak için öncekini kapatın. Paylaşım sırasında yapılan yeni seçimler bu veriyi değiştirmez.
- İlk paylaşımda bu oturumda **Godot Studio** adlı bir Pi araç bağlantısı oluşturulur; bağlantı kaldığı sürece araçlar listelenebilir. Paylaşılan içerik bu kayda yazılmaz. Agent’ın daha önce okuduğu sonuçlar Pi geçmişinden geri alınamaz. Pi’ın mevcut kodlama araçlarının izinleri Godot Studio’dan bağımsızdır.

## GDScript için ayrı izin

1. Kare paylaşımından sonra, hedefin doğrudan bağlı bir .gd dosyası varsa **GDScript’i önizle** ile adı ve tüm metni inceleyin. Bu işlem agent’a dosya erişimi vermez. Gizli bilgileri kontrol edin.
2. **Bu kodu agent ile paylaş** → yalnızca bu önizlenmiş kopya, karenin **kalan** süresince ana agent’ın **source** aracıyla okunabilir. Süre yenilenmez. Kaynak dosya değişse veya başka bir düğüm seçilse bile paylaşılan kopya değişmez. Okunan metin Pi geçmişinde kalabilir ve model sağlayıcısına gidebilir.
3. **Öneri isteğini taslağa ekle** kaynak metnini değil, hedef kimliğini, sürüm özetini ve inceleme isteğini ekler. Düzenleyip kendiniz gönderin. İstek davranış açıklaması, satır referansları, gerekirse küçük bir diff ve oyun içi sınama adımları ister. Bu analiz isteği yalnız sohbet içindir; Studio agent araçları dosyaya yazamaz. Bir öneriyi gerçek dosyaya uygulamak için aşağıdaki Review adımları gerekir.
4. **Kod erişimini kapat** kareyi açık bırakır. **Erişimi kapat** ikisini birden kapatır. Süre veya bağlantı sona erince yeni paylaşım gerekir.

Yalnız çalıştırılan pakette bulunan, en fazla 24 KiB'lık geçerli UTF-8 dış GDScript dosyaları desteklenir. Proje açıldıktan sonra dosya değiştiyse veya kaynak kimlikleri eskidiyse sahneyi yeniden açın. Satır içi betikler, üst düğümden tahmin edilen betikler ve çalışma anında oluşturulmuş sahipsiz hedefler paylaşılmaz.

## Review · tek dosya

1. Kodunu paylaştığınız hedefte **Review ile düzenleme hazırla… → Review’ı etkinleştir**. Bu oturumda Godot Studio dışındaki yeni agent araç çağrıları siz çıkana kadar engellenir. Devam eden işleri önce durdurun. Bu bir işletim sistemi kilidi değildir; başka oturumları veya harici editörleri durdurmaz.
2. **Değişiklik isteğini taslağa ekle** ile başlayın. Ne istediğinizi ekleyip kendiniz gönderin. Agent'ın **propose** aracı onaylı GDScript’te benzersiz tam satırlardan oluşan tek bir bloğu değiştirmeyi önerebilir. Öneri yalnız bellektedir.
3. **Farkı incele** ile klasör, dosya, hedef, satırlar ve sürümleri inceleyin. **Reddet** yazmaz. **Dosyaya uygula** gerçek .gd dosyasına yazar. Paylaşılan betiği kullanan diğer nesneler de etkilenebilir. Yeni kod otomatik çalıştırılmaz. Sınamak için yalnızca güvendiğiniz kodda **Sahneyi yeniden aç**.
4. Kod veya kare izni bittiğinde bekleyen öneri iptal edilir. Kilit ve varsa geri alma kaydı kalır. **Geri alma → Dosya değişikliğini geri al** diskteki son işlem hâlâ aynı sürümse önceki baytları geri yükler. Bu, Inspector’ın geçici konum düzenlemesinden ayrıdır.
5. Kilidi kaldırmak için agent’ın bitmesini bekleyin ve **Yönet → Review’dan çık** seçin. Uygulanan düzenlemeyi koruyarak çıkmak geri alma kaydını silmeniz için ayrıca onay ister. Kilit ve tek geri alma kaydı sunucu belleğindedir: sunucu/eklenti yeniden başlatılırsa kaybolur; diske yazılan değişiklik kalır. Normal proje yedeğinin yerine geçmez.

**Araç kilidi açık** olması tek başına betik düzenleme izni vermez. Proje Review açıksa veya bekleyen bir işlem ya da geri alma kaydı varsa tek betiği yalnız inceleyebilirsiniz. Uygula ve geri al işlemlerinden sonra eski betik kopyası, izni sürdükçe yalnız okunabilir. Yeniden düzenlemek için kod iznini kapatın, gerekirse sahneyi yeniden açın ve güncel kopyayı inceleyip paylaşın.

Bu ilk sürümde Auto yoktur. Yeni kodun doğruluğu veya derlenmesi garanti edilmez. Yerel, sabit bağlantı destekli dosya sistemi gerekir. Çakışma veya kurtarma uyarısında editördeki ve diskteki sürümleri kontrol edin.

## Proje Review · oyun tarifinden tek pakete

1. **Yeni oyun → Boş 2D / Boş 3D** standart bir project.godot ve bir main.tscn oluşturur. Alternatif olarak mevcut küçük bir projeyi açın. Agent panelinde proje oturumu yoksa **Boş oturum aç**. Proje Review kurmadan gönderilen normal Pi mesajları bu korumayı etkinleştirmez.
2. Inspect’te **Projeyi incele** → bir kaynağı seçin. **Kullanır / Kullanan** ile örneğin ana sahneden pilot sahnesine, oradan GDScript’e ve geri gidin. Bu, diskteki kaynakların o anki kopyasıdır. Bu adım veri paylaşmaz.
3. **Proje Review’ı başlat · 15 dk** kare ve tek betik izninden ayrıdır. Onaylarsanız bu projedeki listelenmiş **tüm metin kaynakları**, aktif ve ana sahne adları ile ekran boyutu bu oturumun ana agent’ına açılır. Sırları kontrol edin. Okunan içerik model sağlayıcısına gönderilebilir ve Pi geçmişinde kalabilir. Ayar dosyasının metni agent’a açılmaz. Oturumun diğer yeni araç çağrıları Review’dan çıkana kadar kısıtlanır; önceden başlayan işler durmaz.
4. **Oyun tarifini taslağa ekle** → kendi tarifinizi ekleyin ve siz gönderin. Agent **project** ile kaynakları, bağımlılıkları ve taslak dosyaları okur; **stage** ile sahne, instance, node, özellik ve betikleri bellekte düzenler. **submit** paketi incelemenize sunar. Agent onay veremez, bu araçlar diski değiştirmez.
5. **Farkı incele** → dosya düğmelerinde + yeni dosyayı, ± güncellemeyi gösterir. Her dosyanın tamamını inceleyin. **Reddet** taslağı siler. **Paketi uygula** diske yazar, kod çalıştırmaz. Başka bir sahneyi seçmek veya **Sahneyi yeniden aç** yeni kodu çalıştırabilir. Yalnızca güvendiğiniz değişiklikleri çalıştırın.
6. Paylaşım **İzni yönet → Proje iznini kapat**, oturum/sahne değişimi, Play, süre sonu veya uygulamada sona erer. Onaysız taslak silinir; oturum kilidi ve uygulanmış geri alma kaydı saklanır. **Geri alma** sadece bu paketin dokunduğu dosyaları eski içeriklerine döndürür, bu paketle eklenen dosyaları kaldırır. Son sürümlerden biri bile değişmişse işlem durur. Tek kayıt, sunucu belleği ve açık çıkış kuralları yukarıdaki gibidir.
7. **Godot’a aktar**: Godot Proje Yöneticisi’nde oyunun project.godot dosyasını seçin. Alternatif olarak **Projeyi incele → Godot’a aktar → Godot kaynak ZIP’ini indir**. ZIP yalnız bu listedeki kaydedilmiş kaynakları ve sır içerebilen asıl project.godot dosyasını içerir. Taslak, Pi, Studio, eklenti ve haricî varlık içermez. Bu bir çalıştırılabilir oyun dışa aktarımı değildir.

Proje Review sınırları: bir kaynak en çok 128 KiB, bir paket en çok 24 dosya ve önceki/sonraki metinler toplam 192 KiB. Yeni dosyalar proje kökünde basit ASCII isimli .gd veya .tscn olabilir; var olan bu iki tür alt dizinlerde de değişebilir. Ayarlar, genel silme, taşıma ve yeni klasör oluşturma yoktur. Paket geri sarma denemesi yapar ancak güç kesintisine dayanıklı atomik işlem değildir; yedek alın.

### Dosya ve sahne kimlikleri

- İzin ve onay kaydı, proje yolunun yanındaki dosya sistemi kimliğini de kontrol eder. Aynı yoldaki başka bir kopyaya paket uygulamak veya geri almak reddedilir. Taşınan projeyi yeniden açın.
- Ana sahnesi UID ile belirtilen projelerde o kimliğe sahip tek bir sahne olmalı. Düzenlerken sahnenin başlık UID’sini koruyun. Bir sahne örneğinin dosyasını değiştirirken ext_resource kaydındaki UID de yeni hedefle eşleşmeli. Taslağın test edilmesi veya öneri olarak sunulması için uyuşmazlığı açık bir değişiklikle düzeltin. Geçersiz UID nedeniyle reddedilen başlatma test hakkını kullanmaz.
- Bu denetim düz metin .tscn ve .tres başlıkları içindir; .gd.uid gibi yan dosyalar aktarılmaz. Web önizlemesinde editörün UID önbelleği yoktur. Eşleşmesi doğrulanan bir kaynağı Godot yoluyla açarken uyarı yazabilir. Her uyarı hata değildir.

## Agent ile oyun testi · Proje Review

**Ayrı ve başlangıçta kapalıdır.** Projeyi açmak veya kaynakları paylaşmak, agent’ın yazdığı yeni kodun çalışmasına izin vermez.

1. **Projeyi incele → Proje Review’ı başlat** sonrasında, paylaşım penceresinde **Agent ile oyun testi → 3 oyun testine izin ver**. Bu izin, bu proje paylaşımı süresince sonraki taslak sürümleri de dahil en çok üç yeni çalıştırmayı kapsar. Her seferinde ayrı kod onayı çıkmaz. Yalnız güvendiğiniz proje ve agent ile kullanın. **Testi kapat** ile izni kaldırabilirsiniz.
2. **Oyun tarifini taslağa ekle** ile test adımları içeren isteği düzenleyip gönderin. Örneğin: “Sağ okla hedefe git, konumu ve görev yazısını doğrula. Bozuksa düzelt, aynı testten geçir ve tek paket öner.” Başlatmak için agent panelinin bulunduğu Studio sekmesini görünür bırakın.
3. Agent, **playtest** ile seçilen sahneyi ve bağlı metin kaynaklarını bellekteki taslaktan, ayrı bir Godot Web oyununda çalıştırır. Canlı Inspect sahnesine girdi gönderilmez. Sunucu oyun kodunu veya yerel bir komutu çalıştırmaz. Kod, dosyaya yazılmadan önce tarayıcıda gerçekten çalışır. İzolasyon güvenilmeyen kod için tam bir güvenlik garantisi değildir.
4. **report**, mevcut denemenin adımlarını, zamanlarını, gözlenen değerleri ve varsa sınırlı motor hatasını getirir. Bunlar model sağlayıcısına gidebilir ve Pi geçmişinde kalabilir. Otomatik görüntü veya masaüstü paylaşımı yoktur. Hata alırsa agent kalan haklarıyla düzeltilmiş taslağı tekrar sınayabilir. Test sürerken taslak değiştirilemez veya incelemeye gönderilemez.
5. **Farkı incele** penceresinde yalnız sunulan sürümün son testi görünür. Hangi sahne ve hangi beklentilerin doğrulandığına bakın. Test oyunun bildirdiği duruma dayanır; her şeyi doğrulamaz. Testin geçmesi **Paketi uygula** yerine geçmez. Test edilmeyen veya başarısız bir paketi de siz kabul edebilirsiniz.

Sınırlar: Her test yeni oyunla başlar. En çok 24 adım, toplam 15 saniyelik girdi/bekleme bütçesi ve başlatma dahil 45 saniyelik süre sınırı. Yön tuşları, Space, Enter, A–Z, 0–9, sol tık ve bekleme. Kontroller: tam düğüm yolunda varlık, görünürlük, Label/RichTextLabel/Button metni veya dünya konumu. Tuş kombinasyonları, sürükleme, kayıt dosyası veya serbest script çalıştırma aracı yoktur.

## Sınırlar

Küçük, metin tabanlı .tscn, .tres, .gd, .gdshader ve .gdshaderinc kaynakları. En fazla 512 kaynak, toplam 3 MiB, sıkıştırılmış 1,5 MB. Ağaç dal başına 48 satırlık sayfalarla gelir. İlk 2.000 düğüm sınırı yoktur. Arama için en fazla 20.000 düğüm dizinlenir; dizin hazırlanırken sonuçlar eksik olabilir. Seçim en fazla 128 katman ve 1.024 karakterlik yollarla sınırlı. Alıntı seçili düğüm, üstleri, ilk 12 çocuğu ve en fazla 4 eş örneği o anda yeniden okur; dizin tamamlanmadıysa eş örnekler eksik olabilir. Önizlemede sadece seçili sahne, boyut ve giriş haritası gibi temel ayarlar kullanılır. Haricî import gerektiren görsel/ses/model dosyaları, özel sınıf önbellekleri, Autoload, C#, GDExtension ve çoklu viewport desteklenmez. Bu sürüm Web uyumluluk modunu kullanır, oyun sesi kapalıdır. Duraklatılmış Inspect modunda seçimi hızlandırmak için varsayılan 60 Hz fizik saati geçici olarak 120 Hz olur. Duraklatmada da çalışan betikler bu farkı görebilir. Play’e geçmeden önce eski değer geri yüklenir. Çarpışmasız görselleri sahne ağacından seçin. Gizli/çakışan nesneler ve özel kontrol filtreleri tıklama sonucunu etkileyebilir.

İzinli dosyaların içinden açılan sahne ve bulunabilen sabit yol bağımlılıkları geçici pakete alınır. Dinamik yollar, karmaşık ayar sözdizimleri ve çalışma anında hesaplanan kaynak adları desteklenmez. Klasör güveni içerik imzası değildir; yeniden yüklemede dosyalar yeniden okunur. Proje kodu ayrı, opak kökenli bir sandbox içinde çalışır. Pi kimlik bilgileri, kayıt dizini veya genel bir dosya sunucusu sağlanmaz. Bu, güvenilmeyen kod için güvenlik garantisi değildir. Inspector oyun kaynaklarını değiştirmez; normal Pi oturumunun araçları kendi izinleriyle çalışır.

Godot Engine ve üçüncü taraf lisansları: https://godotengine.org/license/
