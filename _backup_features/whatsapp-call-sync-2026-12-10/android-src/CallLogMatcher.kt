package com.thoughtflows.callsync

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CallLog
import androidx.core.content.ContextCompat
import java.io.File
import kotlin.math.abs

/**
 * Finds the call a recording belongs to in the phone's call log, which gives the
 * student's real number and the contact name saved on the phone. A recording file
 * is written while the call is on and finished when it ends, so its time sits
 * between the call's start and a little after its end.
 */
object CallLogMatcher {
    data class Call(val number: String, val name: String, val start: Long, val durationSec: Long, val incoming: Boolean)

    fun hasAccess(c: Context) =
        ContextCompat.checkSelfPermission(c, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

    /** Calls from the last [days] days (newest first). Empty without permission. */
    fun load(c: Context, days: Int): List<Call> {
        if (!hasAccess(c)) return emptyList()
        val from = System.currentTimeMillis() - (days + 1) * 24L * 3600 * 1000
        val out = mutableListOf<Call>()
        try {
            c.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.TYPE),
                "${CallLog.Calls.DATE} >= ?", arrayOf(from.toString()),
                "${CallLog.Calls.DATE} DESC"
            )?.use { cur ->
                while (cur.moveToNext()) {
                    val digits = (cur.getString(0) ?: "").filter { it.isDigit() }
                    if (digits.length < 10) continue // hidden / short codes
                    out.add(Call(
                        number = digits.takeLast(10),
                        name = cur.getString(1) ?: "",
                        start = cur.getLong(2),
                        durationSec = cur.getLong(3),
                        incoming = cur.getInt(4) == CallLog.Calls.INCOMING_TYPE
                    ))
                }
            }
        } catch (_: Exception) { /* no access on this phone */ }
        return out
    }

    /** The call this recording was made during, or null when nothing fits closely enough. */
    fun match(f: File, calls: List<Call>): Call? {
        val t = f.lastModified()
        return calls
            .filter { it.durationSec > 0 }
            .map { call ->
                val end = call.start + call.durationSec * 1000
                // inside the call → perfect; otherwise how far from its end
                val gap = if (t in (call.start - 30_000)..(end + 30_000)) 0L else abs(t - end)
                call to gap
            }
            .filter { it.second <= 3 * 60_000 } // within 3 minutes of the call ending
            .minByOrNull { it.second }?.first
    }
}
