# Borç Planlayıcı — Kurulumsuz GitHub → Google Play Store Paketi

Bu paket, **bilgisayarına Android Studio, Node.js veya Java kurmadan**, tamamen tarayıcı üzerinden:
- **Ücretsiz sürümde:** Google AdMob (Alt Adaptive Banner + Ödüllü Video + sıklık sınırlı Geçiş Reklamı + UMP rıza akışı)
- **Ücretli (Pro) sürümde:** Tek seferlik **"Reklamları Kaldır"** (`reklamlari_kaldir`) satın alımıyla **sıfır reklam** (AdMob SDK hiç başlatılmaz)
- **Çevrimdışı yerel bildirimler** (`@capacitor/local-notifications`)
- **Android 16 (API 36)** + **Google Play Billing Library 9** (Capacitor 8)

üretmek üzere hazırlandı.

---

## Adım 1 — Uygulama Kimliğini ve Bilgilerini Kişiselleştir

Yüklemeden önce (veya GitHub üzerinde doğrudan düzenleyerek) şu üç dosyadaki örnek bilgileri değiştir:

1. **`capacitor.config.json`** → `"appId": "com.ornek.borcplanlayici"` yerine benzersiz bir kimlik yaz (ör. `com.adiniz.borcplanlayici`). Bu kimlik yayından sonra değiştirilemez!
2. **`src/config.js`** → `packageId` değerini aynı kimlikle eşle ve `privacyPolicyUrl` alanını kendi gizlilik politikası adresinle değiştir.
3. **`privacy-policy.html`** → En alttaki `iletisim@ornek-alanadi.com` adresini kendi e-posta adresinle değiştir.

> **Reklam güvenliği uyarısı:** Kapalı test (12 test kullanıcısı / 14 gün) boyunca **`src/config.js` içindeki `admobTestMode: true` ve Google test reklam kimliklerini değiştirme!** Kendi gerçek reklamlarına veya test kullanıcılarının tıklamasına yol açmak AdMob hesabını kısıtlatabilir.

---

## Adım 2 — Dosyaları GitHub'a Yükle

1. Tarayıcıdan ücretsiz bir GitHub hesabı aç ve yeni bir repository oluştur (ör. `borc-planlayici`, **Public** repoda GitHub Actions ücretsizdir; anahtarları repoya değil *Secrets* bölümüne eklediğimiz için güvendedir).
2. Bu ZIP içindeki **tüm dosya ve klasörleri** (`.github` klasörü dahil!) repoya yükle.
   *Not:* Tarayıcıdan sürükle-bırak yaparken `.github` gizli klasör olarak görünmeyebilir. GitHub'da **Add file → Create new file** diyerek `.github/workflows/build-android.yml` yolunu elle yapıştırmak her zaman eksiksiz çalışır.

---

## Adım 3 — İlk Deneme: Telefonuna Kurmalık Debug APK Üret (Şifresiz!)

1. Repoda **Actions** sekmesine gir → sol menüden **Android Derle (APK / Play Store AAB)** seç.
2. **Run workflow** butonuna tıkla → `build_target` olarak **`debug_apk`** seçip başlat.
3. Yaklaşık 4–6 dakika sonra sayfanın altındaki **Artifacts** bölümünden **`borc-planlayici-debug-apk`** dosyasını indir, ZIP'ten çıkarıp Android telefonuna yükle. (Aynı ekranlarda Google test reklamlarını ve önizleme özelliklerini hemen deneyebilirsin!)

---

## Adım 4 — İmza Anahtarı (Keystore) Üret (Bilgisayarına Java Kurmadan!)

Google Play Store'a `.aab` yüklemek için tek seferlik bir imza anahtarı gerekir:

1. GitHub reponda **Code → Codespaces → Create codespace on main** butonuna tıkla (tarayıcıda ücretsiz terminal açılır).
2. Açılan terminalde şu komutu çalıştır (şifreyi unutma!):
   ```bash
   keytool -genkey -v -keystore release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
3. Ardından `release.jks` dosyasını base64 metnine çevir:
   ```bash
   base64 -w 0 release.jks > release.jks.base64
   ```
4. Sol dosya panelinden **`release.jks`** dosyasını sağ tıklayıp **Download** ile kendi güvenli yedeğine (ör. şifreli USB/bulut) indir. **Bu anahtarı kaybedersen ileride güncelleme yayınlayamazsın!**
5. `release.jks.base64` içeriğini kopyala, ardından GitHub repoda **Settings → Secrets and variables → Actions → New repository secret** altından şunları ekle:
   - `ANDROID_KEYSTORE_BASE64` → kopyaladığın base64 metni
   - `ANDROID_KEYSTORE_PASSWORD` → belirlediğin keystore şifresi
   - `ANDROID_KEY_ALIAS` → `upload`
   - `ANDROID_KEY_PASSWORD` → belirlediğin anahtar şifresi
   - `ADMOB_APP_ID` *(isteğe bağlı — boş bırakırsan otomatik Google test App ID `ca-app-pub-3940256099942544~3347511713` kullanılır; Production'a geçerken kendi gerçek AdMob App ID'ni gir)*

---

## Adım 5 — Play Store İçin İmzalı `.aab` Üret

1. GitHub → **Actions → Android Derle (APK / Play Store AAB) → Run workflow**
2. `build_target`: **`release_aab`**
3. `version_code`: ilk yüklemede **`1`** (sonraki her güncellemede 2, 3, 4… olarak artır)
4. `version_name`: **`1.0.0`**
5. İşlem bitince **Artifacts → `borc-planlayici-release-aab`** dosyasını indirip Google Play Console'a yükle.

---

## Adım 6 — Play Console ve AdMob Yapılandırması

1. **Tek seferlik "Reklamları Kaldır" ürünü:**
   - Play Console → **Monetize with Play → Products → One-time products** (In-app products)
   - Ürün kimliği (Product ID): **`reklamlari_kaldir`** (`src/config.js` ile birebir aynı!)
   - Fiyatını belirle ve **Aktifleştir**.
2. **Test satın alması (karttan para çekmeden):**
   - Play Console → **Settings → License testing** altına kendi Gmail adresini ve test kullanıcılarının Gmail adreslerini ekle.
3. **Play Console Zorunlu Beyanlar:**
   - **Ads:** *Reklam içeriyor* (**Yes**)
   - **Advertising ID (`AD_ID`):** Evet (reklam amaçlı)
   - **Data safety:** Cihaz veya diğer kimlikler (Reklam kimliği), Yaklaşık konum (IP), Uygulama etkileşimleri ve Çökme/tanılama (AdMob SDK kaynaklı)
   - **Privacy policy URL:** `privacy-policy.html` dosyasını yayınladığın herkese açık HTTPS bağlantı (ör. Google Sites veya GitHub Pages)
   - **Trader status:** 1 Şubat 2027'ye kadar hesap detaylarından tamamla.
4. **Mağaza ikonu:** ZIP içindeki **`assets/icon-512.png`** dosyası doğrudan Google Play Store 512×512 simge ölçüsüne hazırdır.
5. **Production (Üretim) yayınına geçerken:**
   - `src/config.js` içinde `admobTestMode: false` yap ve kendi gerçek Banner, Rewarded ve Interstitial kimliklerini yaz.
   - GitHub Secrets'a gerçek `ADMOB_APP_ID` değerini ekle.
   - `app-ads.txt.example` dosyasını kendi alan adının kök dizininde `app-ads.txt` olarak yayınla (`github.io` alt alan adı yeterli değildir).
   - `version_code` artırıp (`2`) yeniden `release_aab` üret ve Production'a yükle.
