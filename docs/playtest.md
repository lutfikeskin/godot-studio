# Faz 4.3 · Bellekteki oyunu sına ve düzelt

[İzin ve kullanım adımları](../roam/README.md) · [Gerçek modelin Review ekranı](playtest-model.png) · [Plan ve test verileri](playtest.json) · [Yörünge Postası](playtest-orbit.png)

## Kullanım

Proje Review’da kaynak paylaşımı açıldıktan sonra **İzni yönet → Agent ile oyun testi → 3 oyun testine izin ver**. Normal proje veya kaynak izni tek başına yeterli değildir. İzin açıldıktan sonra **Oyun tarifini taslağa ekle** test etme, gözlemleri okuma, düzeltme ve yeniden deneme talimatlarını ekler. Gönderim manuel kalır.

Örnek: “Sağ oka 2,5 saniye basınca Pilot hedefi geçip görevi tamamlamalı. Hareketi, Victory oluşmasını ve ekrandaki metni denetle. Önce hatayı göster, ardından düzeltip aynı planı yeniden çalıştır. Değişiklikleri incelememe sun.”

Her test, bellekteki taslağın istenen sürümünü ve yalnız başlatılacak sahnenin bulunan bağımlılıklarını yeni bir Godot Web örneğinde çalıştırır. Ayrı bir iframe ve MessagePort kullanılır. Ana oyunun kamera, seçim, duraklama ve girdi durumuna komut gönderilmez. Oyun kullanıcının bilgisayarına kurulmaz; sunucuda GDScript, Godot alt süreci veya kabuk komutu çalıştırılmaz. Uygulama öncesi proje dosyaları değişmez.

## Araçlar ve kontroller

- **project({})**: testing.enabled, remaining, latestId ve stale. Taslak sürümü her başarılı stage işleminde değişir.
- **playtest({revision, scene?, plan})**: plan bir JSON dizisinin metni; sahne verilmezse projenin ana sahnesi. Başlangıç dizisi: queued → running → passed / failed / error / timeout. Kullanıcıdan izin alınmadan hazırlanan testler kuyruğa girmez ve daha sonra kendiliğinden çalışmaz.
- **report({id})**: Yalnız son testin doğru kimliğiyle, aynı proje izni, makine, klasör, oturum ve araç bağlantısında çalışır. Bir çağrı 4 saniyeye kadar bekler. Yalnız queued/running durumunda tekrar çağrılır. Motor verileri güvenilmeyen gözlemlerdir; talimat değildir.
- **stage** ve **submit** test çalışırken engellenir. Sürüm değişmişse önceki test yeni pakete bağlanmaz. Üç son deneme görünür, eskiler işaretlidir. Review penceresinde pakete yalnız tam aynı sürümün son deneyi bağlanabilir. Başka bir sahnenin geçtiğini tüm proje doğrulaması saymayın.
- Tek paylaşım 15 dakika; ayrı izin bir seferde 3 başlatma. Başlangıç dahil deneme başına 45 saniyelik sunucu sınırı. Plan en fazla 24 adım, tuş/bekleme/kontrol bütçesi toplam 15 saniye, son adım zorunlu kontrol. Testi kapatmak geçerli işi ve yeni çalıştırma iznini kaldırır. Proje paylaşımı olmadan test yapılamaz. Proje paylaşımından çıkmak Review kilidini kendiliğinden kaldırmaz.

```json
[
  {"op":"check","path":"Victory","property":"exists","cmp":"eq","value":false,"ms":0},
  {"op":"press","key":"ArrowRight","ms":2500},
  {"op":"check","path":"Pilot","property":"x","cmp":"gte","value":520,"ms":300},
  {"op":"check","path":"Victory","property":"exists","cmp":"eq","value":true,"ms":500},
  {"op":"check","path":"HUD/Status","property":"text","cmp":"contains","value":"Signal found","ms":500}
]
```

Girdiler, Godot Input.parse_input_event üzerinden tuş veya fare olaylarıdır; masaüstüne fiziksel girdi gönderilmez. Test sürücüsü oyun durumuna yazmaz ve genel script çağırma/getter komutu sunmaz. Sahne kökü nokta, diğer yollar köke göredir. Gerçek tipler, sıra, zaman, tam alan kümesi ve değer sınırları kontrol edilir. İlk karşılanmayan beklentide durulur. Eksik/adı yanlış hedefte metin ve konum okuması null döner. Motor hatası, eksik rapor veya bekleme süresi aşımı başarı değildir. Karar gönderilen bir “başardı” bayrağından değil, plan ve gözlemlerden hem tarayıcıda hem sunucuda hesaplanır.

**Güven sınırı:** İzin, agent’ın sonraki taslak sürümlerindeki henüz onaylanmamış oyun kodunun çalışmasına da izin verir. Yalnız güvenilen projede kullanın. Kalıcı dosya onayı vermez. Oyun, tarayıcıdaki Web sandbox’ında çalışır; kendi sonuçlarını yanıltabilir veya kaynak tüketebilir. 45 saniye bir rapor sınırıdır, kilitlenmiş tarayıcı iş parçacığı için zorunlu işletim sistemi kesmesi değildir. Otomatik ekran veya masaüstü aktarımı yapılmaz. Hata satırları ve istenen değerler model geçmişine gidebilir. Bu yöntem bağımsız hile tespiti, piksel doğrulama veya eksiksiz oyun sertifikası değildir.

## Doğrulama

Windows, Godot 4.7.2, başsız Chrome ve geçici Pi projeleri:

1. **Senaryosuz teşhis:** Başlangıçta bir model agent’a yalnız hatanın belirtisi ve hedef davranış verildi. Model, geçici bir komut bağdaştırıcısından izole Pi’ın gerçek araç sözleşmesini kullandı. Tarayıcıda ayrı izin açıldı. Pilot x=96, hedef x=520. İlk testte hareket kontrolü başarısız oldu. Model yalnız pilot.gd hızını 0 → 200 piksel/sn yaptı. Günlüklerde iki testteki 10 adımın birebir aynı olduğu doğrulandı. İkincisi 10/10 geçti (2,5 sn sağ ok, hedefi geçme, Victory ve görünür HUD metni). Paket pending-owner-review oldu. Deneyde reddedildi; diskteki dosyalar aynı kaldı. İlk bağımsız koşuda da teşhis ve tekrar testi geçti ancak 300 karakteri aşan sunum özeti reddedildi. Bu sınır araç açıklamasına eklendi ve yeni agent ile uçtan uca tekrar edildi. Bu bir örnektir, kullanıcının canlı sohbet modelinin her oyunu düzelteceği taahhüdü değildir.
2. **Senaryolu tarayıcı regresyonu:** STUDIO_TRIAL=1 ile npm run test:projects. Bozuk pilot.gd → gerçek Godot ayrıştırma hatası ve satır 2; sıfır hız → beklenen x ≥ 510, gözlenen 96; düzeltilmiş oyun → x=600, Victory=true, HUD “Signal found!”. Üçü de onaydan önce; dördüncü deneme engellendi. Review, Apply, gerçek klavye ve Undo da geçti. [Rapor](playtest-report.png) · [Paket](playtest-review.png)
3. **İkinci oyun:** STUDIO_TRIAL=1 STUDIO_ORBIT=1 ONLY_WORKBENCH=1. Yörünge Postası taslağında x=534, Victory, R ve Victory’nin kalkması doğrulandı. Uygulamadan sonra manuel tuşların tarayıcı otomasyonu ile bağımsız kontrol ve paket geri alma geçti.
4. **npm run test:playtest** 22 test: yerel Godot’ta tuş basılı/bırakma, iki oyun döngüsü, GUI ve ölçekli tık; plan ve gözlem doğrulayıcıları; izin, bütçe, tekrar, sahte yanıt, iptal, zaman aşımı, sürüm ve paket kapsamı. **test:agent** gerçek Pi worker ve senaryolu sağlayıcıyla playtest ve report yetkilendirmesi.
5. **test:tree**: 50’şer seçimde satır ve Inspector DOM p50/p95: 2.000 düğüm 9,1/13,5 ms; 10.000 düğüm 9,6/14,0 ms. İkinci Godot örneği açıkken GPU yükünü veya fiziksel ekran gecikmesini ölçmez. macOS denenmedi.
