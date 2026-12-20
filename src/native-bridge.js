import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  BannerAdPosition,
  BannerAdSize,
  BannerAdPluginEvents,
  RewardAdPluginEvents,
  InterstitialAdPluginEvents,
  AdmobConsentStatus,
} from '@capacitor-community/admob';
import { LocalNotifications } from '@capacitor/local-notifications';
import { store, ProductType, Platform, LogLevel, ErrorCode } from 'capacitor-plugin-cdv-purchase';
import { APP_CONFIG } from './config.js';

const STORAGE_KEYS = {
  PRO_CACHE: 'bp_pro_unlocked_cache',
  BANNER_FREE_UNTIL: 'bp_banner_free_until',
  MOCK_PRO: 'bp_web_mock_pro',
};

class BorcNativeBridge {
  constructor() {
    this.isNative = Capacitor.isNativePlatform();
    this.platform = Capacitor.getPlatform();
    this.isPro = this._readBool(STORAGE_KEYS.PRO_CACHE);
    this.admobInitialized = false;
    this.billingInitialized = false;
    this.bannerVisible = false;
    this.bannerHeight = 0;
    this.canRequestAds = false;
    this.privacyOptionsRequired = false;
    this.interstitialShownCount = 0;
    this.lastInterstitialAt = 0;
    this.proPriceText = null;
    this.listeners = new Set();
    this._rewardListenersBound = false;
    this._bannerListenersBound = false;
  }

  _readBool(key) {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  _writeBool(key, val) {
    try {
      localStorage.setItem(key, val ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  _getBannerFreeUntil() {
    try {
      const v = Number(localStorage.getItem(STORAGE_KEYS.BANNER_FREE_UNTIL) || '0');
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  }

  isBannerTemporarilyFree() {
    return Date.now() < this._getBannerFreeUntil();
  }

  getBannerFreeRemainingMinutes() {
    const diff = this._getBannerFreeUntil() - Date.now();
    return diff > 0 ? Math.ceil(diff / 60000) : 0;
  }

  onStateChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  _emit() {
    const snapshot = this.getStatus();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch (e) {
        console.warn('NativeBridge listener error', e);
      }
    });
  }

  getStatus() {
    return {
      isNative: this.isNative,
      platform: this.platform,
      isPro: this.isPro,
      proPriceText: this.proPriceText,
      bannerVisible: this.bannerVisible,
      bannerHeight: this.bannerHeight,
      bannerTemporarilyFree: this.isBannerTemporarilyFree(),
      bannerFreeMinutes: this.getBannerFreeRemainingMinutes(),
      privacyOptionsRequired: this.privacyOptionsRequired,
      admobTestMode: APP_CONFIG.admobTestMode,
      productId: APP_CONFIG.proProductId,
    };
  }

  getConfig() {
    return APP_CONFIG;
  }

  async init() {
    if (!this.isNative) {
      this.isPro = this._readBool(STORAGE_KEYS.MOCK_PRO);
      this._emit();
      return this.getStatus();
    }

    // 1) Önce Google Play Billing ile "Reklamları Kaldır" sahipliğini kontrol et.
    //    Satın alınmışsa AdMob SDK'sı HİÇ başlatılmaz.
    await this._initBilling();

    // 2) Eğer kullanıcı Pro değilse AdMob + UMP onay akışını başlat.
    if (!this.isPro) {
      await this._initAdMob();
    }

    this._emit();
    return this.getStatus();
  }

  // -------------------------------------------------------------------------
  // Google Play Billing (capacitor-plugin-cdv-purchase -> Billing Library 9)
  // -------------------------------------------------------------------------
  async _initBilling() {
    if (this.billingInitialized || this.platform !== 'android') return;
    this.billingInitialized = true;

    try {
      store.verbosity = APP_CONFIG.admobTestMode ? LogLevel.INFO : LogLevel.ERROR;

      store.register([
        {
          id: APP_CONFIG.proProductId,
          type: ProductType.NON_CONSUMABLE,
          platform: Platform.GOOGLE_PLAY,
        },
      ]);

      store
        .when()
        .productUpdated((product) => {
          if (product.id === APP_CONFIG.proProductId) {
            const offer = product.getOffer();
            if (offer && offer.pricingPhases && offer.pricingPhases.length > 0) {
              this.proPriceText = offer.pricingPhases[0].price;
            }
            if (store.owned(APP_CONFIG.proProductId)) {
              this._setPro(true);
            }
            this._emit();
          }
        })
        .approved((transaction) => {
          const matchesPro = (transaction.products || []).some(
            (p) => p.id === APP_CONFIG.proProductId
          );
          if (matchesPro) {
            this._setPro(true);
            // Sunucusuz (local) akışta 3 gün içinde otomatik iade olmaması için
            // satın alımı Google Play'de mutlaka onayla (acknowledge / finish).
            Promise.resolve(transaction.finish()).catch((err) =>
              console.warn('Transaction finish error:', err)
            );
          }
        })
        .finished(() => {
          if (store.owned(APP_CONFIG.proProductId)) {
            this._setPro(true);
          }
        })
        .receiptUpdated(() => {
          if (store.owned(APP_CONFIG.proProductId)) {
            this._setPro(true);
          }
        })
        .receiptsReady(() => {
          // İade/iptal durumunda gerçek sahiplik bilgisini senkronize et
          const owned = Boolean(store.owned(APP_CONFIG.proProductId));
          if (owned !== this.isPro) {
            this._setPro(owned);
            if (!owned && !this.admobInitialized) {
              this._initAdMob().catch(() => {});
            }
          }
        });

      store.error((err) => {
        console.warn('Billing error:', err && err.code, err && err.message);
      });

      await store.initialize([Platform.GOOGLE_PLAY]);
      await store.update();

      const ownedNow = Boolean(store.owned(APP_CONFIG.proProductId));
      if (ownedNow) {
        this._setPro(true);
      }
    } catch (err) {
      console.warn('Play Billing başlatılamadı (emülatör veya mağaza dışı APK olabilir):', err);
    }
  }

  _setPro(enabled) {
    const prev = this.isPro;
    this.isPro = Boolean(enabled);
    this._writeBool(STORAGE_KEYS.PRO_CACHE, this.isPro);
    if (this.isPro) {
      this.removeBanner().catch(() => {});
    }
    if (prev !== this.isPro) {
      this._emit();
    }
  }

  async purchasePro() {
    if (!this.isNative) {
      // Tarayıcı önizleme modunda satın almayı simüle et
      this._writeBool(STORAGE_KEYS.MOCK_PRO, true);
      this._setPro(true);
      return { ok: true, simulated: true, message: 'Önizleme modunda Pro (Reklamsız) aktif edildi.' };
    }

    try {
      await this._initBilling();
      const product = store.get(APP_CONFIG.proProductId, Platform.GOOGLE_PLAY);
      const offer = product ? product.getOffer() : null;
      if (!offer) {
        return {
          ok: false,
          message:
            'Ürün Google Play\'de henüz bulunamadı. Play Console\'da "' +
            APP_CONFIG.proProductId +
            '" kimlikli tek seferlik ürünü oluşturup lisans test hesabıyla deneyin.',
        };
      }
      const err = await offer.order();
      if (err) {
        if (err.code === ErrorCode.PAYMENT_CANCELLED) {
          return { ok: false, cancelled: true, message: 'Satın alma iptal edildi.' };
        }
        return { ok: false, message: err.message || 'Satın alma başlatılamadı.' };
      }
      return { ok: true, message: 'Satın alma isteği Google Play\'e iletildi.' };
    } catch (err) {
      return { ok: false, message: (err && err.message) || 'Satın alma hatası oluştu.' };
    }
  }

  async restorePurchases() {
    if (!this.isNative) {
      const mockOwned = this._readBool(STORAGE_KEYS.MOCK_PRO);
      this._setPro(mockOwned);
      return {
        ok: true,
        owned: mockOwned,
        message: mockOwned
          ? 'Önizleme Pro durumu geri yüklendi.'
          : 'Geri yüklenecek satın alma bulunamadı.',
      };
    }

    try {
      await this._initBilling();
      await store.restorePurchases();
      await store.update();
      const owned = Boolean(store.owned(APP_CONFIG.proProductId));
      this._setPro(owned);
      return {
        ok: true,
        owned,
        message: owned
          ? 'Satın alma doğrulandı! Reklamlar kaldırıldı.'
          : 'Bu Google hesabında aktif bir Pro satın alması bulunamadı.',
      };
    } catch (err) {
      return { ok: false, message: (err && err.message) || 'Geri yükleme başarısız.' };
    }
  }

  // Test/demo sıfırlama (sadece web önizlemesi için)
  resetWebMockPro() {
    if (!this.isNative) {
      this._writeBool(STORAGE_KEYS.MOCK_PRO, false);
      localStorage.removeItem(STORAGE_KEYS.BANNER_FREE_UNTIL);
      this._setPro(false);
    }
  }

  // -------------------------------------------------------------------------
  // Google AdMob + UMP Rıza Akışı (@capacitor-community/admob v8)
  // -------------------------------------------------------------------------
  async _initAdMob() {
    if (this.admobInitialized || this.isPro || !this.isNative) return;
    this.admobInitialized = true;

    try {
      // UMP (AB/AEA/İngiltere rıza yönetimi)
      let consentInfo = await AdMob.requestConsentInfo();
      this.privacyOptionsRequired = consentInfo.privacyOptionsRequirementStatus === 'REQUIRED';

      if (consentInfo.isConsentFormAvailable && consentInfo.status === AdmobConsentStatus.REQUIRED) {
        consentInfo = await AdMob.showConsentForm();
      }

      this.canRequestAds = consentInfo.canRequestAds !== false;
      if (!this.canRequestAds) {
        this._emit();
        return;
      }

      await AdMob.initialize({
        initializeForTesting: APP_CONFIG.admobTestMode,
      });

      this._bindBannerEvents();
      await this.showBannerIfAllowed();
    } catch (err) {
      console.warn('AdMob başlatma hatası:', err);
      this.admobInitialized = false;
    }
  }

  _bindBannerEvents() {
    if (this._bannerListenersBound) return;
    this._bannerListenersBound = true;

    AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
      const h = size && Number(size.height) ? Math.ceil(Number(size.height)) : 0;
      this.bannerHeight = this.isPro || this.isBannerTemporarilyFree() ? 0 : h;
      document.documentElement.style.setProperty('--ad-banner-height', `${this.bannerHeight}px`);
      this._emit();
    });

    AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => {
      this.bannerHeight = 0;
      document.documentElement.style.setProperty('--ad-banner-height', '0px');
      this._emit();
    });
  }

  async openPrivacyOptions() {
    if (!this.isNative) {
      return { ok: false, message: 'Gizlilik rıza formu yalnızca Android uygulamasında açılır.' };
    }
    try {
      await AdMob.showConsentForm();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: (err && err.message) || 'Rıza formu açılamadı.' };
    }
  }

  async showBannerIfAllowed() {
    if (!this.isNative || this.isPro || this.isBannerTemporarilyFree() || !this.canRequestAds) {
      await this.removeBanner();
      return false;
    }
    if (!this.admobInitialized) {
      await this._initAdMob();
      return this.bannerVisible;
    }
    try {
      await AdMob.showBanner({
        adId: APP_CONFIG.adUnits.banner,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: APP_CONFIG.admobTestMode,
      });
      this.bannerVisible = true;
      this._emit();
      return true;
    } catch (err) {
      console.warn('Banner gösterilemedi:', err);
      return false;
    }
  }

  async removeBanner() {
    this.bannerVisible = false;
    this.bannerHeight = 0;
    document.documentElement.style.setProperty('--ad-banner-height', '0px');
    if (!this.isNative) {
      this._emit();
      return;
    }
    try {
      await AdMob.removeBanner();
    } catch {
      // Banner zaten yoksa yoksay
    }
    this._emit();
  }

  grantTemporaryBannerFree(hours = APP_CONFIG.rewardedBannerFreeHours) {
    const until = Date.now() + hours * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEYS.BANNER_FREE_UNTIL, String(until));
    this.removeBanner().catch(() => {});
    this._emit();
  }

  /**
   * Ödüllü Video Reklam (Rewarded Ad)
   * Kullanıcı Pro ise reklam hiç yüklenmeden anında rewarded: true döner.
   */
  async showRewardedAd({ onReward, reason = 'özellik' } = {}) {
    if (this.isPro) {
      if (onReward) onReward({ proBypass: true });
      return { rewarded: true, proBypass: true };
    }

    // Web önizleme simülasyonu
    if (!this.isNative) {
      if (onReward) onReward({ simulated: true });
      return { rewarded: true, simulated: true };
    }

    if (!this.admobInitialized) {
      await this._initAdMob();
    }
    if (!this.canRequestAds) {
      return { rewarded: false, message: 'Reklam rızası verilmediği için reklam gösterilemiyor.' };
    }

    return new Promise(async (resolve) => {
      let rewarded = false;
      let settled = false;
      const handles = [];

      const cleanup = async () => {
        for (const h of handles) {
          try {
            await h.remove();
          } catch {}
        }
      };

      const finish = async (result) => {
        if (settled) return;
        settled = true;
        await cleanup();
        resolve(result);
      };

      try {
        handles.push(
          await AdMob.addListener(RewardAdPluginEvents.Rewarded, (rewardItem) => {
            rewarded = true;
            if (onReward) onReward(rewardItem);
          })
        );
        handles.push(
          await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
            finish({ rewarded, message: rewarded ? undefined : 'Ödül için reklamı sonuna kadar izlemelisiniz.' });
          })
        );
        handles.push(
          await AdMob.addListener(RewardAdPluginEvents.FailedToShow, (err) => {
            finish({ rewarded: false, message: (err && err.message) || 'Reklam şu an gösterilemiyor.' });
          })
        );
        handles.push(
          await AdMob.addListener(RewardAdPluginEvents.FailedToLoad, (err) => {
            finish({ rewarded: false, message: (err && err.message) || 'Reklam yüklenemedi. İnternet bağlantınızı kontrol edin.' });
          })
        );

        await AdMob.prepareRewardVideoAd({
          adId: APP_CONFIG.adUnits.rewarded,
          isTesting: APP_CONFIG.admobTestMode,
        });
        await AdMob.showRewardVideoAd();
      } catch (err) {
        finish({ rewarded: false, message: (err && err.message) || `${reason} reklamı açılamadı.` });
      }
    });
  }

  /**
   * Geçiş Reklamı (Interstitial) — Yalnızca doğal işlem tamamlanmasında çağrılır.
   * Uygulama açılışında veya geri tuşunda ASLA çağrılmaz.
   */
  async maybeShowInterstitial() {
    if (this.isPro || !this.isNative || !this.canRequestAds) return false;
    if (this.interstitialShownCount >= APP_CONFIG.interstitial.maxPerSession) return false;
    if (Date.now() - this.lastInterstitialAt < APP_CONFIG.interstitial.minIntervalMs) return false;

    try {
      if (!this.admobInitialized) await this._initAdMob();
      await AdMob.prepareInterstitial({
        adId: APP_CONFIG.adUnits.interstitial,
        isTesting: APP_CONFIG.admobTestMode,
      });
      await AdMob.showInterstitial();
      this.interstitialShownCount += 1;
      this.lastInterstitialAt = Date.now();
      return true;
    } catch (err) {
      console.warn('Geçiş reklamı atlandı:', err);
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Yerel Bildirimler (@capacitor/local-notifications v8.3+)
  // -------------------------------------------------------------------------
  async syncDebtReminders(debts, notifyDaysBefore = 3, notifyHour = 10) {
    if (!this.isNative) {
      return { ok: false, webFallback: true, count: 0 };
    }

    try {
      const perm = await LocalNotifications.checkPermissions();
      let granted = perm.display === 'granted';
      if (!granted) {
        const req = await LocalNotifications.requestPermissions();
        granted = req.display === 'granted';
      }
      if (!granted) {
        return { ok: false, message: 'Bildirim izni verilmedi. Android ayarlarından açabilirsiniz.' };
      }

      // Önceki planlanmış borç hatırlatıcılarını temizle
      const pending = await LocalNotifications.getPending();
      if (pending && pending.notifications && pending.notifications.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map((n) => ({ id: n.id })),
        });
      }

      const now = new Date();
      const notifications = [];

      debts.forEach((debt, idx) => {
        if (!debt || Number(debt.balance) <= 0) return;
        const dueDay = Math.min(Math.max(parseInt(debt.dueDay, 10) || 1, 1), 28);

        // Bir sonraki uygun ödeme günü için bildirim tarihini hesapla
        let target = new Date(now.getFullYear(), now.getMonth(), dueDay, notifyHour, 0, 0);
        target.setDate(target.getDate() - notifyDaysBefore);

        if (target.getTime() <= now.getTime() + 60 * 1000) {
          target = new Date(now.getFullYear(), now.getMonth() + 1, dueDay, notifyHour, 0, 0);
          target.setDate(target.getDate() - notifyDaysBefore);
        }

        const notifId = 1000 + (idx % 900);
        const amountStr = Number(debt.minPayment || 0).toLocaleString('tr-TR', {
          maximumFractionDigits: 0,
        });

        notifications.push({
          id: notifId,
          title: `Yaklaşan Borç Ödemesi: ${debt.name}`,
          body: `Vade günü ayın ${dueDay}'i (${amountStr} TL asgari ödeme). Ödediyseniz uygulamada işaretleyin.`,
          schedule: { at: target, allowWhileIdle: true },
        });
      });

      if (notifications.length > 0) {
        await LocalNotifications.schedule({ notifications });
      }
      return { ok: true, count: notifications.length };
    } catch (err) {
      return { ok: false, message: (err && err.message) || 'Bildirimler planlanamadı.' };
    }
  }

  async sendTestNotification() {
    if (!this.isNative) {
      if ('Notification' in window) {
        const res =
          Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        if (res === 'granted') {
          new Notification('Borç Planlayıcı (Test)', {
            body: 'Ödeme hatırlatıcısı çalışıyor! Android uygulamasında telefon kapalıyken de bildirim alırsınız.',
          });
          return { ok: true };
        }
      }
      return { ok: false, message: 'Tarayıcı bildirim izni kapalı.' };
    }

    try {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') {
        return { ok: false, message: 'Android bildirim izni verilmedi.' };
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 9999,
            title: 'Borç Planlayıcı — Hatırlatıcı Aktif',
            body: 'Ödeme günü yaklaştığında bu şekilde çevrimdışı yerel bildirim alacaksınız.',
            schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
          },
        ],
      });
      return { ok: true, message: '3 saniye içinde yerel test bildirimi gelecek.' };
    } catch (err) {
      return { ok: false, message: (err && err.message) || 'Test bildirimi gönderilemedi.' };
    }
  }
}

window.NativeBridge = new BorcNativeBridge();
