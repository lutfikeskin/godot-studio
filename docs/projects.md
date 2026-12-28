# Projeler · 0.2 · doğrulama

![Proje kitaplığı](projects-home.png)
![2D sahnede Play sonrası Inspect](projects-2d.png)
![3D başlangıç sahnesinde seçim](projects-3d.png)
![Ayrı Pi proje oturumundaki taslak](projects-session.png)

## İşleyiş

1. `roam/project-view.tsx` Pi’ın erişilebilen proje yerlerini ve sabit klasör ayarlarını okur. Kullanıcı seçmedikçe diskte oyun aramaz. Kullanıcının tarayıcısındaki geçmiş bir erişim yetkisi değildir. Aynı cihaz + klasör için görünür eşleşme kullanılır. Eşleşme yoksa kullanıcıya belirtilen özel Pi projesi oluşturulur.
2. `roam/library.ts` oturum açmış Pi sahibi için klasör ve sahne denetimini yapar. Tek yazma işlemi yeni oyun içindir. Hazır projeye dosya eklemez, komut çalıştırmaz. Yerel dosyalar salt okunur; gizli dosyalar, import önbelleği ve iç içe projeler atlanır. Kaynaklar ZIP olarak bellekte paketlenir. Dosya kapsamı, limitler ve uyumluluk için [kılavuz](../roam/README.md).
3. `roam/isolated.ts` + `frame/isolated.js`: hem iframe hem HTTP düzeyinde sandbox. Sabit Godot JS yükleyicisi ve başlangıç kodu dışında proje verisi HTML’e yazılmaz. Pi’ın tek kullanımlık motor URL’sini üst sayfa okur. WASM ve geçici ZIP yalnız beklenen iframe’in MessagePort’u üzerinden aktarılır. Yerel proje URL’si yoktur. Ağ erişimi CSP ile kısıtlıdır; yalnız güvenilen proje açılmalıdır.
4. `bridge/scene_probe.gd` ve `bridge/lens.gd` oyun klasöründe değil bellekte bağlanır. 2D fizik sorgusu / 3D kamera ışını / Godot GUI hit testi, çalışma kimliği + tam sayı kaybetmeyen metin kimlikleri, sahne kaynağı ve örnek kökü, betikler, sinyaller, UI sınırları, görünürlük ve konumlar. Geçici kamera ve işaret katmanı sahneye dahil edilmez. Düzenlemeler yalnız geçerli çalışma ve seçili nesneyle sınırlı. Play sırasında Inspector yazmaz. Alıntı anlık metindir, canlı referans değildir.
5. Oyun ve Pi oturumunun yaşam döngüsü ayrı. Bir oturumu seçmek oyunu yeniden başlatmaz. `SessionFrame` ve `StartComposer` ile Pi’ın kendi mesaj alanı kullanılır.

## Sahne ağacı

![Demo içinde iç içe düğüm ve işaret](tree-relay.png)
![Aynı kaynaktan iki konsol; sağdaki konsolun Shell düğümü](tree-station.png)

- Ağaç, isim veya sahne sahibine göre değil, çalışmadaki düğüm kimliği ve doğrudan üst yola göre kurulur. Kapalı dallardaki bir hedefi sahneden seçmek üst dalları açar. Ok düğmesi, seçimi değiştirmeden dalı açar. Arama eşleşmeleri üstleriyle gösterir ve arama temizlenince önceki görünüm korunur. Yol çubuğundan üste, Inspector üzerinden doğrudan bir alt düğüme geçilebilir.
- Örnek projelerde Godot ağacı değişince en fazla dört toplu otomatik yenileme/saniye; seçim ve düzenleme normal şekilde hemen yanıtlanır. Testte oyuncu girdisiyle eklenen TideFlag, Play sırasında göründü. Seçiliyken kaldırılınca eski Inspector hedefi de temizlendi.
- Relay Point ilk yüklemede gerçek düğüm ağacını verir; sonraki iletiler yalnızca etkileşimli nesneleri ve seçili düğümü yeniler. Kodla üretilen parçalar da incelenebilir, ancak demo konum düzenlemeleri oynanabilir ana nesnelerle sınırlıdır.
- Bağlam, doğrudan alt düğüm sayısını ve en fazla 12 tanesinin ad/tür/betik bilgisini, en yakın üst betiği ve başka bir örnekteki eş konumlu düğüm yollarını içerir. Alıntı anında hazırlanır. Otomatik gönderilmez; ajan için sürekli canlı okuma yetkisi açılmaz.

## İzole test kanıtı

Windows, Godot 4.7.2, Pi Roam 1.12.0, temiz headless Chrome. Bu denemelerde kişisel bir proje açılmadı, modele istek gönderilmedi.

| Komut | Doğrulanan |
| --- | --- |
| npm run test:scenes | 3 test. İki ayrı sahne, gerçek Godot; aynı noktada HUD gizlenince alttaki 3D nesne; 2D örtüşme; ortak kaynağın iki örneği. |
| npm run test:library | 7 test. Hiyerarşi, örnekler ve sınırlı alt düğüm alıntısı. Yeni klasör sınırı, üzerine yazmama, bağlantılar ve gizli yollar, UID ve Unicode, eksik bağımlılıklar ve boyut, sandbox, geçersiz kimlik ve alıntı. |
| npm run test:projects | Gerçek geçici Pi ve yerel kopyalar. Onay öncesi iframe yok. Opak köken ve tek kullanımlık URL; yeniden kullanım/imzasız istekler beklendiği gibi 401. 2D/3D/HUD, alıntı, iki ve üç eksenli konum, undo, ekranlar arası geçiş, gerçek Pi proje oturumuna taslak, yenileme sonrası geri yükleme, aynı klasör tekrar açılınca tek geçmiş, aynı adlı farklı klasörlerde ayrı kimlikler. Yeni 2D ve 3D oyun oluşturuldu. Yön tuşuyla hareket ve duraklama. Kaynak dosyaları önce/sonra aynı. Yakalanan sayfa hatası yok. |
| npm run test:page / test:viewport | Home kartı ve Relay Point eski akışının Pi ve bağımsız tarayıcı kontrolleri. |
| npm run test:display | 2 test. Görünür Windows deneyi için doğru monitör ve yokluğunda iptal. Bu sürüm kontrolleri görünür pencere gerektirmez. |
| npm run build / lint / check | Web derlemesi, Biome, TypeScript ve Pi eklenti kontrolü. |

Doğrulanmayanlar: macOS; büyük ve varlık ağırlıklı oyunlar; taşınmış projeyi yeni dizine geçmişiyle bağlama; oturumun ilk canlı model yanıtı; kalıcı düzenleme ve editör senkronizasyonu. Bu aşama otonom agent oyun testi değildir. Proje kodunda özel gereksinimler varsa Studio yerine Godot Editor kullanın.
