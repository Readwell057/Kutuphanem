# Kütüphanem

Tablet için 3 boyutlu okuma kütüphanesi. Okuma hedefinizi belirleyin, rafınızı kitaplarla doldurun.

## Kurulum (bir kez)
1. GitHub'da yeni, boş bir depo açın.
2. "Add file > Create new file" ile `.github/workflows/derle.yml` dosyasını oluşturun ve `derle.yml` içeriğini yapıştırın.
3. "Add file > Upload files" ile `Kutuphanem.zip` dosyasını (açmadan) yükleyin.
4. "Actions" sekmesinde derleme yeşil olunca "Releases" bölümünden `Kutuphanem.apk` dosyasını tablete indirin.

Güncelleme için yeni ZIP'i aynı şekilde yüklemeniz yeterli.

## Raflar, yedek ve eşitleme
- **Raflar:** her rafa ad verin (örn. "Macera"); ad rafın altındaki plakada görünür. **Rafı göster** kamerayı o rafa götürür.
- **Taşı:** katalog kartındaki **Taşı** ile kitabı başka bir yere koyun; dolu yerle yer değiştirebilirsiniz.
- **Yedek:** Diğer > Yedeği kaydet / Yedekten ekle / Yedekle değiştir.
- **Eşitleme:** Diğer > Cihazlar arası eşitleme. GitHub'da yalnızca "gist" izinli bir anahtar oluşturup her cihazda girin. Kitaplar, raf adları ve hedef kendiliğinden eşitlenir.
- **Windows:** Actions çıktısındaki `Kutuphanem.exe` dosyası (kurulum gerektirmez). İmzasız olduğu için Windows ilk açılışta uyarı gösterebilir: "Ek bilgi > Yine de çalıştır".

## Yakınlaştırma
İki parmakla istediğiniz rafa yaklaşıp uzaklaşın, tek parmakla raflar arasında gezin. **+ / −** düğmeleri de kullanılabilir; **Rafıma dön** başa getirir.

## Arama ve istatistik
- **Kitap ara:** kitap veya yazar adından birkaç harf yazın, sonuca dokunun; kamera kitaba gider.
- **İstatistik:** kayıtlı, rafta, okunan ve okunacak kitap sayıları.

## Notlar
- Kitap eklerken ad, yazar, sayfa sayısı ve kapak önce Kitapyurdu'ndan alınır; ulaşılamazsa Open Library kullanılır. İnternet gerekir; kapaklar bir kez indirilir, sonra çevrimdışı da görünür. Kütüphaneniz tablette saklanır.
- Uygulama silinirse kayıtlar da silinir.
- `resources/debug.keystore` kişisel kurulum içindir; Play Store'da yayınlamak için kullanmayın.

## Kaynak
[Folio](https://github.com/GuldenizBektas/folio-digital-library) projesinin Türkçe uyarlamasıdır.
© 2026 Guldeniz Bektas, MIT lisansı (bkz. LICENSE).
