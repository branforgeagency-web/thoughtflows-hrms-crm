package com.thoughtflows.callsync

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.MediaMetadataRetriever
import android.os.Build
import android.os.Environment
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.*
import java.util.concurrent.TimeUnit

/**
 * Uploads the calls the HR ticked, one by one. They wait in a queue on the phone (Prefs.queue)
 * and leave it only when the dashboard has them, so a lost connection, a closed app or a
 * restarted phone never loses one: Android runs this again when there is internet.
 */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun getForegroundInfo(): ForegroundInfo = progress(applicationContext, "Uploading call recordings…")

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        val token = Prefs.token(c) ?: return@withContext Result.success()
        if (Prefs.queue(c).isEmpty()) return@withContext Result.success()
        // Android ends a background job after 10 minutes. With a notification it may run on; when that
        // is not allowed (started from the background), stop in time and carry on in a new job.
        val longRun = try { setForeground(getForegroundInfo()); true } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
        val startedAt = System.nanoTime()
        val base = Prefs.apiBase(c)
        val calls = CallLogMatcher.load(c, 31) // student numbers from the phone's call log
        val tried = mutableSetOf<String>()
        var sent = 0
        var already = 0
        var refused = 0
        var inARow = 0 // failures one after the other: no real connection, so don't try them all
        var lastError = ""
        var continueLater = false
        Prefs.setSyncing(c, true)
        try {
            while (!isStopped && inARow < 3) {
                val queue = Prefs.queue(c) // read again: the HR can add calls while this runs
                val path = queue.firstOrNull { it !in tried } ?: break
                if (!longRun && tried.isNotEmpty() && (System.nanoTime() - startedAt) / 1_000_000_000 > MAX_SECONDS) { continueLater = true; break }
                tried += path
                val f = File(path)
                if (!f.isFile) { Prefs.dequeue(c, path); continue } // deleted from the phone
                Prefs.setStatus(c, "Uploading ${tried.size} of ${tried.size + queue.count { it !in tried }}…")
                try {
                    if (upload(c, base, token, f, calls)) sent++ else already++
                    Prefs.dequeue(c, path)
                    inARow = 0
                } catch (e: AuthError) {
                    Prefs.signOut(c)
                    Prefs.setStatus(c, "Signed out — sign in again. The ticked calls are kept.")
                    notify(c, "Call recordings are not syncing", "Open TF Call Sync and sign in again.")
                    return@withContext Result.success()
                } catch (e: StoppedError) {
                    break
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    lastError = when (e) {
                        is HttpError -> e.message ?: "Server error ${e.code}"
                        is java.net.UnknownHostException, is java.net.ConnectException -> "No internet connection"
                        is java.net.SocketTimeoutException -> "The internet is too slow"
                        else -> e.message ?: e.javaClass.simpleName
                    }
                    if (e is HttpError && !e.retry) { refused++; Prefs.markFailed(c, path, lastError) } else inARow++
                }
            }
        } finally {
            Prefs.setSyncing(c, false)
            if (sent > 0) Prefs.addSent(c, sent)
        }
        val left = Prefs.queue(c)
        val giveUp = left.isNotEmpty() && !continueLater && !isStopped && runAttemptCount >= MAX_ATTEMPTS
        if (giveUp) left.forEach { Prefs.markFailed(c, it, lastError.ifBlank { "Could not upload" }) }
        Prefs.setStatus(c, summary(sent, already, if (giveUp) 0 else left.size, refused + if (giveUp) left.size else 0, lastError))
        when {
            left.isEmpty() -> Result.success()
            giveUp -> {
                notify(c, "${left.size} call recordings did not upload", "Open TF Call Sync to try again.")
                Result.success()
            }
            continueLater -> { enqueue(c, ExistingWorkPolicy.APPEND_OR_REPLACE); Result.success() }
            else -> Result.retry() // Android waits for internet, then tries again: 30 s, 1 min, 2 min…
        }
    }

    /** true = uploaded now, false = the dashboard already had it. */
    private fun upload(c: Context, base: String, token: String, f: File, calls: List<CallLogMatcher.Call>): Boolean {
        if (!RecordingScanner.isComplete(c, f)) throw HttpError(425, "The call is still being saved")
        val key = Prefs.keyOf(f)
        val r = Api.uploadUrl(base, token, f)
        if (r.optString("status") == "duplicate") {
            r.optString("recordingId").takeIf { it.isNotBlank() }?.let { Prefs.saveContact(c, f, recId = it) }
            Prefs.markDone(c, key)
            return false
        }
        Api.putFile(r.getString("uploadUrl"), f, mimeOf(f)) { isStopped }
        // Typed by the HR wins; otherwise the number / contact name from the call log
        val typed = Prefs.contact(c, f)
        val at = RecordingScanner.callTime(c, f, typed)
        val isWhatsApp = typed?.whatsapp ?: RecordingScanner.looksWhatsApp(f)
        val found = if (isWhatsApp) null else CallLogMatcher.match(at, calls) // WhatsApp calls are not in the call log
        val typedAny = !typed?.name.isNullOrBlank() || !typed?.phone.isNullOrBlank()
        val phone = typed?.phone?.takeIf { it.isNotBlank() } ?: found?.number.orEmpty()
        val name = typed?.name?.takeIf { it.isNotBlank() } ?: found?.name.orEmpty()
        val source = if (typedAny) "hr" else if (found != null) "calllog" else ""
        val saved = Api.phoneSync(base, token, f, r.getString("storageKey"), r.optString("storageUrl"),
            found?.durationSec?.toInt()?.takeIf { it > 0 } ?: durationOf(f), at, name, phone, source,
            if (isWhatsApp) "whatsapp" else "phone")
        saved.optJSONObject("recording")?.optString("_id")?.takeIf { it.isNotBlank() }?.let { Prefs.saveContact(c, f, recId = it) }
        Prefs.markDone(c, key)
        return true
    }

    companion object {
        private const val PERIODIC = "call-sync-periodic"
        const val NOW = "call-sync-now"
        private const val MAX_SECONDS = 6 * 60
        private const val MAX_ATTEMPTS = 10 // about 8 hours

        private fun constraints(c: Context) = Constraints.Builder()
            .setRequiredNetworkType(if (Prefs.wifiOnly(c)) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()

        /** Upload the recordings the HR ticked. Runs on even if the app is closed. */
        fun syncFiles(c: Context, paths: List<String>) {
            Prefs.enqueue(c, paths)
            start(c)
        }

        private fun enqueue(c: Context, policy: ExistingWorkPolicy) {
            val req = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(constraints(c))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(c).enqueueUniqueWork(NOW, policy, req)
        }

        /**
         * Start uploading what is in the queue now, also when an earlier try is waiting to repeat.
         * A running upload is left alone (it picks up new calls itself) unless [restart] is set.
         * Reads WorkManager's database, so it is called from a background thread.
         */
        fun start(c: Context, restart: Boolean = false) {
            val waiting = Prefs.token(c) != null && Prefs.queue(c).isNotEmpty()
            if (!waiting && !Prefs.syncing(c)) return
            val running = try {
                WorkManager.getInstance(c).getWorkInfosForUniqueWork(NOW).get().any { it.state == WorkInfo.State.RUNNING }
            } catch (_: Exception) { true }
            if (!running) Prefs.setSyncing(c, false) // the phone closed the app in the middle of an upload
            if (waiting) enqueue(c, if (running && !restart) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE)
        }

        /** Last activity line: "28 Dec, 10:15 am — 3 uploaded, 2 already in the dashboard". */
        fun summary(sent: Int, already: Int, waiting: Int, failed: Int, error: String): String {
            val parts = listOfNotNull(
                "$sent uploaded".takeIf { sent > 0 },
                "$already already in the dashboard".takeIf { already > 0 },
                "$waiting waiting to upload".takeIf { waiting > 0 },
                "$failed failed".takeIf { failed > 0 }
            ).ifEmpty { listOf("Nothing to upload") }
            val time = SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH).format(Date())
            return "$time — ${parts.joinToString(", ")}" + if (error.isNotBlank() && waiting + failed > 0) ". $error" else ""
        }

        /** Older builds uploaded everything every 15 min — switch that off. */
        fun stopAuto(c: Context) = WorkManager.getInstance(c).cancelUniqueWork(PERIODIC)

        fun cancel(c: Context) = WorkManager.getInstance(c).cancelAllWork()

        fun hasFileAccess(c: Context): Boolean =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
            else ContextCompat.checkSelfPermission(c, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

        fun mimeOf(f: File) = when (f.extension.lowercase()) {
            "mp3" -> "audio/mpeg"; "m4a", "mp4" -> "audio/mp4"; "aac" -> "audio/aac"; "amr" -> "audio/amr"
            "wav" -> "audio/wav"; "ogg", "opus" -> "audio/ogg"; "3gp" -> "audio/3gpp"; "flac" -> "audio/flac"; "webm" -> "audio/webm"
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

        private fun channel(c: Context, id: String, name: String, importance: Int) {
            c.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(id, name, importance))
        }

        private fun progress(c: Context, text: String): ForegroundInfo {
            channel(c, "progress", "Upload in progress", NotificationManager.IMPORTANCE_LOW)
            val n = NotificationCompat.Builder(c, "progress")
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle("TF Call Sync")
                .setContentText(text)
                .setOngoing(true)
                .build()
            return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else ForegroundInfo(2, n)
        }

        private fun notify(c: Context, title: String, text: String) {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            channel(c, "sync", "Call sync", NotificationManager.IMPORTANCE_DEFAULT)
            val n = NotificationCompat.Builder(c, "sync")
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true)
                .build()
            try { NotificationManagerCompat.from(c).notify(1, n) } catch (_: SecurityException) {}
        }
    }
}
