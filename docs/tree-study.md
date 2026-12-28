# Godot Studio · Sahne ağacı ve WebGPU araştırması

**Karar önerisi: React’i ve mevcut oyun görüntüleyicisini koru; tek node’a bakmak için bütün sahneyi taşıma.** Çizim motoru seçimiyle nesne bilgisinin aktarımını iki ayrı karar olarak ele al. Bu çalışma izole bir laboratuvar prototipidir; yüklü eklentide yeni köprü etkinleştirilmedi.

## Ne ölçüldü?

Windows, RTX 3060 Ti, Godot 4.7.2 (ed1daf0bf), headless Chrome 159.0.8154.113 ve Node 26.15.1. Web deneyi mevcut tek iş parçacıklı WASM şablonunu, CSP’li opak iframe’i, MessagePort’u, React’in production derlemesini ve Studio’nun NodeTree bileşenini kullanır. Pi kabuğu, sohbet, Inspector formu ve gerçek bir oyunun çizim yükü yoktur. Geçici sunucu sadece 127.0.0.1 üzerinde, geçici bir profille açılır. Kişisel proje veya canlı oturum kullanılmaz.

### 1. Gerçek tarayıcı tıklaması → seçili satır DOM’da

Playwright, Godot canvas üzerinde iki ayrı 2D Area2D hedefini sırayla tıklar. Hedefler ağacın sonundadır; 10.000’de ikisi de ürünün bugünkü 2.000 sınırının ötesindedir. Girdi Godot’a gider, sonraki fizik adımında mevcut Probe.pick çalışır. Her sonuçta doğru yol, kimlik tutarlılığı, konum, iki çocuk ve toplam kardeş sayısı kontrol edilir. Kısa yol isabetin zaten verdiği açıklamayı kullanır; aynı pakette hedefin içinde bulunduğu 48 çocukluk pencereyi ve hedefin iki çocuğunu getirir. Referans uygulamada Lens.publish çalışır.

Her satır 50 tıklama. Her 25 örnek öncesinde iki ısınma tıklaması. 2.000’de sıra tam → kısa → kısa → tam. Başlangıç iframe pointerdown gözlemi, bitiş ana sayfada senkron React güncellemesi ve yerleşim okuması. Tarayıcının girdi öncesi kuyruğu, monitörde pikselin görünmesi, iframe dışındaki Pi maliyeti ve fiziksel input-to-photon ölçülmez.

| Toplam node | Yöntem | DOM satırı | Medyan | p95 | En uzun |
|---:|---|---:|---:|---:|---:|
| 2.000 | Tam paket + mevcut ağaç | 2.000 | 136,0 ms | 154,2 ms | 183,1 ms |
| 2.000 | Hedef + pencere | 51 | 10,8 ms | 21,7 ms | 25,4 ms |
| 10.000 | Hedef + pencere | 51 | 10,8 ms | 20,2 ms | 23,9 ms |

Bu düzende medyan 12,6 kat iyileşti. **p95 hâlâ 60 Hz’deki tek kare süresinden yüksek.** Bu sonucun tamamını UI kazancı saymak doğru değil: tam yolda veri React’e ulaşana kadar medyan 99,0 ms, kısa yolda 8,9 ms geçti. Ana sayfadaki React+yerleşim adımı 32,9 → 2,4 ms. Aşamaların medyanları toplanmaz. İlk bağımsız denemede son sayfada daha az satır vardı (30 ve 14): 2.000’de 145,1 → 10,2 ms, 10.000’de 11,5 ms. Sonraki ölçümde son pencereyi bilerek 48 kardeşle doldurduk. İlk pilotta odağın geri gelmesi test düzeneğinde yanlışlıkla sahne oluşturma komutu sayıldı; veri kaydından önce komut ayrıştırması düzeltildi.

### 2. Veri ve arayüz işini ayıran deney

Bu tablo tıklama deneyi **değil**. Isınmış tarayıcıda ana sayfadaki istekten ağaç DOM güncellemesine kadar. Her yöntem 25 örnek; ilk 2 hariç. İki nesne arasında geçiş. İlk sayfa ve varsa tam ağaç önceden okundu. Kısa yolda gereken detay veya satırların aitliği ayrıca kontrol edildi. Mevcut ve kısa yolda veri kapsamı aynı değildir.

| 2.000 düz Node2D | Medyan / p95 | Açıklama |
|---|---:|---|
| Tam veri, tam ağaç | 133,4 / 164,6 ms | 628.880 ASCII bayt |
| Tam veri, sadece 48 çocuk satırı + kök | 104,3 / 119,6 ms | Verinin tamamı okunup doğrulandı, sonra kesildi |
| Tek detay, önceden alınmış tam ağacı yeniden çiz | 35,9 / 45,5 ms | 2.000 DOM satırı |
| Tek detay, önceden alınmış dar ağaç | 2,9 / 4,3 ms | 397 bayt, 49 satır |
| Tek detay + aynı yanıtta yeni 48 satır | 3,3 / 4,8 ms | 3.417 bayt |
| Tam veri, JSON anahtar sıralaması kapalı | 131,0 / 151,4 ms | Yapısal sorun değişmedi |

Karma 2.000 sahnesinde (2D, 3D, Control, script ve sinyal; çoğu dal kapalı) ilk yöntem 121,7 ms, yalnız arayüzü daraltmak 123,5 ms, detay + 48 satır 3,4 ms. Küçük farklardan kesin sıralama çıkarılmamalı. 10.000’de mevcut tam işlem zaten kesildiği için geçersiz bir tam ağaç karşılaştırması yapılmadı.

### 3. Önceki 89 ms nereden geliyordu?

Mevcut Lens.publish ve Probe.snapshot test paketinde kronometrelendi. Üretim kaynakları değiştirilmedi. Yerel headless Godot’ta 2.000 düz node: tarama ve nesne açıklamaları 31,45 ms, köprü biçimine dönüşüm 15,20 ms, JSON 31,98 ms, fonksiyondan dönüş ve geçici verinin bırakılması yaklaşık 9,24 ms. Toplamın medyanı **87,74 ms**. Önceki 88,87 ms ile tutarlı. Bu aşamaların hiçbirinde React yok.

Web’de aynı tam paketin üretimi ve JS’e teslimi 99,4 ms; 31,5 ms tarama, 14,7 ms ikinci biçim, 32,4 ms JSON, 14,9 ms teslim, 6,6 ms dönüş dahil. JS içindeki JSON.parse ve postMessage çağrıları teslimin içinde. Saat hassasiyeti nedeniyle 0,1 ms altı Web süreleri kesin değildir.

- Godot var_to_bytes ile tam veri Web’de medyan 65,0 ms ve 1.076.356 bayt. Bu, **ikili veriyi aktarmadan ve çözmeden** elde edilen iyimser sınır; JSON’a karşı tam bir taşıma karşılaştırması değil. Engine’in 4.7.2 JavaScriptObject çağrı yolunda PackedByteArray doğrudan bir JS ArrayBuffer olarak çevrilmiyor.
- Tüm ağacın yalnız kimlik, ad, tip ve çocuk sayısından oluşan ön sıralı dizisi bile 2.000’de 10,8 ms; 10.000’de 42,4–45,0 ms. İlk açılış, arama ve kurtarma için parçalara bölünmeli, tıklama sırasında hazırlanmamalı.
- 50 ekleme ve 50 kaldırma + tek sayfa okuma testinde Web üretim medyanı düz 2.000’de 1,6 ms; düz 10.000’de 2,0 ms. Bu, kısa süreli ve nihai durumu değişmeyen yapay bir dalga. Sürekli yüksek hareket için güvence değil.
- Karma sahnede tek hedef + ebeveyn + ilk 12 çocuğun nesne açıklamasını üretip iletme süresi 2.000’de 1,0 ms, 10.000’de 1,2 ms. Diğer sahne örneklerini bulma, metni oluşturma veya agent’a gönderme dahil değil.

## Teknoloji kararı

| Seçenek | Değerlendirme |
|---|---|
| Godot WebGL 2 + React + küçük, sürümlü cevaplar | **İlk tercih.** Harcanan işi azaltır. Ortak düğüm verisi, Inspector ve agent yetkilendirmesi ayrı kalır. |
| React yerine ham DOM, başka bir UI kütüphanesi veya WebGPU ile özel liste | UI payını azaltabilir ama Godot’un ürettiği tam paketi ortadan kaldırmaz. GPU tabanlı liste, metin, erişilebilirlik, odak, klavye ve Pi tema davranışını ayrıca gerektirir. |
| WebGPU ile Godot sahnesini çizmek | Deneyde tarayıcı ve izole iframe ayrı ayrı WebGPU adapter döndürdü. Ancak Godot 4.7.2’nin resmi web dışa aktarımı Compatibility/WebGL 2 kullanıyor. WebGPU bir ayar değişikliği değil. Ayrı bir renderer/fork maliyeti bu CPU sorunuyla gerekçelendirilemez. WebGPU hız testi yapılmadı. |
| Worker / SharedArrayBuffer | Daha sonra aramayı veya sabit veri işlemeyi boşaltabilir. Godot’un etkin SceneTree’sini işçi thread’den güvenle tarama çözümü değil. Mevcut çerçevede worker-src none. Güvenlik politikalarını değiştirmeden önce gerçekten ihtiyaç gösterilmeli. |
| GDExtension, C++ veya özel WASM modülü | Güçlü aday, ancak önce iş miktarını düşür. Web’e özgü derleme, ek dışa aktarım ayarları ve izolasyon gereksinimleri bulunuyor. Bunlar ölçülmedi. |
| Native Godot + ayrı kontrol kanalı | Forward+ gibi uyumluluk ihtiyaçları için deney hattı kalsın. Aynı tam tarama native’de de 87,74 ms. Eski [720p deneyinde](viewport-720p.md) video yolunun ek gecikmesi vardı. |
| Yalnızca .tscn veya statik dizin | Arama ve kaynak eşlemesinde yardımcı. Runtime oluşan/silinen nesnelerde canlı motorun yerini alamaz. |

## Önerilen yön değişikliği

1. **Godot tek doğruluk kaynağı.** İlk yanıt yalnız kök, sayaçlar ve görünür pencereler. Açılan dal veya kaydırma için parentId + offset + limit. Fare isabetinde ikinci kez bütün sahneyi ya da seçilen nesneyi okumak yerine isabetle gelen açıklama ve sınırlı yolu kullan. Kapalı dallardan seçimde görünür aralığı seçime taşı.
2. **Modeli ve görünümü ayır.** TypeScript tarafında kimlik anahtarlı kısmi dizin. React’te yalnız görünür satırlar ve küçük taşma payı; satır kimliği, klavye gezinmesi, odak, otomatik açma ve ağaç erişilebilirliği korunur. Node adını ya da satır indeksini hedef kimliği yapma. Prototipte pencere kesiliyor; tam sanal kaydırma henüz geliştirilmedi.
3. **Yapısal ve anlık bilgileri ayır.** node_added, node_removed, node_renamed ve açık dallardaki child_order_changed ile kirli dalları işaretle. Sinyal içinde tekrar tarama yapma. İnceleme ve Play sırasında farklı güncelleme bütçeleri kullan. tree_changed yalnızca emniyet işareti; yapıyı değil sadece konumu değiştirmek bu sinyali tetiklemedi. Seçili konum, görünürlük ve script bilgisi gerektiğinde ayrıca okunmalı. Godot gerektiğinde çocuk önbelleğini yeniden kurar; sayfalama her durumda sabit zaman vaat etmez.
4. **Güvenli geri kazanım.** Her yanıt run + istek sırası + yapı sürümü taşımalı. Eski çalışmayı bırak; sıralama açığı veya yanlış sürümde ilgili dalı tekrar al. Yeniden adlandırma ve taşıma halinde alt yol önbelleğini geçersizleştir. Her yazmada geçerli instance, yol ve beklenen değer tekrar doğrulansın. Kimlikler metin kalsın. Uzun aramalarda ve paylaşılan kaynak eşleştirmelerinde parçalı, zaman bütçeli dizin kullan. Bulunmayan ve henüz taranmayan farklı durumlardır.
5. **Alıntı ayrı ve sabit.** Görünen sayfayı sahnenin tamamı sayma. Alıntı anında motorun aynı karesinden hedef + ebeveyn + en çok 12 çocuk, geçerli dizinden en çok 4 eş örnek al; eksikse belirt. Sonradan önizlemeyi sessizce büyütme. Seçim agent’a veri açmamalı. Var olan açık paylaşım iznini değiştirme.

## Sınırlar ve sonraki karar testi

Bu deney bir protokol önerisini ölçer; kaydırma, arama, sürekli değişen çok derin ağaç, programlı konum değişiklikleri, raycast’li büyük 3D oyun, tam Pi oturumları ve macOS için eşdeğerlik kanıtı değildir. Yeniden adlandırma, yeniden ebeveynleme, sıralama ve silinip aynı yolla oluşturulma kontrolleri iki motorda geçti; tam bir delta uygulayıcısı henüz yok. Gerçek Pi içinde geçici projede aynı koşulları tekrar ölçmeden, yanlış seçim ve eksik alıntı testlerini geçmeden ürünün 2.000 sınırını kaldırma. Önerilen ilk kabul hedefi: 2.000 ve 10.000’de tıklama → seçili satır p95 < 25 ms, yanlış hedef 0; ayrı olarak kare süreleri ve kaydırma ölçülsün.

## Kaynaklar ve tekrar

- [Godot 4.7 web dışa aktarımı](https://docs.godotengine.org/en/4.7/tutorials/export/exporting_for_web.html#webgl-version) · [4.7.2 web görüntü sürücüsü](https://github.com/godotengine/godot/blob/4.7.2-stable/platform/web/display_server_web.cpp#L1134-L1153) · [MDN WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API)
- [Godot debugger: sahne ağacı ve nesneler ayrı istekler](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/debugger/scene_debugger.cpp#L163-L184). Godot’un kendi ağacı da tam gönderilebilir; burada benimsediğimiz ayrım, detay isteminin bağımsız olmasıdır.
- [SceneTree olayları](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/scene_tree.cpp#L151-L172) · [çocuk sıralama](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/node.cpp#L564-L583) · [çocuk önbelleği](https://github.com/godotengine/godot/blob/4.7.2-stable/scene/main/node.cpp#L1786-L1817)
- [Etkin ağaç ve thread güvenliği](https://docs.godotengine.org/en/stable/tutorials/performance/thread_safe_apis.html#scene-tree) · [JavaScriptBridge argüman dönüşümü](https://github.com/godotengine/godot/blob/4.7.2-stable/platform/web/javascript_bridge_singleton.cpp#L212-L243) · [React: harici veri deposuna abonelik](https://react.dev/reference/react/useSyncExternalStore)
- Depo kökünde, mevcut 4.7.2 WASM çıktısıyla: node lab/tree-study/runner.mjs native web clicks. Node 26, Godot 4.7.2, Chrome. Gerektiğinde GODOT_BIN, CHROMIUM_BIN, REPS ayarlanabilir. Sonuçlar .cache/turn/ altına yazılır. Testler yüklü Pi’ı ve oyun projelerini kullanmaz. [Ölçüm özeti ve kaynak hash’leri](tree-study.json). Mikro ölçümlerde diziler medyan ve p95; tıklama ölçümlerinde ayrıca maksimum. ASCII deneme paketinde karakter ve UTF-8 bayt sayısı eşittir.
