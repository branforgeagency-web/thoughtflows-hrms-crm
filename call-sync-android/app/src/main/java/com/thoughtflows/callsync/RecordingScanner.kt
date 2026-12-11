package com.thoughtflows.callsync

import android.content.Context
import android.os.Environment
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
    val AUDIO_EXTS = setOf("m4a", "mp3", "amr", "aac", "wav", "ogg", "opus", "3gp", "mp4", "flac")

    fun folders(c: Context): List<File> {
        val root = Environment.getExternalStorageDirectory()
        val extra = Prefs.extraFolder(c)
        val list = CANDIDATES.map { File(root, it) } +
            (if (extra.isNotBlank()) listOf(File(root, extra)) else emptyList()) +
            listOfNotNull(pickedDir(c)) // recordings the HR added with "Add recordings"
        return list.filter { it.isDirectory }.distinctBy { it.canonicalPath }
    }

    /** App folder holding copies of recordings the HR picked (WhatsApp calls, shared files…). */
    fun pickedDir(c: Context): File? = c.getExternalFilesDir("picked")?.apply { mkdirs() }

    /** WhatsApp call: picked/recorded by a WhatsApp recorder, or "whatsapp" in the file / folder name. */
    fun looksWhatsApp(f: File) = f.absolutePath.contains("whatsapp", ignoreCase = true)

    /** Every call recording from the last [days] days, newest first — the list the HR picks from. */
    fun recent(c: Context, days: Int): List<File> {
        val from = System.currentTimeMillis() - days * 24L * 3600 * 1000
        return folders(c).flatMap { dir -> dir.walkTopDown().maxDepth(3).filter { it.isFile }.toList() }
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

    /** Recordings not yet uploaded, oldest first. Files changed in the last minute are skipped (call may still be on). */
    fun pending(c: Context): List<File> {
        val since = Prefs.since(c)
        val done = Prefs.doneKeys(c)
        val settled = System.currentTimeMillis() - 60_000
        return folders(c).flatMap { dir -> dir.walkTopDown().maxDepth(3).filter { it.isFile }.toList() }
            .filter { it.extension.lowercase() in AUDIO_EXTS && it.length() > 0 }
            .filter { it.lastModified() in since..settled }
            .filter { Prefs.keyOf(it) !in done }
            .distinctBy { it.canonicalPath }
            .sortedBy { it.lastModified() }
    }
}
