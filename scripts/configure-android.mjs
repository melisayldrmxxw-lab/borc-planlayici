import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidDir = path.join(root, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('HATA: android/ klasörü bulunamadı. Önce npx cap add android çalıştırın.');
  process.exit(1);
}

const ADMOB_APP_ID = process.env.ADMOB_APP_ID || 'ca-app-pub-3940256099942544~3347511713';
const APP_VERSION_CODE = process.env.APP_VERSION_CODE || '1';
const APP_VERSION_NAME = process.env.APP_VERSION_NAME || '1.0.0';

// 1) strings.xml -> admob_app_id
const stringsPath = path.join(androidDir, 'app/src/main/res/values/strings.xml');
let stringsXml = fs.readFileSync(stringsPath, 'utf8');
if (stringsXml.includes('name="admob_app_id"')) {
  stringsXml = stringsXml.replace(
    /<string name="admob_app_id">[^<]*<\/string>/,
    `<string name="admob_app_id">${ADMOB_APP_ID}</string>`
  );
} else {
  stringsXml = stringsXml.replace(
    '</resources>',
    `    <string name="admob_app_id">${ADMOB_APP_ID}</string>\n</resources>`
  );
}
fs.writeFileSync(stringsPath, stringsXml, 'utf8');

// 2) AndroidManifest.xml -> Permissions + AdMob APPLICATION_ID meta-data
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
let manifestXml = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  'android.permission.INTERNET',
  'android.permission.POST_NOTIFICATIONS',
  'com.google.android.gms.permission.AD_ID',
  'com.android.vending.BILLING',
];

for (const perm of requiredPermissions) {
  if (!manifestXml.includes(perm)) {
    manifestXml = manifestXml.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`
    );
  }
}

if (!manifestXml.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  const metaTag = `        <meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="@string/admob_app_id" />\n`;
  manifestXml = manifestXml.replace('</application>', `${metaTag}    </application>`);
}

fs.writeFileSync(manifestPath, manifestXml, 'utf8');

// 3) Copy app icons + FIX adaptive icon background color (beyaz ikon sorununu çözer)
const valuesDir = path.join(androidDir, 'app/src/main/res/values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.writeFileSync(
  path.join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0F766E</color>
</resources>\n`,
  'utf8'
);

const drawableDir = path.join(androidDir, 'app/src/main/res/drawable');
fs.mkdirSync(drawableDir, { recursive: true });
const statSrc = path.join(root, 'assets/ic_stat_icon.png');
if (fs.existsSync(statSrc)) {
  fs.copyFileSync(statSrc, path.join(drawableDir, 'ic_stat_icon.png'));
}

const icon512 = path.join(root, 'assets/icon-512.png');
const mipmapFolders = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];
for (const folder of mipmapFolders) {
  const dir = path.join(androidDir, 'app/src/main/res', folder);
  if (fs.existsSync(dir) && fs.existsSync(icon512)) {
    fs.copyFileSync(icon512, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(icon512, path.join(dir, 'ic_launcher_round.png'));
  }
}

const fgSrc = path.join(root, 'assets/icon-foreground-432.png');
if (fs.existsSync(fgSrc)) {
  for (const folder of mipmapFolders) {
    const dir = path.join(androidDir, 'app/src/main/res', folder);
    if (fs.existsSync(dir)) {
      fs.copyFileSync(fgSrc, path.join(dir, 'ic_launcher_foreground.png'));
    }
  }
}

// 4) android/variables.gradle -> Ensure Android 16 (API 36) & minSdk >= 24
const varsPath = path.join(androidDir, 'variables.gradle');
if (fs.existsSync(varsPath)) {
  let vars = fs.readFileSync(varsPath, 'utf8');
  vars = vars.replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 36');
  vars = vars.replace(/targetSdkVersion\s*=\s*\d+/, 'targetSdkVersion = 36');
  vars = vars.replace(/minSdkVersion\s*=\s*\d+/, (match) => {
    const num = Number(match.match(/\d+/)[0]);
    return `minSdkVersion = ${Math.max(num, 24)}`;
  });
  fs.writeFileSync(varsPath, vars, 'utf8');
}

// 5) android/app/build.gradle -> versionCode, versionName & optional release signing from env
const gradlePath = path.join(androidDir, 'app/build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${APP_VERSION_CODE}`);
gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${APP_VERSION_NAME}"`);

const signingMarker = '// BORC_PLANLAYICI_SIGNING_CONFIG';
if (!gradle.includes(signingMarker)) {
  gradle += `
${signingMarker}
def bpKeystorePath = System.getenv("KEYSTORE_PATH")
if (bpKeystorePath) {
    android {
        signingConfigs {
            release {
                storeFile file(bpKeystorePath)
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.release
            }
        }
    }
}
`;
}
fs.writeFileSync(gradlePath, gradle, 'utf8');

console.log('Android yapılandırması tamamlandı:');
console.log('  - İkon arka plan rengi: #0F766E');
console.log('  - ADMOB_APP_ID:', ADMOB_APP_ID);
console.log('  - versionCode:', APP_VERSION_CODE, '| versionName:', APP_VERSION_NAME);
console.log('  - targetSdkVersion: 36 (Android 16)');
