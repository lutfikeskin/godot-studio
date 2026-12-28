# Godot Studio 0.2 · Kod incelemesi

Canlı 31 dosyalık ağaç sürümündeki kaynakları inceledim. Konumlar düzeltmelerden sonraki inceleme paketine aittir. İlk bulguların ham test çıktıları yerel .cache/review-before-* dosyalarında. Denemeler geçici projeler, headless Godot 4.7.2 ve bağımsız Pi sunucusunda yapıldı. Gerçek hesaptan mesaj, test oturumu veya model çağrısı yok.

## Bulgular

| Öncelik | Kanıt ve etki | Düzeltme / tekrar testi |
| --- | --- | --- |
| Yüksek | Aynı proje içindeki farklı klasörlü bir Pi oturumu RightConsole alıntısını taslağa kabul etti. Kendiliğinden gönderim yoktu. | roam/web.tsx:85,161 gerçek konuşmanın makine ve klasörünü karşılaştırıyor. StartComposer bu bilgiyi dışarı vermediğinden roam/project-view.tsx:132 açık bir kullanıcı işlemiyle doğru klasörde boş oturum oluşturuyor. scripts/project-test.mjs: olumsuz ve olumlu kontrol. |
| Yüksek | [input] arkasındaki açıklamalı özel başlıkta deneme ayarı geçici pakete sızdı. Bu, önizleme kapsamı hatası; dışarı gönderim kanıtı değil. | roam/library.ts:83,282 ayarları bölüm başlıklarında keser, seçilen alanları alır. test/library.test.mjs. |
| Orta | Önceki konumu eskiyen düzenleme kabul edildi. Undo diğer ekseni veya oyun tarafından sonradan değiştirilen değeri ezdi. | bridge/lens.gd:187,212 beklenen değeri, çalışmayı ve hedefi denetler; son değişiklik çakıştığında yazmaz. İki boyutta da test/headless_lens.gd. |
| Orta | Ağaç seçimi eski fare sorgusunu iptal etmedi. Inspect kamerası autoload altında sahneden daha uzun yaşadı. | bridge/lens.gd:80,184 yeni sahnede kamerayı kaldırır ve bekleyen girdiyi temizler. test/scene.test.mjs. |
| Orta | Çalışma sırasında oluşturulmuş sahipsiz node, üst sahnenin kaynağını miras aldı. | bridge/scene_probe.gd:44, roam/protocol.ts: kaynak yerine geçici etiketi. Bu, kalıcı bir düzenleme için yeterli kimlik kanıtı değildir. |
| Orta | İkinci alıntı diğer oturumun önizlemesini değiştirebiliyordu. Demo önizlemeyi atlıyordu. | roam/studio.tsx:236,435 oturuma göre bağımsız metin ve manuel ekleme. test/roam.test.ts ve scripts/project-test.mjs. |
| Orta | Kullanılmayan sahnedeki eksik PNG başka bir sahneyi engelledi. | roam/library.ts:225,248 izinli dosya listesinden sabit yolları takip eder. Diğer kaynaklar önizlemeye gitmez. Dinamik yollar ve tam Godot sözdizimi desteklenmez. |
| Düşük | project.godot adıyla oluşturma boş klasör bıraktı. | roam/library.ts:197 klasör açmadan reddeder. |

## Performans ve açık sınırlar

- FPS sayacının her güncellemede tüm Studio ağacını yeniden çizmesi kaldırıldı. Motorun tam anlık görüntü üretme maliyeti halen yüksek. test/snapshot_bench.gd: ısınma sonrası 9 ölçüm, düz Node2D ağacı, yerel headless Godot, yayın ve JSON dahil; WebAssembly, ağ ve React hariç. 100 düğümde medyan 3,56 ms, 1.000'de 42,64 ms, 2.000'de 88,87 ms / 622.860 ASCII karakter. Bunlar oyun FPS veya input-to-photon ölçümü değil. Otomatik yenileme en çok 4 Hz ama tek uzun kare hâlâ takılabilir. Sonraki aday: sürümlü ağaç farkı ve hedefli Inspector güncellemeleri.
- Sahne paketi oturum açmış Pi sahibi içindir. HTTP varlıkları tek kullanımlı erişim ister. Ayrı opak çerçeve ve MessagePort korunur. Yeni proje yaratmak dışında inceleme proje dosyasına yazmaz. Proje güveni klasör içindir; içerik sabitlemesi, eşzamanlı yerel disk değişikliğine karşı eksiksiz koruma ve güvenilmeyen kod garantisi değildir.
- Standalone sunucu, demo ve Windows yerel yakalama laboratuvarı dağıtılan proje çalışma yolundan ayrıdır. Bu tur yerel D3D yakalama ve macOS yeniden denenmedi. Demo yapısı statik varsayılır. Pi'ın kendi kodlama araçlarının yetkileri Studio'nun izinleriyle sınırlanmış değildir.
- npm run build, lint, check, test:display (2), test:library (10), test:scenes (10), test:viewport, test:page, test:projects geçti. Son proje koşusu 31 dosyalık dağıtım adayında, kaynakların değişmediği ve sayfa hatası olmadığı denetlendi. Canlı paket: dokuz dosya güncellendi, 31 SHA-256 eşleşti; .cache/previous-review-G6Kgu6 yedeği, .cache/release-review.hashes.json. Pi Apply 8 sadece lutfy.godot, yeniden başlatma gerekmedi.
