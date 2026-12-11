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
        val files = (inputData.getStringArray(KEY_PATHS) ?: emptyArray()).map { File(it) }.filter { it.isFile }
        if (files.isEmpty()) return@withContext Result.success()
        val base = Prefs.apiBase(c)
        var sent = 0
        var failed = 0
        var lastError = ""
        val calls = CallLogMatcher.load(c, 31) // student numbers from the phone's call log
        Prefs.setSyncing(c, true)
        try {
            files.forEachIndexed { i, f ->
                Prefs.setStatus(c, "Syncing ${i + 1} of ${files.size}…")
                try {
                    val r = Api.uploadUrl(base, token, f)
                    if (r.optString("status") == "duplicate") { Prefs.markDone(c, Prefs.keyOf(f)); return@forEachIndexed }
                    Api.putFile(r.getString("uploadUrl"), f, mimeOf(f))
                    // Typed by the HR wins; otherwise the number / contact name from the call log
                    val typed = Prefs.contact(c, f)
                    val isWhatsApp = typed?.whatsapp ?: RecordingScanner.looksWhatsApp(f)
                    val found = if (isWhatsApp) null else CallLogMatcher.match(f, calls) // WhatsApp calls are not in the call log
                    val typedAny = !typed?.name.isNullOrBlank() || !typed?.phone.isNullOrBlank()
                    val phone = typed?.phone?.takeIf { it.isNotBlank() } ?: found?.number.orEmpty()
                    val name = typed?.name?.takeIf { it.isNotBlank() } ?: found?.name.orEmpty()
                    val source = if (typedAny) "hr" else if (found != null) "calllog" else ""
                    val saved = Api.phoneSync(base, token, f, r.getString("storageKey"), r.optString("storageUrl"),
                        found?.durationSec?.toInt()?.takeIf { it > 0 } ?: durationOf(f), name, phone, source,
                        if (isWhatsApp) "whatsapp" else "phone")
                    saved.optJSONObject("recording")?.optString("_id")?.takeIf { it.isNotBlank() }?.let { Prefs.saveContact(c, f, recId = it) }
                    Prefs.markDone(c, Prefs.keyOf(f))
                    sent++
                } catch (e: AuthError) {
                    Prefs.signOut(c)
                    Prefs.setStatus(c, "Signed out — sign in again")
                    notifySignedOut(c)
                    return@withContext Result.success()
                } catch (e: HttpError) {
                    failed++
                    lastError = e.message ?: ""
                } catch (e: Exception) {
                    failed++
                    lastError = e.message ?: e.javaClass.simpleName
                }
            }
        } finally {
            Prefs.setSyncing(c, false)
        }
        if (sent > 0) Prefs.addSent(c, sent)
        val time = SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH).format(Date())
        Prefs.setStatus(c, buildString {
            append("$time — synced $sent of ${files.size}")
            if (failed > 0) append(". $failed failed: $lastError")
        })
        Result.success()
    }

    companion object {
        private const val PERIODIC = "call-sync-periodic"
        private const val NOW = "call-sync-now"

        private fun constraints(c: Context) = Constraints.Builder()
            .setRequiredNetworkType(if (Prefs.wifiOnly(c)) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()

        private const val KEY_PATHS = "paths"

        /** Upload the recordings the HR ticked. Runs on even if the app is closed. */
        fun syncFiles(c: Context, paths: List<String>) {
            val req = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(constraints(c))
                .setInputData(workDataOf(KEY_PATHS to paths.toTypedArray()))
                .build()
            WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, req)
        }

        /** Older builds uploaded everything every 15 min — switch that off. */
        fun stopAuto(c: Context) = WorkManager.getInstance(c).cancelUniqueWork(PERIODIC)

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
