package com.thoughtflows.callsync

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.os.Build
import android.os.Environment
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.TimeUnit

/** Runs every ~15 minutes (and on "Sync now"): uploads new call recordings to the dashboard. */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        val token = Prefs.token(c) ?: return@withContext Result.success()
        if (!hasFileAccess(c)) {
            Prefs.setStatus(c, "Needs file access — open the app and tap \"Allow file access\"")
            return@withContext Result.success()
        }
        val base = Prefs.apiBase(c)
        val files = RecordingScanner.pending(c).take(40) // a few at a time; the rest next run
        var sent = 0
        var failed = 0
        var lastError = ""
        for (f in files) {
            try {
                val r = Api.uploadUrl(base, token, f)
                if (r.optString("status") == "duplicate") { Prefs.markDone(c, Prefs.keyOf(f)); continue }
                Api.putFile(r.getString("uploadUrl"), f, mimeOf(f))
                Api.phoneSync(base, token, f, r.getString("storageKey"), r.optString("storageUrl"), durationOf(f))
                Prefs.markDone(c, Prefs.keyOf(f))
                sent++
            } catch (e: AuthError) {
                Prefs.signOut(c)
                Prefs.setStatus(c, "Signed out — open the app and sign in again")
                notifySignedOut(c)
                return@withContext Result.success()
            } catch (e: HttpError) {
                // 400 = the server will never accept this file (not audio etc.) → don't retry it
                if (e.code == 400 || e.code == 413) Prefs.markDone(c, Prefs.keyOf(f)) else failed++
                lastError = e.message ?: ""
            } catch (e: Exception) {
                failed++
                lastError = e.message ?: e.javaClass.simpleName
            }
        }
        if (sent > 0) Prefs.addSent(c, sent)
        val time = SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH).format(Date())
        val left = RecordingScanner.pending(c).size
        Prefs.setStatus(c, buildString {
            append("Last sync $time — sent $sent")
            if (failed > 0) append(", $failed failed (will retry): $lastError")
            if (left > 0) append(", $left waiting")
        })
        Result.success()
    }

    companion object {
        private const val PERIODIC = "call-sync-periodic"
        private const val NOW = "call-sync-now"

        private fun constraints(c: Context) = Constraints.Builder()
            .setRequiredNetworkType(if (Prefs.wifiOnly(c)) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()

        fun schedule(c: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints(c))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, req)
        }

        fun syncNow(c: Context) {
            val req = OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints(c)).build()
            WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req)
        }

        fun cancel(c: Context) = WorkManager.getInstance(c).cancelAllWork()

        fun hasFileAccess(c: Context): Boolean =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
            else ContextCompat.checkSelfPermission(c, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

        fun mimeOf(f: File) = when (f.extension.lowercase()) {
            "mp3" -> "audio/mpeg"; "m4a", "mp4" -> "audio/mp4"; "aac" -> "audio/aac"; "amr" -> "audio/amr"
            "wav" -> "audio/wav"; "ogg", "opus" -> "audio/ogg"; "3gp" -> "audio/3gpp"; "flac" -> "audio/flac"
            else -> "application/octet-stream"
        }

        fun durationOf(f: File): Int = try {
            MediaMetadataRetriever().run {
                setDataSource(f.absolutePath)
                val ms = extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                release()
                (ms / 1000).toInt()
            }
        } catch (_: Exception) { 0 }

        private fun notifySignedOut(c: Context) {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            val nm = c.getSystemService(NotificationManager::class.java)
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel("sync", "Call sync", NotificationManager.IMPORTANCE_DEFAULT))
            val n = NotificationCompat.Builder(c, "sync")
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle("Call recordings are not syncing")
                .setContentText("Open TF Call Sync and sign in again.")
                .setAutoCancel(true)
                .build()
            try { NotificationManagerCompat.from(c).notify(1, n) } catch (_: SecurityException) {}
        }
    }
}
