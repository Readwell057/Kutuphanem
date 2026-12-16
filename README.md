# Kütüphanem

Tablet için 3 boyutlu okuma kütüphanesi. Okuma hedefinizi belirleyin, rafınızı kitaplarla doldurun.

## Kurulum (bir kez)
1. GitHub'da yeni, boş bir depo açın.
2. "Add file > Create new file" ile `.github/workflows/derle.yml` dosyasını oluşturun ve `derle.yml` içeriğini yapıştırın.
3. "Add file > Upload files" ile `Kutuphanem.zip` dosyasını (açmadan) yükleyin.
4. "Actions" sekmesinde derleme yeşil olunca "Releases" bölümünden `Kutuphanem.apk` dosyasını tablete indirin.

Güncelleme için yeni ZIP'i aynı şekilde yüklemeniz yeterli.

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
