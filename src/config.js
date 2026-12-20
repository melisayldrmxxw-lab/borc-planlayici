/**
 * Borç Planlayıcı — Merkezi Yapılandırma
 *
 * ÖNEMLİ:
 * 1) Kapalı test (14 gün / 12 test kullanıcısı) boyunca ve kendi telefonunda denerken
 *    testMode: true ve aşağıdaki Google resmi test reklam kimliklerini KORU.
 *    Kendi reklamlarına tıklamak AdMob hesabının kısıtlanmasına yol açar!
 * 2) Production (Üretim) yayınına geçerken testMode: false yap ve kendi AdMob panelinden
 *    aldığın gerçek Reklam Birimi Kimliklerini buraya yaz.
 * 3) Google Play Console -> Monetize -> Products -> In-app products altında
 *    tam olarak aşağıdaki productId ile "Tek seferlik" (One-time product) ürün oluştur.
 */
export const APP_CONFIG = {
  appName: 'Borç Planlayıcı',
  packageId: 'com.melisayldrm.borcplanlayici',
  version: '1.0.0',

  // Google Play Console'da tanımlayacağın tek seferlik (non-consumable) ürün kimliği
  proProductId: 'reklamlari_kaldir',

  // true = Google test reklamları (Kapalı testte ve geliştirme sırasında MUTLAKA true bırak)
  // false = Gerçek reklamlar (Production yayınına geçerken değiştir)
  admobTestMode: true,

  // Google'ın Android için resmi demo/test reklam birimi kimlikleri
  adUnits: {
    // Anchored Adaptive Banner (alt şerit)
    banner: 'ca-app-pub-3940256099942544/9214589741',
    // Ödüllü Video (Excel/CSV dışa aktarma veya 24 saat bannersız kullanım)
    rewarded: 'ca-app-pub-3940256099942544/5224354917',
    // Geçiş Reklamı (Sadece ödeme tamamlandığında, sık olmayan şekilde)
    interstitial: 'ca-app-pub-3940256099942544/1033173712',
  },

  // Geçiş reklamı sıklık sınırları (kullanıcı deneyimi & Play politikası için)
  interstitial: {
    maxPerSession: 1,
    minIntervalMs: 3 * 60 * 1000, // 3 dakika
  },

  // Bir ödüllü video izlendiğinde kaç saat banner gizlensin?
  rewardedBannerFreeHours: 24,

  // Harici gizlilik politikası adresi (kendi alan adın / GitHub Pages / Google Sites adresinle değiştir)
  privacyPolicyUrl: 'https://ornek-kullanici.github.io/borc-planlayici/privacy-policy.html',
};
