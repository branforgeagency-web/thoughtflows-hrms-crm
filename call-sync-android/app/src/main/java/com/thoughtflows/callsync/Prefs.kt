package com.thoughtflows.callsync

import android.content.Context
import org.json.JSONObject
import java.io.File

/** Small key-value store for the sign-in and sync status, plus the list of files already sent. */
object Prefs {
    private fun sp(c: Context) = c.getSharedPreferences("callsync", Context.MODE_PRIVATE)

    fun apiBase(c: Context): String = sp(c).getString("api", BuildConfig.DEFAULT_API)!!.trimEnd('/')
    fun setApiBase(c: Context, v: String) = sp(c).edit().putString("api", v.trim().trimEnd('/')).apply()

    fun token(c: Context): String? = sp(c).getString("token", null)
    fun name(c: Context): String = sp(c).getString("name", "") ?: ""
    fun email(c: Context): String = sp(c).getString("email", "") ?: ""

    fun signIn(c: Context, token: String, name: String, email: String) {
        val e = sp(c).edit().putString("token", token).putString("name", name).putString("email", email)
        // First sign-in on this phone: send the last 3 days of calls, not the whole history
        if (!sp(c).contains("since")) e.putLong("since", System.currentTimeMillis() - 3L * 24 * 3600 * 1000)
        e.apply()
    }

    fun signOut(c: Context) = sp(c).edit().remove("token").apply()

    /** Only recordings modified after this time are uploaded. */
    fun since(c: Context): Long = sp(c).getLong("since", 0L)

    private const val wifiOnlyKey = "wifiOnly"
    fun wifiOnly(c: Context) = sp(c).getBoolean(wifiOnlyKey, false)
    fun setWifiOnly(c: Context, v: Boolean) = sp(c).edit().putBoolean(wifiOnlyKey, v).apply()

    /** Extra folder path typed by the HR when the phone saves recordings somewhere unusual. */
    fun extraFolder(c: Context) = sp(c).getString("extraFolder", "") ?: ""
    fun setExtraFolder(c: Context, v: String) = sp(c).edit().putString("extraFolder", v.trim().trim('/')).apply()

    fun status(c: Context) = sp(c).getString("status", "Nothing synced yet") ?: ""
    fun setStatus(c: Context, v: String) = sp(c).edit().putString("status", v).apply()

    fun syncing(c: Context) = sp(c).getBoolean("syncing", false)
    fun setSyncing(c: Context, v: Boolean) = sp(c).edit().putBoolean("syncing", v).apply()

    fun totalSent(c: Context) = sp(c).getInt("sent", 0)
    fun addSent(c: Context, n: Int) = sp(c).edit().putInt("sent", totalSent(c) + n).apply()

    // ---- name / number the HR typed for a call (+ its dashboard id once synced) ----
    data class Contact(val name: String, val phone: String, val recId: String, val whatsapp: Boolean? = null)
    private fun contactsFile(c: Context) = File(c.filesDir, "contacts.json")
    private fun contactsJson(c: Context): JSONObject =
        try { JSONObject(contactsFile(c).readText()) } catch (_: Exception) { JSONObject() }
    fun contact(c: Context, f: File): Contact? = contactsJson(c).optJSONObject(keyOf(f))?.let {
        Contact(it.optString("name"), it.optString("phone"), it.optString("recId"), if (it.has("whatsapp")) it.optBoolean("whatsapp") else null)
    }
    @Synchronized
    fun saveContact(c: Context, f: File, name: String? = null, phone: String? = null, recId: String? = null, whatsapp: Boolean? = null) {
        val all = contactsJson(c)
        val o = all.optJSONObject(keyOf(f)) ?: JSONObject()
        if (name != null) o.put("name", name.trim())
        if (phone != null) o.put("phone", phone.filter { it.isDigit() })
        if (recId != null) o.put("recId", recId)
        if (whatsapp != null) o.put("whatsapp", whatsapp)
        all.put(keyOf(f), o)
        contactsFile(c).writeText(all.toString())
    }

    // ---- files already uploaded (one "name|size" per line) ----
    private fun doneFile(c: Context) = File(c.filesDir, "done.txt")
    fun doneKeys(c: Context): MutableSet<String> =
        doneFile(c).takeIf { it.exists() }?.readLines()?.filter { it.isNotBlank() }?.toMutableSet() ?: mutableSetOf()
    fun markDone(c: Context, key: String) = doneFile(c).appendText("$key\n")
    fun keyOf(f: File) = "${f.name}|${f.length()}"
}
