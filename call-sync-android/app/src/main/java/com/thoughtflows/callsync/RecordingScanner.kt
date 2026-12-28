package com.thoughtflows.callsync

import android.content.Context
import android.os.Environment
import android.telecom.TelecomManager
import java.io.File

/**
 * Finds call recordings saved by the phone's own dialer. Each brand keeps them in a
 * different folder; the HR can add another folder in the app if theirs is not listed.
 */
object RecordingScanner {
    private val CANDIDATES = listOf(
        "Recordings/Call",                      // Samsung (One UI 4+), newer Xiaomi / HyperOS
        "Recordings/Call Recordings",           // OnePlus, Realme, OPPO (ColorOS dialer)
        "Music/Recordings/Call Recordings",     // older Realme / OPPO
        "Recordings/Record/Call",               // Vivo
        "Record/Call",                          // older Vivo
        "Recordings/Sound records/Call",        // Vivo / iQOO
        "MIUI/sound_recorder/call_rec",         // Xiaomi / Redmi / POCO (MIUI)
        "Call",                                 // older Samsung
        "Sounds/CallRecordings",
        "CallRecordings",
        "Recordings/CallRecord",
        "PhoneRecord",                          // Huawei / Honor
        "Sounds/Call",
        "Recorder/call",
        "Music/Call Recordings",
        // Apps that also record WhatsApp calls (e.g. Cube ACR)
        "CubeCallRecorder/All",
        "Recordings/CubeCallRecorder/All",
        "Music/CubeCallRecorder/All",
        "Download/CubeCallRecorder/All"
    )
    val AUDIO_EXTS = setOf("m4a", "mp3", "amr", "aac", "wav", "ogg", "opus", "3gp", "mp4", "flac", "webm")

    /** Folders where this phone saves its call recordings (empty = none found). */
    fun callFolders(c: Context): List<File> {
        val root = Environment.getExternalStorageDirectory()
        val extra = Prefs.extraFolder(c)
        val list = CANDIDATES.map { File(root, it) } +
            (if (extra.isNotBlank()) listOf(File(root, extra)) else emptyList())
        return list.filter { it.isDirectory }.distinctBy { it.canonicalPath }
    }

    /** The Google "Phone" app keeps its recordings to itself: no other app can read them. */
    fun usesGoogleDialer(c: Context): Boolean = try {
        c.getSystemService(TelecomManager::class.java)?.defaultDialerPackage == "com.google.android.dialer"
    } catch (_: Exception) { false }

    /** App folder holding copies of recordings the HR picked (WhatsApp calls, shared files…). */
    fun pickedDir(c: Context): File? = c.getExternalFilesDir("picked")?.apply { mkdirs() }

    fun isPicked(c: Context, f: File) = pickedDir(c)?.let { f.absolutePath.startsWith(it.absolutePath + File.separator) } == true

    /** When the call was made; 0 when a file added by hand doesn't say. */
    fun callTime(c: Context, f: File, saved: Prefs.Contact?): Long = saved?.at ?: if (isPicked(c, f)) 0L else f.lastModified()

    /** False while the phone may still be writing the file (the call is on, or ended seconds ago). */
    fun isComplete(c: Context, f: File, now: Long = System.currentTimeMillis()) =
        isPicked(c, f) || kotlin.math.abs(now - f.lastModified()) >= 60_000

    /** WhatsApp call: picked/recorded by a WhatsApp recorder, or "whatsapp" in the file / folder name. */
    fun looksWhatsApp(f: File) = f.absolutePath.contains("whatsapp", ignoreCase = true)

    /** Every call recording from the last [days] days, newest first — the list the HR picks from. */
    fun recent(c: Context, days: Int): List<File> {
        val from = System.currentTimeMillis() - days * 24L * 3600 * 1000
        return (callFolders(c) + listOfNotNull(pickedDir(c))).flatMap { dir -> dir.walkTopDown().maxDepth(3).filter { it.isFile }.toList() }
            .filter { it.extension.lowercase() in AUDIO_EXTS && it.length() > 0 && it.lastModified() >= from }
            .distinctBy { it.canonicalPath }
            .sortedByDescending { it.lastModified() }
            .take(300)
    }

    /** Readable name from the phone's file name: "Call recording Priya_251210_103000.m4a" → "Priya". */
    fun displayName(f: File): String {
        var n = f.nameWithoutExtension
            .replace(Regex("(?i)^(call ?recording|call ?record|rec)[ _-]+"), "")
            .replace(Regex("[_ -]*\\d{6,8}[_ -]?\\d{4,6}$"), "")   // trailing date_time
            .replace(Regex("[_ -]*\\d{12,14}$"), "")                 // trailing 20251210103000
            .replace('_', ' ').trim()
        if (n.isBlank()) n = f.nameWithoutExtension
        return n
    }
}
