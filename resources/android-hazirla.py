"""'npx cap add android' sonrası simge, açılış ekranı, sürüm ve imzayı ayarlar."""
import os, re, shutil, sys
from pathlib import Path

res = Path('android/app/src/main/res')
# Simgeler: Android her yoğunlukta büyük görseli kendisi küçültür.
for klasor in res.glob('mipmap-*dpi'):
    for ad in ('ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'):
        shutil.copy(Path('resources') / ad, klasor / ad)
(res / 'values' / 'ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1C150F</color>\n</resources>\n', encoding='utf-8')
for splash in res.glob('drawable*/splash.png'):
    shutil.copy('resources/splash.png', splash)

# Her derlemede sürüm numarası artsın ki güncelleme üstüne kurulabilsin.
no = os.environ.get('GITHUB_RUN_NUMBER', '1')
gradle = Path('android/app/build.gradle')
s = gradle.read_text(encoding='utf-8')
s, n = re.subn(r'versionCode \d+', f'versionCode {no}', s)
if n != 1:
    sys.exit('versionCode bulunamadı')
s = s.replace('versionName "1.0"', f'versionName "1.{no}"')
gradle.write_text(s, encoding='utf-8')

# Sabit imza anahtarı (her derlemede aynı imza).
hedef = Path.home() / '.android'
hedef.mkdir(exist_ok=True)
shutil.copy('resources/debug.keystore', hedef / 'debug.keystore')

# Telefonun yazı boyutu ayarı düzeni bozmasın.
java = Path('android/app/src/main/java/com/kutuphanem/app/MainActivity.java')
if not java.exists():
    sys.exit('MainActivity.java bulunamadı')
java.write_text('''package com.kutuphanem.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setTextZoom(100);
    }
}
''', encoding='utf-8')
