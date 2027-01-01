import fs from 'node:fs';
import path from 'node:path';

const androidMainDir = path.resolve('src-tauri/gen/android/app/src/main');
if (!fs.existsSync(androidMainDir)) {
  console.error(`[patch-android-tauri] Missing Android project at ${androidMainDir}. Run tauri android init first.`);
  process.exit(1);
}

function findFileRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFileRecursive(full, targetName);
      if (hit) return hit;
    } else if (entry.name === targetName) {
      return full;
    }
  }
  return null;
}

// 1. Patch MainActivity.kt to apply dark OLED system bars + safe window insets (status bar, cutout, nav bar, IME)
const mainActivityPath = findFileRecursive(path.join(androidMainDir, 'java'), 'MainActivity.kt');
if (!mainActivityPath) {
  console.error('[patch-android-tauri] Could not locate MainActivity.kt');
  process.exit(1);
}

const existingActivity = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingActivity.match(/^package\s+([^\r\n]+)/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : 'com.cadence.app';

const patchedMainActivity = `package ${pkgName}

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

private class CadenceAndroidBridge(private val activity: AppCompatActivity) {
  @JavascriptInterface
  fun openExternalUrl(url: String): Boolean {
    val trimmed = url.trim()
    if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
      return false
    }
    return try {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      activity.runOnUiThread {
        try {
          activity.startActivity(intent)
        } catch (_: Exception) {
        }
      }
      true
    } catch (_: Exception) {
      false
    }
  }
}

class MainActivity : TauriActivity() {
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    try {
      val cookies = CookieManager.getInstance()
      cookies.setAcceptCookie(true)
      cookies.setAcceptThirdPartyCookies(webView, true)
    } catch (_: Exception) {
    }
    webView.addJavascriptInterface(CadenceAndroidBridge(this), "CadenceAndroid")
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val oledBlack = Color.parseColor("#08080A")
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.decorView.setBackgroundColor(oledBlack)
    @Suppress("DEPRECATION")
    window.statusBarColor = oledBlack
    @Suppress("DEPRECATION")
    window.navigationBarColor = oledBlack

    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false

    val contentView = findViewById<View>(android.R.id.content)
    contentView?.setBackgroundColor(oledBlack)
    contentView?.let { view ->
      ViewCompat.setOnApplyWindowInsetsListener(view) { v, windowInsets ->
        val systemBars = windowInsets.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
        v.setPadding(
          systemBars.left,
          systemBars.top,
          systemBars.right,
          maxOf(systemBars.bottom, ime.bottom)
        )
        WindowInsetsCompat.CONSUMED
      }
      ViewCompat.requestApplyInsets(view)
    }
  }
}
`;

fs.writeFileSync(mainActivityPath, patchedMainActivity, 'utf8');
console.log(`[patch-android-tauri] Patched ${mainActivityPath}`);

// 2. Patch themes.xml files for dark OLED splash/window background and dark system bars
const resDir = path.join(androidMainDir, 'res');
for (const sub of ['values', 'values-night']) {
  const themePath = path.join(resDir, sub, 'themes.xml');
  if (!fs.existsSync(themePath)) continue;
  let xml = fs.readFileSync(themePath, 'utf8');
  const styleItems = [
    ['android:windowBackground', '#08080A'],
    ['android:statusBarColor', '#08080A'],
    ['android:navigationBarColor', '#08080A'],
    ['android:windowLightStatusBar', 'false'],
  ];
  for (const [name, value] of styleItems) {
    const itemRegex = new RegExp(`<item\\s+name="${name}"[^>]*>[^<]*<\\/item>`);
    const replacement = `<item name="${name}">${value}</item>`;
    if (itemRegex.test(xml)) {
      xml = xml.replace(itemRegex, replacement);
    } else {
      xml = xml.replace(/<\/style>/, `        ${replacement}\n    </style>`);
    }
  }
  fs.writeFileSync(themePath, xml, 'utf8');
  console.log(`[patch-android-tauri] Patched ${themePath}`);
}

// 3. Ensure Android adaptive icon background color is OLED black (#08080A)
const icBgColorPath = path.join(resDir, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(icBgColorPath)) {
  const bgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#08080A</color>
</resources>
`;
  fs.writeFileSync(icBgColorPath, bgXml, 'utf8');
  console.log(`[patch-android-tauri] Patched ${icBgColorPath}`);
}

// 4. Copy generated Android mipmap icons if `tauri icon` placed them in src-tauri/icons/android/
const generatedAndroidIconsDir = path.resolve('src-tauri/icons/android');
if (fs.existsSync(generatedAndroidIconsDir)) {
  let copied = 0;
  for (const entry of fs.readdirSync(generatedAndroidIconsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('mipmap-')) continue;
    const srcFolder = path.join(generatedAndroidIconsDir, entry.name);
    const dstFolder = path.join(resDir, entry.name);
    fs.mkdirSync(dstFolder, { recursive: true });
    for (const file of fs.readdirSync(srcFolder)) {
      const srcFile = path.join(srcFolder, file);
      const dstFile = path.join(dstFolder, file);
      if (fs.statSync(srcFile).isFile()) {
        fs.copyFileSync(srcFile, dstFile);
        copied += 1;
      }
    }
  }
  // Ensure mipmap-anydpi-v26/ic_launcher_round.xml also points to our adaptive icon layers
  const adaptiveLauncher = path.join(resDir, 'mipmap-anydpi-v26', 'ic_launcher.xml');
  const adaptiveRound = path.join(resDir, 'mipmap-anydpi-v26', 'ic_launcher_round.xml');
  if (fs.existsSync(adaptiveLauncher)) {
    fs.copyFileSync(adaptiveLauncher, adaptiveRound);
  }
  console.log(`[patch-android-tauri] Copied ${copied} Android icon files into ${resDir}`);
}

// 5. Verify launcher icon files exist in mipmap-xxxhdpi
const verifyIcon = path.join(resDir, 'mipmap-xxxhdpi', 'ic_launcher.png');
if (!fs.existsSync(verifyIcon)) {
  console.error(`[patch-android-tauri] Missing expected launcher icon: ${verifyIcon}`);
  process.exit(1);
}
console.log(`[patch-android-tauri] Verified launcher icon: ${verifyIcon} (${fs.statSync(verifyIcon).size} bytes)`);
