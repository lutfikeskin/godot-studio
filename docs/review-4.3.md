# Godot Studio · Faz 4.3 sonrası düzeltmeler

**R01–R12: 12/12 düzeltildi ve regresyon testleri geçti.** Eski sürümde gözlenen hatalar aşağıda kapanış sonuçlarıyla birlikte kayıtlıdır. Windows, Godot 4.7.2, Pi Node 26.15.1, geçici Pi sunucuları ve başsız Chrome. Deneylerde gerçek kullanıcı projelerine yazılmadı.

## Godot'a teslim edilen oyun

Eski sürümde aynı ext_resource satırında pilot.tscn yolu ve original.tscn kimliği bir aradayken Web taslak sürümü hareketli Pilot’u, temiz Godot içe aktarımı hareketsiz eski nesneyi yüklüyordu. Yeni kontrolde çelişki hem testten hem paket önerisinden önce reddedildi, 3 hak da kaldı. Testte UID düzeltmesi taslakta ayrı ve görünür bir düzenlemeydi; sunucu kimlikleri kendiliğinden değiştirmiyor.

| 2,15 sn sağ ok | Studio | İndirilen ZIP'ten temiz Godot |
|---|---|---|
| Önce, çelişkili referans | x=600, Victory | x=96, Victory yok |
| Sonra, aynı çelişki | Test ve öneri reddedildi | Uygulanmadı |
| Sonra, referans düzeltilince | x=600, Victory, “Signal found!” | pilot.tscn, x=600, Victory, “Signal found!” |

Ayrı bir senaryoda ana sahne ayarı doğrudan UID idi. Review → uygula → kaynak ZIP’i → boş klasöre aç → başsız Godot --import → ana UID’yi çöz → instantiate zinciri z_main.tscn → b.tscn ve x=9 sonucunu verdi. Yalnız içe aktarma çıkış koduna bakılmadı.

[Taslak testi](review-4.3-passed.png) · [SpinBox sonrası açık önizleme](review-4.3-spin.png)

## Kapanış ölçütleri

| Bulgu | Düzeltme ve tekrar testi |
|---|---|
| R01 | Metin sahne/kaynak kimliği ile yol birlikte doğrulanıyor. Bağlantı sorgusu çelişkili hedefe resolved demiyor. Taslak testinden, submit, kaynak ZIP’i ve seçili sahne paketlemesinden önce kontrol. test/uid.test.mjs ve test/review-play.mjs. |
| R02 | Ana UID’nin tek bir sahneye çözülmesi ve aynı sahnede korunması gerekli. Başlık kaybı, değişikliği, yinelenen UID ve yorumdaki sahte eşleşme engellendi. Yolla belirtilen ana sahne geçiyor. test/uid.test.mjs. |
| R03 | Diskteki dizinin aygıt ve dosya kimliği ilk kopyaya, çakışma kontrolüne ve Undo kaydına bağlı. Aynı içerikli başka kopyaya yalnız dosya ekleyen paket dahi yazılmadı. Uygulama sırasında taşınan dizin ve aynı dosyayla değişen kök de denendi. test/commit-review.test.mjs. |
| R04 | SpinBox’ın dahili metin alanı ve okları genel kontrole seçilir; sahne açık ve sonraki seçim çalışır. Gerçek Godot ve Pi tarayıcısında doğrulandı. test/scene.test.mjs ve scripts/project-test.mjs. |
| R05 | Örtüşen yerel transform yazımları son ayara uyar. Gerçek Godot önceden +57,29578° ve Y=50 okurken artık −45° ve Y=−4, ölçek Y=3 okudu. Satır yorumları ve script sırası korundu. test/scene-build.test.mjs. |
| R06 | Motor tanısında “error” alt dizisine değil hata önekine bakılıyor. “WARNING: No errors detected” testi kesmedi. Gerçek parse hatası satır 2 ile hata, sıfır hız x=96 ile başarısızlık, düzeltilmiş oyun başarı olarak ayrıldı. test/trial.test.mjs ve tarayıcı. |
| R07 | Uygula ve Undo emekliye ayrılan dosya kimliğinin yazma kanıtını iptal ediyor. Onaylı eski kopya okunabilir ama onunla ikinci bir öneri hazırlanamaz. Yeni önizleme ve onay gerekli. test/review-desk.test.mjs. |
| R08 | Kilit ile tek betik önerme uygunluğu ayrı. Proje Review, bekleyen öneri, Undo veya salt okunur kaynakta analiz seçeneği korunuyor. Sunucu ve arayüz aynı uygunluk bilgisini kullanıyor. test/review-desk.test.mjs. |
| R09 | Aynı Windows yolu için yazım eşleşmesi tek başına izin vermiyor. Yerel cihaz ve fiziksel klasör doğrulanıp diskte açılıştaki kanonik konum kullanılıyor. Oturum yetkisi oturumun gerçek yoluna bağlı. Harf durumu Pi worker üzerinden; ayraç ve son çizgi Pi sözleşmesinin izin verdiği sunucu katmanında sınandı. test/review-desk.test.mjs. |
| R10 | Aynı PackedScene iç içe kullanıldığında çocuk veya üst düğüm, eş örnek diye ikinci kez gönderilmiyor. İki yöndeki alıntı ve paylaşım tekil. test/scene.test.mjs. |
| R11 | Aynı yapısal sürümdeki script değişiklikleri açık ve hazırlanan dizinlere yansıyor. Play → Inspect gerektiğinde eski dizini bırakıyor; ekranda olmayan düğüm de sonraki aramada doğrulandı. Normal seçimde tam ağaç aktarımı yok. test/outline.test.mjs, test/scene.test.mjs. |
| R12 | Tek betik işlemi ikinci taramada geçici dizini saymıyor; önceden doğrulanan hedefin bayt ve dosya kimliğini yeniden denetliyor. 2.048 girişte Undo başarılı. test/commit-review.test.mjs. |

## Tekrar çalıştırma

- npm run lint, npm run check temiz. npm run test:library 12, test:transactions 6, test:workbench 36, test:playtest 23, test:scenes 39, test:display 2, test:agent 7, test:page 1. **126 geçti, 0 başarısız, 0 atlandı.**
- Ayrı 121 saniyelik Pi worker tekrarında bekleyen öneri iptal edildi; oturum koruması kullanıcının çıkışına kadar sürdü. Bu tekrar sayıya eklenmedi.
- Git Bash: STUDIO_TRIAL=1 npm run test:projects · STUDIO_REVIEW_FIXES=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects · STUDIO_ORBIT=1 STUDIO_TRIAL=1 ONLY_WORKBENCH=1 npm run test:projects. Ek teslimat/yeniden başlatma senaryosu, ekranlar arası gezinti, Apply ve Undo geçti.
- npm run test:viewport ve test:tree geçti. RTX 3060 Ti, her boyutta 50 seçim. 2.000 düğümde p50/p95 10,5/14,7 ms; 10.000 düğümde 10,5/14,6 ms. DOM ≤48 satır. Ölçüm seçili satır ve Inspector'ın DOM'a yansımasıdır, fiziksel giriş gecikmesi değildir.

## Sınırlar

Desteklenen düz metin .tscn/.tres başlıkları ve sabit yollar. Script ve shader .uid yan dosyaları taranmaz. Web örneğinde editörün UID önbelleği yok; Godot doğru eşlenmiş sahneyi yol üzerinden açarken de uyarı yazabilir. Temiz yerel içe aktarım testi bu yüzden ayrıca var. Dosya işlemleri harici yarışlara karşı çok noktada doğrulanır, işletim sistemi düzeyinde atomik değildir. İşlem sırasında kök taşınırsa yerine konan klasör üzerinden temizlik yapılmaz, kurtarma bilgisi verilir. macOS ve gerçek kullanıcı oyunları sınanmadı.
