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

// 1. Locate MainActivity.kt & determine package
const mainActivityPath = findFileRecursive(path.join(androidMainDir, 'java'), 'MainActivity.kt');
if (!mainActivityPath) {
  console.error('[patch-android-tauri] Could not locate MainActivity.kt');
  process.exit(1);
}

const existingActivity = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingActivity.match(/^package\s+([^\r\n]+)/m);
const pkgName = pkgMatch ? pkgMatch[1].trim() : 'com.cadence.app';
const pkgDir = path.dirname(mainActivityPath);

// 2. Write CadenceMediaService.kt (Foreground Media Playback Service for true Android background audio)
const mediaServicePath = path.join(pkgDir, 'CadenceMediaService.kt');
const mediaServiceCode = `package ${pkgName}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

class CadenceMediaService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  companion object {
    const val CHANNEL_ID = "cadence_media_playback"
    const val NOTIFICATION_ID = 4102
    const val ACTION_UPDATE = "${pkgName}.ACTION_MEDIA_UPDATE"
    const val ACTION_STOP = "${pkgName}.ACTION_MEDIA_STOP"
    const val ACTION_CONTROL = "${pkgName}.ACTION_MEDIA_CONTROL"
    const val EXTRA_TITLE = "title"
    const val EXTRA_ARTIST = "artist"
    const val EXTRA_PLAYING = "playing"
    const val EXTRA_COMMAND = "command"
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      releaseWakeLock()
      stopForegroundCompat()
      stopSelf()
      return START_NOT_STICKY
    }

    val title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "Cadence"
    val artist = intent?.getStringExtra(EXTRA_ARTIST)?.takeIf { it.isNotBlank() } ?: "YouTube Music"
    val playing = intent?.getBooleanExtra(EXTRA_PLAYING, true) ?: true

    if (playing) {
      acquireWakeLock()
    } else {
      releaseWakeLock()
    }

    val notification = buildNotification(title, artist, playing)
    if (playing) {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          startForeground(
            NOTIFICATION_ID,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
          )
        } else {
          startForeground(NOTIFICATION_ID, notification)
        }
      } catch (_: Exception) {
        // Avoid crashing on strict OEM background restrictions
      }
    } else {
      stopForegroundCompat(detach = true)
      try {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        nm?.notify(NOTIFICATION_ID, notification)
      } catch (_: Exception) {
      }
    }

    return if (playing) START_STICKY else START_NOT_STICKY
  }

  override fun onDestroy() {
    releaseWakeLock()
    super.onDestroy()
  }

  private fun stopForegroundCompat(detach: Boolean = false) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(if (detach) STOP_FOREGROUND_DETACH else STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(!detach)
      }
    } catch (_: Exception) {
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Pemutaran Musik Cadence",
      NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Menjaga pemutaran musik tetap berjalan di latar belakang"
      setShowBadge(false)
      setSound(null, null)
    }
    nm.createNotificationChannel(channel)
  }

  private fun controlPendingIntent(command: String, reqCode: Int): PendingIntent {
    val ctrlIntent = Intent(ACTION_CONTROL).apply {
      setPackage(packageName)
      putExtra(EXTRA_COMMAND, command)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getBroadcast(this, reqCode, ctrlIntent, flags)
  }

  private fun buildNotification(title: String, artist: String, playing: Boolean): Notification {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val contentPi = PendingIntent.getActivity(
      this,
      100,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val toggleLabel = if (playing) "Jeda" else "Putar"
    val toggleIcon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(artist)
      .setOngoing(playing)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(contentPi)
      .addAction(android.R.drawable.ic_media_previous, "Sebelumnya", controlPendingIntent("prev", 101))
      .addAction(toggleIcon, toggleLabel, controlPendingIntent("toggle", 102))
      .addAction(android.R.drawable.ic_media_next, "Berikutnya", controlPendingIntent("next", 103))
      .build()
  }

  private fun acquireWakeLock() {
    try {
      if (wakeLock == null) {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cadence:media_playback").apply {
          setReferenceCounted(false)
        }
      }
      if (wakeLock?.isHeld == false) {
        wakeLock?.acquire(4 * 60 * 60 * 1000L)
      }
    } catch (_: Exception) {
    }
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Exception) {
    }
  }
}
`;

fs.writeFileSync(mediaServicePath, mediaServiceCode, 'utf8');
console.log(`[patch-android-tauri] Wrote ${mediaServicePath}`);

// 3. Patch MainActivity.kt (OLED safe-area insets + background WebView audio keep-alive + JS bridge)
const patchedMainActivity = `package ${pkgName}

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

private class CadenceAndroidBridge(private val activity: MainActivity) {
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

  @JavascriptInterface
  fun setMediaPlaybackState(playing: Boolean, title: String, artist: String) {
    activity.updateMediaPlaybackState(playing, title, artist)
  }
}

class MainActivity : TauriActivity() {
  @Volatile
  private var isMediaPlaying: Boolean = false
  private var mediaServiceRunning: Boolean = false
  private var cadenceWebView: WebView? = null
  private var mediaReceiverRegistered: Boolean = false

  private val mediaControlReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      val cmd = intent?.getStringExtra(CadenceMediaService.EXTRA_COMMAND) ?: return
      val safeCmd = when (cmd) {
        "toggle", "play", "pause", "next", "prev" -> cmd
        else -> return
      }
      runOnUiThread {
        cadenceWebView?.evaluateJavascript(
          "window.__cadenceMediaControl && window.__cadenceMediaControl('$safeCmd');",
          null
        )
      }
    }
  }

  fun updateMediaPlaybackState(playing: Boolean, title: String, artist: String) {
    isMediaPlaying = playing
    runOnUiThread {
      try {
        if (playing) {
          val svcIntent = Intent(this, CadenceMediaService::class.java).apply {
            action = CadenceMediaService.ACTION_UPDATE
            putExtra(CadenceMediaService.EXTRA_TITLE, title)
            putExtra(CadenceMediaService.EXTRA_ARTIST, artist)
            putExtra(CadenceMediaService.EXTRA_PLAYING, true)
          }
          ContextCompat.startForegroundService(this, svcIntent)
          mediaServiceRunning = true
        } else if (mediaServiceRunning) {
          if (title.isNotBlank()) {
            val pauseIntent = Intent(this, CadenceMediaService::class.java).apply {
              action = CadenceMediaService.ACTION_UPDATE
              putExtra(CadenceMediaService.EXTRA_TITLE, title)
              putExtra(CadenceMediaService.EXTRA_ARTIST, artist)
              putExtra(CadenceMediaService.EXTRA_PLAYING, false)
            }
            startService(pauseIntent)
          } else {
            stopService(Intent(this, CadenceMediaService::class.java))
            mediaServiceRunning = false
          }
        }
      } catch (_: Exception) {
        if (!playing) {
          try {
            stopService(Intent(this, CadenceMediaService::class.java))
          } catch (_: Exception) {
          }
          mediaServiceRunning = false
        }
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    cadenceWebView = webView
    try {
      webView.settings.mediaPlaybackRequiresUserGesture = false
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

    // Request notification permission once on Android 13+ so media controls appear on lockscreen
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
        != PackageManager.PERMISSION_GRANTED
      ) {
        try {
          ActivityCompat.requestPermissions(
            this,
            arrayOf(Manifest.permission.POST_NOTIFICATIONS),
            4103
          )
        } catch (_: Exception) {
        }
      }
    }

    try {
      ContextCompat.registerReceiver(
        this,
        mediaControlReceiver,
        IntentFilter(CadenceMediaService.ACTION_CONTROL),
        ContextCompat.RECEIVER_NOT_EXPORTED
      )
      mediaReceiverRegistered = true
    } catch (_: Exception) {
    }
  }

  override fun onPause() {
    super.onPause()
    // WryActivity calls mWebView.onPause() which halts audio; keep WebView alive when music is playing!
    if (isMediaPlaying) {
      try {
        cadenceWebView?.onResume()
        cadenceWebView?.resumeTimers()
      } catch (_: Exception) {
      }
    }
  }

  override fun onDestroy() {
    if (mediaReceiverRegistered) {
      try {
        unregisterReceiver(mediaControlReceiver)
      } catch (_: Exception) {
      }
      mediaReceiverRegistered = false
    }
    try {
      stopService(Intent(this, CadenceMediaService::class.java))
      mediaServiceRunning = false
    } catch (_: Exception) {
    }
    super.onDestroy()
  }
}
`;

fs.writeFileSync(mainActivityPath, patchedMainActivity, 'utf8');
console.log(`[patch-android-tauri] Patched ${mainActivityPath}`);

// 4. Patch AndroidManifest.xml with foreground media playback permissions & CadenceMediaService
const manifestPath = path.join(androidMainDir, 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const perms = [
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.WAKE_LOCK',
    'android.permission.POST_NOTIFICATIONS',
  ];
  for (const perm of perms) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace(
        /<application\b/,
        `    <uses-permission android:name="${perm}" />\n    <application`
      );
    }
  }
  if (!manifest.includes('CadenceMediaService')) {
    manifest = manifest.replace(
      /<\/application>/,
      `        <service\n            android:name=".CadenceMediaService"\n            android:exported="false"\n            android:foregroundServiceType="mediaPlayback" />\n    </application>`
    );
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`[patch-android-tauri] Patched ${manifestPath}`);
}

// 5. Patch themes.xml files for dark OLED splash/window background and dark system bars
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

// 6. Ensure Android adaptive icon background color is OLED black (#08080A)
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

// 7. Copy generated Android mipmap icons if `tauri icon` placed them in src-tauri/icons/android/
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
  const adaptiveLauncher = path.join(resDir, 'mipmap-anydpi-v26', 'ic_launcher.xml');
  const adaptiveRound = path.join(resDir, 'mipmap-anydpi-v26', 'ic_launcher_round.xml');
  if (fs.existsSync(adaptiveLauncher)) {
    fs.copyFileSync(adaptiveLauncher, adaptiveRound);
  }
  console.log(`[patch-android-tauri] Copied ${copied} Android icon files into ${resDir}`);
}

// 8. Verify launcher icon files exist in mipmap-xxxhdpi
const verifyIcon = path.join(resDir, 'mipmap-xxxhdpi', 'ic_launcher.png');
if (!fs.existsSync(verifyIcon)) {
  console.error(`[patch-android-tauri] Missing expected launcher icon: ${verifyIcon}`);
  process.exit(1);
}
console.log(`[patch-android-tauri] Verified launcher icon: ${verifyIcon} (${fs.statSync(verifyIcon).size} bytes)`);
