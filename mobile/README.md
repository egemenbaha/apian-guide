# Apian Wiki — telefon widget’ları

Gerçek ana ekran widget’ları: **iOS 17+ için SwiftUI / WidgetKit**, **Android 8+ için Kotlin / RemoteViews / WorkManager**. Web sitesinden bağımsız, küçük birer yerel uygulama. Mevcut web tasarımı ve sefer panosu değişmez.

Her widget için Apianstraße, Fritz-Meyer-Weg veya Johanneskirchen Bahnhof seçilebilir. iPhone’da küçük boyda iki, orta boyda üç; Android’de normal boyda üç sefer görünür. Android’de kısa widget veya büyük sistem yazısı seçilirse taşmayı önlemek için satır sayısı azalır. Dokununca aynı durağın ayrıntıları uygulamada açılır. Birden fazla widget farklı durakları gösterebilir. Koyu görünüm telefonun ayarını izler.

## Telefona kurulum

### Android

`app-debug.apk` geliştirme ve cihaz denemesi içindir. Telefona indirip aç; gerekiyorsa indirdiğin uygulamaya bu APK’yı yükleme izni ver. Uygulamayı aç → **Ana ekrana widget ekle**. Alternatif: ana ekrana basılı tut → Widget’lar → Apian Wiki. Widget düzenle ekranından durağı seç.

APK, aşağıdaki derlemeden veya GitHub’daki **Native widgets → apian-wiki-android-debug** çıktısından alınır. Yeni CI çalışmaları farklı geliştirme imzası kullanabilir; önceki deneme sürümünü kaldırmak gerekebilir. Genel dağıtım için kalıcı, özel olarak saklanan bir yayın anahtarı ve release APK/AAB gerekir. Bu repoda yayın anahtarı bulunmaz.

### iPhone

`ios/ApianWiki.xcodeproj` dosyasını **tam Xcode** ile aç. `ApianWiki` ve `DeparturesWidget` hedeflerinde Signing & Capabilities bölümünden kendi Team’ini seç. Paket kimlikleri hesabında kullanılamıyorsa ikisini aynı önek altında değiştir. iPhone’u bağla, gerekirse Developer Mode’u etkinleştir ve `ApianWiki` şemasını telefonda çalıştır.

Uygulamayı bir kez açtıktan sonra ana ekrana basılı tut → Düzenle / Widget Ekle → Apian Wiki. Durağı değiştirmek için widget’a basılı tut → Widget’ı Düzenle.

GitHub çıktısı **iOS Simulator içindir; iPhone’a yüklenebilen IPA değildir**. Arkadaşlara dağıtım için Apple Developer hesabından imzalama ve TestFlight/App Store dağıtımı gerekir. Bu işlem otomatik yapılmaz; hesap, sertifika ve mağaza yayını bu repoya eklenmez. Kişisel Xcode yüklemesi, ücretsiz hesabın süre ve yetenek sınırlamalarına tabidir.

## Yenileme ve sayaçlar

- `↻` yeni veri ister. iPhone widget’ında elle yenileme, kısa süreli önbelleği atlar; beş saniye içindeki tekrarlayan dokunuşlar aynı yanıtı kullanabilir. Android’de aynı durak için 45 saniyelik başarılı sonuç tekrar kullanılabilir. Widget’ta son başarılı güncelleme saati bulunur. Android ayrıca verinin yaşını akan sayaçla gösterir.
- Sistem sayaçları uygulama açık olmadan çalışır. `5:20:00` = 5 saat 20 dakika; sayaç **yeni gecikme verisi geldiği anlamına gelmez**. Android’de eksi değer, gösterilen kalkış saatinin geçtiğini belirtir. Uygulama içindeki süreler `1 sa`, `5 sa 20 dk` biçimindedir.
- iOS 15 dakika sonrası için yeni veri ister; WidgetKit bütçesi nedeniyle daha geç yenileyebilir. Yerel timeline kayıtları geçen seferleri çıkarır, beş dakika sonra eski veri uyarısı, 30 dakika sonra yenile mesajı gösterir. Timeline geçişlerini de işletim sistemi zamanlar.
- Android WorkManager yaklaşık 15 dakikalık dönemle çalışır; Doze, pil tasarrufu ve üretici ayarları bunu geciktirebilir. Ekran yeniden çizildiğinde beş dakikayı geçmiş veri işaretlenir, 30 dakikayı geçmiş veri gizlenir. Yeniden çizim ertelenirse kalan süreler negatif olabilir; sürekli görünen veri yaşı ve `−: saati geçti` açıklaması bu durumu belirtir. Kesin alarm veya sürekli arka plan servisi kullanılmaz.
- Canlı tahmin varsa o saat, yoksa tarife saati kullanılır. Tüm saatler Münih saatidir. İptal işareti olan kayıtlar gösterilmez. Kaynak uyarısı varsa MVV’ye yönlendirilir. Boş, bozuk ve erişilemeyen yanıtlar örnek seferlerle doldurulmaz; örnekler yalnız iPhone widget galerisindeki açıkça etiketli önizlemededir.

## Veri kaynağı ve sınırları

Veri: **MVV / DEFAS Bayern**. Durak kimlikleri [MVV durak listesinden](https://www.mvv-muenchen.de/service-hilfe/mvv-content-fuer-entwickler/) alınır; ad benzerliği olan Landshut durağı kullanılmaz.

Her iki istemci, resmî MVV web panosunun kullandığı `available_lines` ve `get_departures` HTTPS uç noktalarına doğrudan bağlanır. Hat kimlikleri her gün yeniden alınır; tarife dönemine bağlı kimlikler kodda sabitlenmez. Bu, **belgelenmiş/garantili bir yerel uygulama API’si değildir**. MVV’nin TRIAS erişimi geliştirici sayfasında kapalı beta olarak listeleniyor. Web panosunun erişilebilir olması, yerel uygulamalara sınırsız yeniden kullanım lisansı anlamına gelmez; geniş mağaza dağıtımından önce MVV ile kullanım koşulları ve desteklenen veri erişimi netleştirilmelidir. API değişirse yalnız istemci adaptörleri değiştirilir. Bu sürüm için özel bir API anahtarı veya sunucu kurulmadı.

Konum, hesap, analiz veya reklam SDK’sı yoktur. Seçilen durak ve son alınan yanıtlar cihazda saklanır. Ağ istekleri MVV’ye gider; bağlantının olağan IP bilgisi servis tarafından görülebilir. Kullanıcı verisi Apian Wiki sunucusuna gönderilmez. Telefonun sistem ayarlarından uygulama verileri silinebilir.

## Geliştirme ve kontroller

Android için JDK 17+, Android SDK 36 ve Build Tools 35.0.0 gerekir.

```sh
cd mobile/android
./gradlew testDebugUnitTest lintDebug assembleDebug assembleDebugAndroidTest
# app/build/outputs/apk/debug/app-debug.apk
```

SDK konumunu `ANDROID_HOME` veya git dışında tutulan `local.properties` ile belirt. Gradle wrapper sürümü ve SHA-256 sabittir. Android Studio’da `mobile/android` klasörü açılabilir.

Android 8 ve 8.1 temel widget ayarlarını kullanır. Android 9 ve üzeri için durak değiştirme özelliği tanımlıdır. Bu seçeneğin görünmesi ana ekran uygulamasının desteğine bağlıdır. Android 12 ve üzeri için 4 × 3 hücre boyutu ve önizleme de tanımlıdır. Widget ayarlarını değiştirirken `res/xml`, `res/xml-v28` ve `res/xml-v31` altındaki `departures_widget_info.xml` dosyalarını birlikte kontrol et. `WidgetInstrumentedTest` çalıştığı Android sürümünde yüklenen ayarları denetler.

Android’de durak seçimi ve sefer önbelleği cihazda kalır. Android 12 ve üzeri için `res/xml/data_extraction_rules.xml` bu verileri hem bulut yedeğinin hem cihazlar arası aktarımın dışında tutar.

iOS için Xcode 15+ (iOS 17 SDK) ve Swift 5.9+:

```sh
swift test --package-path mobile/ios/Packages/ApianTransit
xcodebuild -project mobile/ios/ApianWiki.xcodeproj -scheme ApianWiki \
  -destination 'generic/platform=iOS Simulator' CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=YES build
```

Xcode projesi repoda hazırdır; hedefleri değiştirirken XcodeGen ile `xcodegen generate --spec mobile/ios/project.yml` komutuyla yeniden üret. Yalnız Command Line Tools kurulu bir Mac’te WidgetKit/iOS SDK ve XCTest bulunmaz; tam Xcode gerekir. CI, Android test/lint/APK ve Swift test/iOS Simulator derlemelerini çalıştırır. Ayrıca `iPhone Home Screen widget` iş akışı, gerçek iOS ana ekranında Widget Ekle galerisinden widget kurar; üç durağı, yenilemeyi ve aynı durağa açılan bağlantıyı denetler. Ekran görüntüleri, erişilebilirlik ağacı ve XCTest raporu `iphone-home-screen-widget` çıktısına kaydedilir. Galeri önizlemesi testin başarı ölçütü değildir; ana ekranda gerçek ağ yanıtının görünmesi gerekir. Bu ağ testi MVV erişimine de bağlıdır.

Simülatörde de ad-hoc imzalamayı (`CODE_SIGN_IDENTITY="-"`) açık bırak: imzasız derleme başarılı olsa bile sistem widget’ın App Intent yapılandırmasını yükleyemeyebilir. Bu simülatör imzası için Apple hesabı gerekmez. Ana ekran testi küçük ve orta boy widget’ları birlikte ekler; ilkinin durak seçiminin korunduğunu ve yenilemenin başarılı veri saatini ilerlettiğini denetler. Tam `.xcresult` paketi ayrıca `iphone-widget-xctest-report` çıktısındadır.

Zaman testleri gece yarısı, yaz/kış saati, telefonun başka saat diliminde olması, tam 60 dakika, iptal ve eski veri durumlarını kapsar. Cihaz kontrolünde: üç durağı seç; farklı duraklı iki widget ekle; yenile; bağlantıyı kapat; açık/koyu görünümü ve büyük yazıyı dene; widget’a dokunarak aynı durak ayrıntısına git; yeniden başlatma ve widget kaldırmayı dene. Derleme başarısı bu cihaz kontrollerinin yerine geçmez.

Android’in `WidgetInstrumentedTest` testi, gerçek `AppWidgetHost` içinde iki bağımsız widget’ı açar; durak, satır sayısı, çalışan sayaç ve eski veri davranışını denetler. Bir test emülatörüne uygulama ve `assembleDebugAndroidTest` çıktısını yükledikten sonra `adb shell appwidget grantbind --package space.apianwiki.mobile --user 0` ile yalnız bu test için bağlama izni ver, ardından `adb shell am instrument -w space.apianwiki.mobile.test/androidx.test.runner.AndroidJUnitRunner` çalıştır. Büyük yazı kontrolünde font ölçeği 1.4 ve `-e expectedRows 2` kullanılabilir. Test ekranı gerçek sefer örneği iddiası taşımaz; belirlenmiş test verisi kullanılır ve bitince silinir.

Kaynaklar: [Apple widget yapılandırma](https://developer.apple.com/documentation/widgetkit/making-a-configurable-widget), [Apple yenileme sınırları](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date), [Android widget güncellemeleri](https://developer.android.com/develop/ui/views/appwidgets/advanced).
