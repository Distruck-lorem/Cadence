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
const resDir = path.join(androidMainDir, 'res');

// 2. Write crisp monochrome Material vector icons for Android System Media Controls (Android 13+ MediaStyle)
const drawableDir = path.join(resDir, 'drawable');
fs.mkdirSync(drawableDir, { recursive: true });

function makeVectorXml(pathData) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="${pathData}" />
</vector>
`;
}

const mediaDrawables = {
  'ic_cadence_note.xml':
    'M12,3v10.55c-0.59,-0.34 -1.27,-0.55 -2,-0.55 -2.21,0 -4,1.79 -4,4s1.79,4 4,4 4,-1.79 4,-4V7h4V3h-6z',
  'ic_cadence_play.xml': 'M8,5v14l11,-7z',
  'ic_cadence_pause.xml': 'M6,19h4V5H6v14zm8,-14v14h4V5h-4z',
  'ic_cadence_prev.xml': 'M6,6h2v12H6zm3.5,6l8.5,6V6z',
  'ic_cadence_next.xml': 'M6,18l8.5,-6L6,6v12zM16,6v12h2V6h-2z',
  'ic_cadence_heart.xml':
    'M16.5,3c-1.74,0 -3.41,0.81 -4.5,2.09C10.91,3.81 9.24,3 7.5,3 4.42,3 2,5.42 2,8.5c0,3.78 3.4,6.86 8.55,11.54L12,21.35l1.45,-1.32C18.6,15.36 22,12.28 22,8.5 22,5.42 19.58,3 16.5,3zm-4.4,15.55l-0.1,0.1 -0.1,-0.1C7.14,14.24 4,11.39 4,8.5 4,6.5 5.5,5 7.5,5c1.54,0 3.04,0.99 3.57,2.36h1.87C13.46,5.99 14.96,5 16.5,5c2,0 3.5,1.5 3.5,3.5 0,2.89 -3.14,5.74 -7.9,10.05z',
  'ic_cadence_heart_filled.xml':
    'M12,21.35l-1.45,-1.32C5.4,15.36 2,12.28 2,8.5 2,5.42 4.42,3 7.5,3c1.74,0 3.41,0.81 4.5,2.09C13.09,3.81 14.76,3 16.5,3 19.58,3 22,5.42 22,8.5c0,3.78 -3.4,6.86 -8.55,11.54L12,21.35z',
  'ic_cadence_repeat.xml':
    'M7,7h10v3l4,-4 -4,-4v3H5v6h2V7zm10,10H7v-3l-4,4 4,4v-3h12v-6h-2v4z',
  'ic_cadence_repeat_on.xml':
    'M7,7h10v3l4,-4 -4,-4v3H5v6h2V7zm10,10H7v-3l-4,4 4,4v-3h12v-6h-2v4zm-4,-2V9h-1l-2,1v1h1.5v4H13z',
};

for (const [fileName, pathData] of Object.entries(mediaDrawables)) {
  fs.writeFileSync(path.join(drawableDir, fileName), makeVectorXml(pathData), 'utf8');
}
console.log(`[patch-android-tauri] Wrote ${Object.keys(mediaDrawables).length} media vector drawables`);

// 3. Write CadenceMediaService.kt (Native Android MediaSession + Notification.MediaStyle live player card)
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
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class CadenceMediaService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var mediaSession: MediaSession? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private val artworkExecutor: ExecutorService = Executors.newSingleThreadExecutor()

  private var isInForeground: Boolean = false
  private var curTitle: String = "Cadence"
  private var curArtist: String = "YouTube Music"
  private var curArtworkUrl: String = ""
  private var curPositionMs: Long = 0L
  private var curDurationMs: Long = 0L
  private var curPlaybackRate: Float = 1.0f
  private var curPlaying: Boolean = false
  private var curFavorite: Boolean = false
  private var curRepeat: Boolean = false
  private var curCanPrev: Boolean = true
  private var curCanNext: Boolean = true

  private var cachedArtworkUrl: String = ""
  private var cachedArtworkBitmap: Bitmap? = null
  private var inFlightArtworkUrl: String = ""

  companion object {
    const val CHANNEL_ID = "cadence_media_playback_v2"
    const val NOTIFICATION_ID = 4102
    const val ACTION_UPDATE = "${pkgName}.ACTION_MEDIA_UPDATE"
    const val ACTION_STOP = "${pkgName}.ACTION_MEDIA_STOP"
    const val ACTION_CONTROL = "${pkgName}.ACTION_MEDIA_CONTROL"

    const val CUSTOM_ACTION_FAVORITE = "${pkgName}.CUSTOM_FAVORITE"
    const val CUSTOM_ACTION_REPEAT = "${pkgName}.CUSTOM_REPEAT"

    const val EXTRA_TITLE = "title"
    const val EXTRA_ARTIST = "artist"
    const val EXTRA_ARTWORK_URL = "artworkUrl"
    const val EXTRA_POSITION_MS = "positionMs"
    const val EXTRA_DURATION_MS = "durationMs"
    const val EXTRA_PLAYBACK_RATE = "playbackRate"
    const val EXTRA_PLAYING = "playing"
    const val EXTRA_FAVORITE = "favorite"
    const val EXTRA_REPEAT = "repeat"
    const val EXTRA_CAN_PREV = "canPrev"
    const val EXTRA_CAN_NEXT = "canNext"
    const val EXTRA_COMMAND = "command"
    const val EXTRA_SEEK_MS = "seekMs"

    // Direct in-process listener so Android 14+ background broadcast deferral never drops media controls
    @Volatile
    var controlListener: ((command: String, seekMs: Long) -> Unit)? = null
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannel()
    initMediaSession()
  }

  private fun handlePlayCommand() {
    // Enter foreground immediately inside system-exempt MediaSession/Service callback (Android 12+ safe)
    curPlaying = true
    updatePlaybackState()
    publishNotification()
    dispatchControl("play")
  }

  private fun handlePauseCommand() {
    curPlaying = false
    updatePlaybackState()
    publishNotification()
    dispatchControl("pause")
  }

  private fun initMediaSession() {
    val session = MediaSession(this, "CadenceMediaSession")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      session.setFlags(
        MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
      )
    }
    session.setSessionActivity(openAppPendingIntent())
    session.setCallback(object : MediaSession.Callback() {
      override fun onPlay() {
        handlePlayCommand()
      }

      override fun onPause() {
        handlePauseCommand()
      }

      override fun onSkipToNext() {
        dispatchControl("next")
      }

      override fun onSkipToPrevious() {
        dispatchControl("prev")
      }

      override fun onStop() {
        handlePauseCommand()
      }

      override fun onSeekTo(pos: Long) {
        curPositionMs = pos.coerceAtLeast(0L)
        updatePlaybackState()
        dispatchControl("seek", curPositionMs)
      }

      override fun onCustomAction(action: String, extras: Bundle?) {
        when (action) {
          CUSTOM_ACTION_FAVORITE -> {
            curFavorite = !curFavorite
            updatePlaybackState()
            dispatchControl("favorite")
          }
          CUSTOM_ACTION_REPEAT -> {
            curRepeat = !curRepeat
            updatePlaybackState()
            dispatchControl("repeat")
          }
        }
      }
    }, mainHandler)
    mediaSession = session
  }

  private fun dispatchControl(command: String, seekMs: Long = -1L) {
    mainHandler.post {
      try {
        controlListener?.invoke(command, seekMs)
      } catch (_: Exception) {
      }
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopPlaybackService()
      return START_NOT_STICKY
    }

    if (intent?.action == ACTION_CONTROL) {
      val cmd = intent.getStringExtra(EXTRA_COMMAND) ?: return if (curPlaying) START_STICKY else START_NOT_STICKY
      when (cmd) {
        "play" -> handlePlayCommand()
        "pause" -> handlePauseCommand()
        "toggle" -> if (curPlaying) handlePauseCommand() else handlePlayCommand()
        "next", "prev", "favorite", "repeat" -> dispatchControl(cmd)
        "seek" -> {
          val pos = intent.getLongExtra(EXTRA_SEEK_MS, -1L)
          if (pos >= 0L) {
            curPositionMs = pos
            updatePlaybackState()
            dispatchControl("seek", pos)
          }
        }
      }
      return if (curPlaying) START_STICKY else START_NOT_STICKY
    }

    val nextTitle = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: curTitle
    val nextArtist = intent?.getStringExtra(EXTRA_ARTIST)?.takeIf { it.isNotBlank() } ?: curArtist
    val nextArtworkUrl = intent?.getStringExtra(EXTRA_ARTWORK_URL)?.trim() ?: curArtworkUrl
    val nextPosMs = intent?.getLongExtra(EXTRA_POSITION_MS, curPositionMs) ?: curPositionMs
    val nextDurMs = intent?.getLongExtra(EXTRA_DURATION_MS, curDurationMs) ?: curDurationMs
    val nextRate = intent?.getFloatExtra(EXTRA_PLAYBACK_RATE, curPlaybackRate) ?: curPlaybackRate
    val nextPlaying = intent?.getBooleanExtra(EXTRA_PLAYING, curPlaying) ?: curPlaying
    val nextFav = intent?.getBooleanExtra(EXTRA_FAVORITE, curFavorite) ?: curFavorite
    val nextRep = intent?.getBooleanExtra(EXTRA_REPEAT, curRepeat) ?: curRepeat
    val nextCanPrev = intent?.getBooleanExtra(EXTRA_CAN_PREV, curCanPrev) ?: curCanPrev
    val nextCanNext = intent?.getBooleanExtra(EXTRA_CAN_NEXT, curCanNext) ?: curCanNext

    val metadataChanged =
      nextTitle != curTitle ||
        nextArtist != curArtist ||
        nextArtworkUrl != curArtworkUrl ||
        kotlin.math.abs(nextDurMs - curDurationMs) >= 1000L
    val transportChanged =
      nextPlaying != curPlaying ||
        nextFav != curFavorite ||
        nextRep != curRepeat ||
        nextCanPrev != curCanPrev ||
        nextCanNext != curCanNext

    curTitle = nextTitle
    curArtist = nextArtist
    curArtworkUrl = nextArtworkUrl
    curPositionMs = nextPosMs.coerceAtLeast(0L)
    curDurationMs = nextDurMs.coerceAtLeast(0L)
    curPlaybackRate = nextRate.coerceIn(0.25f, 3.0f)
    curPlaying = nextPlaying
    curFavorite = nextFav
    curRepeat = nextRep
    curCanPrev = nextCanPrev
    curCanNext = nextCanNext

    if (curArtworkUrl.isNotBlank() && curArtworkUrl != cachedArtworkUrl) {
      if (curArtworkUrl != inFlightArtworkUrl) {
        loadArtworkAsync(curArtworkUrl)
      }
    } else if (curArtworkUrl.isBlank()) {
      cachedArtworkUrl = ""
      cachedArtworkBitmap = null
    }

    mediaSession?.isActive = true
    updatePlaybackState()

    if (metadataChanged || transportChanged || !isInForeground) {
      updateMetadata()
      publishNotification()
    }

    return if (curPlaying) START_STICKY else START_NOT_STICKY
  }

  private fun stopPlaybackService() {
    releaseWakeLock()
    try {
      mediaSession?.setPlaybackState(
        PlaybackState.Builder()
          .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f)
          .build()
      )
      mediaSession?.isActive = false
    } catch (_: Exception) {
    }
    stopForegroundCompat(detach = false)
    isInForeground = false
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      nm?.cancel(NOTIFICATION_ID)
    } catch (_: Exception) {
    }
    stopSelf()
  }

  override fun onDestroy() {
    releaseWakeLock()
    try {
      artworkExecutor.shutdownNow()
    } catch (_: Exception) {
    }
    try {
      mediaSession?.isActive = false
      mediaSession?.release()
      mediaSession = null
    } catch (_: Exception) {
    }
    super.onDestroy()
  }

  private fun safeArtworkCopy(): Bitmap? {
    val bmp = cachedArtworkBitmap ?: return null
    if (bmp.isRecycled) return null
    return try {
      bmp.copy(Bitmap.Config.ARGB_8888, false)
    } catch (_: Exception) {
      null
    }
  }

  private fun loadArtworkAsync(urlStr: String) {
    inFlightArtworkUrl = urlStr
    artworkExecutor.execute {
      var conn: HttpURLConnection? = null
      try {
        conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
          connectTimeout = 5000
          readTimeout = 5000
          instanceFollowRedirects = true
          setRequestProperty("User-Agent", "Cadence/1.0")
        }
        if (conn.responseCode in 200..299) {
          val raw = conn.inputStream.use { BitmapFactory.decodeStream(it) }
          if (raw != null) {
            val squared = cropSquareArtwork(raw)
            if (squared !== raw) {
              raw.recycle()
            }
            mainHandler.post {
              if (curArtworkUrl == urlStr) {
                cachedArtworkUrl = urlStr
                cachedArtworkBitmap = squared
                inFlightArtworkUrl = ""
                updateMetadata()
                publishNotification()
              } else {
                squared.recycle()
              }
            }
            return@execute
          }
        }
      } catch (_: Exception) {
      } finally {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
        }
      }
      mainHandler.post {
        if (inFlightArtworkUrl == urlStr) {
          inFlightArtworkUrl = ""
        }
      }
    }
  }

  private fun cropSquareArtwork(src: Bitmap): Bitmap {
    val w = src.width
    val h = src.height
    if (w <= 0 || h <= 0) return src
    val ratio = w.toFloat() / h.toFloat()
    // YouTube hqdefault (480x360) has 45px black letterbox bars top & bottom; crop centered 16:9 height square
    val side = if (ratio in 1.25f..1.42f) {
      (h * 0.75f).toInt().coerceAtLeast(1).coerceAtMost(minOf(w, h))
    } else {
      minOf(w, h)
    }
    val x = ((w - side) / 2).coerceAtLeast(0)
    val y = ((h - side) / 2).coerceAtLeast(0)
    val cropped = if (side < w || side < h) {
      Bitmap.createBitmap(src, x, y, side, side)
    } else {
      src
    }
    val target = 512
    return if (cropped.width > target) {
      val scaled = Bitmap.createScaledBitmap(cropped, target, target, true)
      if (cropped !== src) cropped.recycle()
      scaled
    } else {
      cropped
    }
  }

  private fun updateMetadata() {
    val session = mediaSession ?: return
    val builder = MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, curTitle)
      .putString(MediaMetadata.METADATA_KEY_ARTIST, curArtist)
      .putString(MediaMetadata.METADATA_KEY_ALBUM, "Cadence")
    if (curDurationMs > 0L) {
      builder.putLong(MediaMetadata.METADATA_KEY_DURATION, curDurationMs)
    }
    val art = safeArtworkCopy()
    if (art != null) {
      builder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
    }
    val iconArt = safeArtworkCopy()
    if (iconArt != null) {
      builder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, iconArt)
    }
    session.setMetadata(builder.build())
  }

  private fun updatePlaybackState() {
    val session = mediaSession ?: return
    var actions = PlaybackState.ACTION_PLAY or
      PlaybackState.ACTION_PAUSE or
      PlaybackState.ACTION_PLAY_PAUSE or
      PlaybackState.ACTION_STOP or
      PlaybackState.ACTION_SKIP_TO_PREVIOUS
    if (curCanNext) {
      actions = actions or PlaybackState.ACTION_SKIP_TO_NEXT
    }
    if (curDurationMs > 0L) {
      actions = actions or PlaybackState.ACTION_SEEK_TO
    }

    val stateCode = if (curPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
    val speed = if (curPlaying) curPlaybackRate else 0.0f
    val stateBuilder = PlaybackState.Builder()
      .setActions(actions)
      .setState(stateCode, curPositionMs, speed, SystemClock.elapsedRealtime())

    val favIcon = if (curFavorite) R.drawable.ic_cadence_heart_filled else R.drawable.ic_cadence_heart
    val favLabel = if (curFavorite) "Hapus Favorit" else "Favorit"
    stateBuilder.addCustomAction(
      PlaybackState.CustomAction.Builder(CUSTOM_ACTION_FAVORITE, favLabel, favIcon).build()
    )

    val repIcon = if (curRepeat) R.drawable.ic_cadence_repeat_on else R.drawable.ic_cadence_repeat
    val repLabel = if (curRepeat) "Matikan Ulang" else "Ulangi"
    stateBuilder.addCustomAction(
      PlaybackState.CustomAction.Builder(CUSTOM_ACTION_REPEAT, repLabel, repIcon).build()
    )

    session.setPlaybackState(stateBuilder.build())
  }

  private fun publishNotification() {
    val notification = buildNotification()
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    if (curPlaying) {
      acquireWakeLock()
      if (!isInForeground) {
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
          isInForeground = true
        } catch (_: Exception) {
          try {
            nm?.notify(NOTIFICATION_ID, notification)
          } catch (_: Exception) {
          }
        }
      } else {
        try {
          nm?.notify(NOTIFICATION_ID, notification)
        } catch (_: Exception) {
        }
      }
    } else {
      releaseWakeLock()
      if (isInForeground) {
        stopForegroundCompat(detach = true)
        isInForeground = false
      }
      try {
        nm?.notify(NOTIFICATION_ID, notification)
      } catch (_: Exception) {
      }
    }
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
      "Pemutar Musik Cadence",
      NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Kontrol pemutaran musik aktif dan layar kunci"
      setShowBadge(false)
      setSound(null, null)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    nm.createNotificationChannel(channel)
  }

  private fun openAppPendingIntent(): PendingIntent {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(
      this,
      100,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun controlPendingIntent(command: String, reqCode: Int): PendingIntent {
    val ctrlIntent = Intent(this, CadenceMediaService::class.java).apply {
      action = ACTION_CONTROL
      putExtra(EXTRA_COMMAND, command)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getService(this, reqCode, ctrlIntent, flags)
  }

  private fun buildMediaAction(iconRes: Int, label: String, command: String, reqCode: Int): Notification.Action {
    return Notification.Action.Builder(
      Icon.createWithResource(this, iconRes),
      label,
      controlPendingIntent(command, reqCode)
    ).build()
  }

  private fun buildNotification(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    val mediaStyle = Notification.MediaStyle()
      .setShowActionsInCompactView(0, 1, 2)
    mediaSession?.sessionToken?.let { token ->
      mediaStyle.setMediaSession(token)
    }

    val toggleIcon = if (curPlaying) R.drawable.ic_cadence_pause else R.drawable.ic_cadence_play
    val toggleLabel = if (curPlaying) "Jeda" else "Putar"

    builder
      .setSmallIcon(R.drawable.ic_cadence_note)
      .setContentTitle(curTitle)
      .setContentText(curArtist)
      .setSubText("Cadence")
      .setCategory(Notification.CATEGORY_TRANSPORT)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(curPlaying)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setContentIntent(openAppPendingIntent())
      .setStyle(mediaStyle)
      .addAction(buildMediaAction(R.drawable.ic_cadence_prev, "Sebelumnya", "prev", 101))
      .addAction(buildMediaAction(toggleIcon, toggleLabel, "toggle", 102))
      .addAction(buildMediaAction(R.drawable.ic_cadence_next, "Berikutnya", "next", 103))

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      builder.setColorized(true)
    }
    val largeArt = safeArtworkCopy()
    if (largeArt != null) {
      builder.setLargeIcon(largeArt)
    }

    return builder.build()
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

// 4. Patch MainActivity.kt (OLED safe-area insets + background WebView audio keep-alive via WRY_RUSTWEBVIEW_CLASS_EXTENSION + full MediaSession JS bridge)
const patchedMainActivity = `package ${pkgName}

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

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
  fun openAuthTab(url: String): Boolean {
    return activity.launchInAppAuthTab(url)
  }

  @JavascriptInterface
  fun consumePendingAuthCallback(): String {
    return activity.consumePendingAuthCallbackUrl()
  }

  @JavascriptInterface
  fun setMediaPlaybackState(playing: Boolean, title: String, artist: String) {
    activity.updateMediaState(
      active = playing || title.isNotBlank(),
      playing = playing,
      title = title,
      artist = artist,
      artworkUrl = "",
      positionMs = 0L,
      durationMs = 0L,
      playbackRate = 1.0f,
      isFavorite = false,
      repeatEnabled = false,
      canPrev = true,
      canNext = true
    )
  }

  @JavascriptInterface
  fun updateMediaState(
    active: Boolean,
    playing: Boolean,
    title: String,
    artist: String,
    artworkUrl: String,
    positionMs: Double,
    durationMs: Double,
    playbackRate: Double,
    isFavorite: Boolean,
    repeatEnabled: Boolean,
    canPrev: Boolean,
    canNext: Boolean
  ) {
    activity.updateMediaState(
      active = active,
      playing = playing,
      title = title,
      artist = artist,
      artworkUrl = artworkUrl,
      positionMs = positionMs.toLong().coerceAtLeast(0L),
      durationMs = durationMs.toLong().coerceAtLeast(0L),
      playbackRate = playbackRate.toFloat().coerceIn(0.25f, 3.0f),
      isFavorite = isFavorite,
      repeatEnabled = repeatEnabled,
      canPrev = canPrev,
      canNext = canNext
    )
  }
}

class MainActivity : TauriActivity() {
  @Volatile
  private var isMediaActive: Boolean = false
  @Volatile
  private var isMediaPlaying: Boolean = false
  private var mediaServiceRunning: Boolean = false
  private var cadenceWebView: WebView? = null
  @Volatile
  private var pendingAuthCallbackUrl: String? = null

  fun consumePendingAuthCallbackUrl(): String {
    val url = pendingAuthCallbackUrl ?: return ""
    pendingAuthCallbackUrl = null
    return url
  }

  fun launchInAppAuthTab(url: String): Boolean {
    val trimmed = url.trim()
    if (!trimmed.startsWith("https://")) {
      return false
    }
    try {
      CookieManager.getInstance().flush()
    } catch (_: Exception) {
    }
    runOnUiThread {
      val baseIntent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
        val extras = Bundle()
        extras.putBinder("android.support.customtabs.extra.SESSION", null)
        putExtras(extras)
        putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", Color.parseColor("#08080A"))
        putExtra("androidx.browser.customtabs.extra.COLOR_SCHEME", 2)
        putExtra("android.support.customtabs.extra.SHARE_MENU_ITEM", false)
        putExtra("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true)
        putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
      }
      try {
        val chromeIntent = Intent(baseIntent).apply { setPackage("com.android.chrome") }
        startActivity(chromeIntent)
      } catch (_: Exception) {
        try {
          startActivity(baseIntent)
        } catch (_: Exception) {
        }
      }
    }
    return true
  }

  private fun handleIncomingAuthIntent(intent: Intent?) {
    val data = intent?.data ?: return
    if (data.scheme == "cadence" && data.host == "auth-callback") {
      val urlStr = data.toString()
      pendingAuthCallbackUrl = urlStr
      val quoted = JSONObject.quote(urlStr)
      runOnUiThread {
        cadenceWebView?.evaluateJavascript(
          "if (window.__cadenceAuthDeepLink) { window.__cadenceAuthDeepLink($quoted); }",
          null
        )
      }
    }
  }

  private fun dispatchMediaControlToWebView(cmd: String, seekMs: Long) {
    val safeCmd = when (cmd) {
      "toggle", "play", "pause", "next", "prev", "seek", "favorite", "repeat" -> cmd
      else -> return
    }
    val js = if (safeCmd == "seek" && seekMs >= 0L) {
      val seekSec = seekMs / 1000.0
      "window.__cadenceMediaControl && window.__cadenceMediaControl('seek', $seekSec);"
    } else {
      "window.__cadenceMediaControl && window.__cadenceMediaControl('$safeCmd');"
    }
    runOnUiThread {
      if (isMediaActive || safeCmd == "play" || safeCmd == "toggle") {
        (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = true
        try {
          cadenceWebView?.onResume()
          cadenceWebView?.resumeTimers()
        } catch (_: Exception) {
        }
      }
      cadenceWebView?.evaluateJavascript(js, null)
    }
  }

  fun updateMediaState(
    active: Boolean,
    playing: Boolean,
    title: String,
    artist: String,
    artworkUrl: String,
    positionMs: Long,
    durationMs: Long,
    playbackRate: Float,
    isFavorite: Boolean,
    repeatEnabled: Boolean,
    canPrev: Boolean,
    canNext: Boolean
  ) {
    isMediaActive = active
    isMediaPlaying = active && playing
    (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = active
    runOnUiThread {
      try {
        (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = active
        if (!active) {
          if (mediaServiceRunning) {
            stopService(Intent(this, CadenceMediaService::class.java))
            mediaServiceRunning = false
          }
          return@runOnUiThread
        }

        val svcIntent = Intent(this, CadenceMediaService::class.java).apply {
          action = CadenceMediaService.ACTION_UPDATE
          putExtra(CadenceMediaService.EXTRA_TITLE, title)
          putExtra(CadenceMediaService.EXTRA_ARTIST, artist)
          putExtra(CadenceMediaService.EXTRA_ARTWORK_URL, artworkUrl)
          putExtra(CadenceMediaService.EXTRA_POSITION_MS, positionMs)
          putExtra(CadenceMediaService.EXTRA_DURATION_MS, durationMs)
          putExtra(CadenceMediaService.EXTRA_PLAYBACK_RATE, playbackRate)
          putExtra(CadenceMediaService.EXTRA_PLAYING, playing)
          putExtra(CadenceMediaService.EXTRA_FAVORITE, isFavorite)
          putExtra(CadenceMediaService.EXTRA_REPEAT, repeatEnabled)
          putExtra(CadenceMediaService.EXTRA_CAN_PREV, canPrev)
          putExtra(CadenceMediaService.EXTRA_CAN_NEXT, canNext)
        }

        if (playing) {
          ContextCompat.startForegroundService(this, svcIntent)
          mediaServiceRunning = true
        } else if (mediaServiceRunning) {
          startService(svcIntent)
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
    (webView as? RustWebView)?.keepAliveForBackgroundAudio = isMediaActive
    CadenceMediaService.controlListener = { cmd, seekMs ->
      dispatchMediaControlToWebView(cmd, seekMs)
    }
    try {
      webView.settings.mediaPlaybackRequiresUserGesture = false
      webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
      val cookies = CookieManager.getInstance()
      cookies.setAcceptCookie(true)
      cookies.setAcceptThirdPartyCookies(webView, true)
    } catch (_: Exception) {
    }
    webView.addJavascriptInterface(CadenceAndroidBridge(this), "CadenceAndroid")
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    volumeControlStream = AudioManager.STREAM_MUSIC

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

    // Request notification permission once on Android 13+ so system media controls appear immediately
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

    CadenceMediaService.controlListener = { cmd, seekMs ->
      dispatchMediaControlToWebView(cmd, seekMs)
    }

    handleIncomingAuthIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleIncomingAuthIntent(intent)
  }

  override fun onPause() {
    (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = isMediaActive
    super.onPause()
    if (isMediaActive) {
      try {
        cadenceWebView?.resumeTimers()
      } catch (_: Exception) {
      }
    }
  }

  override fun onStop() {
    (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = isMediaActive
    super.onStop()
    if (isMediaActive) {
      try {
        cadenceWebView?.resumeTimers()
      } catch (_: Exception) {
      }
    }
  }

  override fun onDestroy() {
    CadenceMediaService.controlListener = null
    (cadenceWebView as? RustWebView)?.keepAliveForBackgroundAudio = false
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

// 5. Patch AndroidManifest.xml with foreground media playback permissions & CadenceMediaService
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
  // Ensure MainActivity uses singleTask so cadence://auth-callback auto-closes the in-app Chrome Custom Tab
  manifest = manifest.replace(
    /<activity\b([^>]*android:name="\.MainActivity"[^>]*)>/,
    (_full, attrs) => {
      const updatedAttrs = /android:launchMode=/.test(attrs)
        ? attrs.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"')
        : `${attrs} android:launchMode="singleTask"`;
      return `<activity${updatedAttrs}>`;
    }
  );
  if (!manifest.includes('android:scheme="cadence"')) {
    manifest = manifest.replace(
      /<\/activity>/,
      `            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="cadence" android:host="auth-callback" />\n            </intent-filter>\n        </activity>`
    );
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`[patch-android-tauri] Patched ${manifestPath}`);
}

// 6. Patch themes.xml files for dark OLED splash/window background and dark system bars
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

// 7. Ensure Android adaptive icon background color is OLED black (#08080A)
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

// 8. Copy generated Android mipmap icons if `tauri icon` placed them in src-tauri/icons/android/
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

// 8. Hook app/build.gradle.kts so generated RustWebView.kt is deterministically patched right after rustBuild* and before compile*Kotlin (Gradle 9 Configuration-Cache safe)
const appGradlePath = path.resolve('src-tauri/gen/android/app/build.gradle.kts');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');
  if (!gradle.includes('CadenceRustWebViewKeepAlivePatch')) {
    if (!gradle.includes('import java.io.File')) {
      gradle = 'import java.io.File\n' + gradle;
    }
    const inlinePatchBody = (requireFound) => `        val rootDir = File(rootPath)
        val rwvFiles = rootDir.walkTopDown()
            .onEnter { dir ->
                val n = dir.name
                n != ".gradle" && n != "intermediates" && n != "tmp" && n != "outputs"
            }
            .filter { it.isFile && it.name == "RustWebView.kt" }
            .toList()
        if (rwvFiles.isEmpty()) {
            ${requireFound ? 'throw org.gradle.api.GradleException("[Cadence] RustWebView.kt not found under " + rootPath)' : 'return@doLast'}
        }
        val patchBody = listOf(
            "",
            "    @Volatile",
            "    var keepAliveForBackgroundAudio: Boolean = false",
            "",
            "    override fun onPause() {",
            "        if (keepAliveForBackgroundAudio) {",
            "            return",
            "        }",
            "        super.onPause()",
            "    }",
            "",
            "    override fun onWindowVisibilityChanged(visibility: Int) {",
            "        if (keepAliveForBackgroundAudio && visibility != android.view.View.VISIBLE) {",
            "            super.onWindowVisibilityChanged(android.view.View.VISIBLE)",
            "            return",
            "        }",
            "        super.onWindowVisibilityChanged(visibility)",
            "    }",
            "",
            "    override fun onVisibilityChanged(changedView: android.view.View, visibility: Int) {",
            "        if (keepAliveForBackgroundAudio && visibility != android.view.View.VISIBLE) {",
            "            super.onVisibilityChanged(changedView, android.view.View.VISIBLE)",
            "            return",
            "        }",
            "        super.onVisibilityChanged(changedView, visibility)",
            "    }",
            "}",
            ""
        ).joinToString("\\n")
        for (rwvFile in rwvFiles) {
            val content = rwvFile.readText()
            if (!content.contains("keepAliveForBackgroundAudio")) {
                val lastBrace = content.lastIndexOf('}')
                if (lastBrace != -1) {
                    rwvFile.writeText(content.substring(0, lastBrace) + patchBody)
                    println("[Cadence] Patched RustWebView.kt at " + rwvFile.absolutePath)
                }
            }
        }`;
    const gradleHook = `
// CadenceRustWebViewKeepAlivePatch: Configuration-cache-safe patch for generated RustWebView.kt
tasks.matching { it.name.startsWith("rustBuild") }.configureEach {
    val rootPath = rootProject.projectDir.absolutePath
    doLast {
${inlinePatchBody(false)}
    }
}
tasks.matching { it.name.startsWith("compile") && it.name.endsWith("Kotlin") && !it.name.contains("Test") }.configureEach {
    val rootPath = rootProject.projectDir.absolutePath
    doFirst {
${inlinePatchBody(true)}
    }
}
`;
    gradle = gradle.trimEnd() + '\n' + gradleHook;
    fs.writeFileSync(appGradlePath, gradle, 'utf8');
    console.log(`[patch-android-tauri] Patched ${appGradlePath} with configuration-cache-safe RustWebView hook`);
  }
} else {
  console.warn(`[patch-android-tauri] Missing ${appGradlePath}`);
}

// 9. Verify launcher icon files exist in mipmap-xxxhdpi
const verifyIcon = path.join(resDir, 'mipmap-xxxhdpi', 'ic_launcher.png');
if (!fs.existsSync(verifyIcon)) {
  console.error(`[patch-android-tauri] Missing expected launcher icon: ${verifyIcon}`);
  process.exit(1);
}
console.log(`[patch-android-tauri] Verified launcher icon: ${verifyIcon} (${fs.statSync(verifyIcon).size} bytes)`);
