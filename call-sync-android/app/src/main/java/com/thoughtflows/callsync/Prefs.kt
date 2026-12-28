package com.thoughtflows.callsync

import android.content.Context
import org.json.JSONObject
import java.io.File

/** Small key-value store for the sign-in and sync status, plus the list of files already sent. */
object Prefs {
    private fun sp(c: Context) = c.getSharedPreferences("callsync", Context.MODE_PRIVATE)

    /** The address is stored only when someone typed another one, so an app update can move every phone. */
    fun apiBase(c: Context): String {
        val saved = sp(c).getString("api", null)?.trim()?.trimEnd('/').orEmpty()
        // Older builds stored the address at sign-in; the server left Render in December 2026
        return if (saved.isBlank() || saved.contains("onrender.com")) BuildConfig.DEFAULT_API else saved
    }
    fun setApiBase(c: Context, v: String) {
        val url = v.trim().trimEnd('/')
        sp(c).edit().apply { if (url.isBlank() || url == BuildConfig.DEFAULT_API) remove("api") else putString("api", url) }.apply()
    }

    fun token(c: Context): String? = sp(c).getString("token", null)
    fun name(c: Context): String = sp(c).getString("name", "") ?: ""
    fun email(c: Context): String = sp(c).getString("email", "") ?: ""

    fun signIn(c: Context, token: String, name: String, email: String) {
        // Calls ticked by one HR must never go up under another HR's name
        if (!email.equals(email(c), ignoreCase = true)) clearQueue(c)
        sp(c).edit().putString("token", token).putString("name", name).putString("email", email).apply()
    }

    fun signOut(c: Context) = sp(c).edit().remove("token").apply()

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

    // Everything below lives in small files; the upload and the screen use them at the same time
    private val lock = Any()
    private fun readJson(f: File): JSONObject = try { JSONObject(f.readText()) } catch (_: Exception) { JSONObject() }
    private fun write(f: File, text: String) { // never leaves a half-written file behind
        val tmp = File(f.path + ".tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(f)) { f.writeText(text); tmp.delete() }
    }

    // ---- name / number the HR typed for a call (+ its dashboard id once synced) ----
    /** [at]: when the call was made, kept for files added by hand (0 = not known). */
    data class Contact(val name: String, val phone: String, val recId: String, val whatsapp: Boolean? = null, val at: Long? = null)
    private fun contactsFile(c: Context) = File(c.filesDir, "contacts.json")
    private fun toContact(o: JSONObject) = Contact(o.optString("name"), o.optString("phone"), o.optString("recId"),
        if (o.has("whatsapp")) o.optBoolean("whatsapp") else null, if (o.has("at")) o.optLong("at") else null)
    fun contact(c: Context, f: File): Contact? = synchronized(lock) { readJson(contactsFile(c)).optJSONObject(keyOf(f))?.let { toContact(it) } }
    fun contacts(c: Context): Map<String, Contact> = synchronized(lock) {
        val all = readJson(contactsFile(c))
        val out = HashMap<String, Contact>()
        for (k in all.keys()) all.optJSONObject(k)?.let { out[k] = toContact(it) }
        out
    }
    fun saveContact(c: Context, f: File, name: String? = null, phone: String? = null, recId: String? = null, whatsapp: Boolean? = null, at: Long? = null) = synchronized(lock) {
        val all = readJson(contactsFile(c))
        val o = all.optJSONObject(keyOf(f)) ?: JSONObject()
        if (name != null) o.put("name", name.trim())
        if (phone != null) o.put("phone", phone.filter { it.isDigit() })
        if (recId != null) o.put("recId", recId)
        if (whatsapp != null) o.put("whatsapp", whatsapp)
        if (at != null) o.put("at", at)
        all.put(keyOf(f), o)
        write(contactsFile(c), all.toString())
    }

    // ---- calls waiting to upload (one path per line). Kept until each one is really in the dashboard ----
    private fun queueFile(c: Context) = File(c.filesDir, "queue.txt")
    fun queue(c: Context): List<String> = synchronized(lock) {
        queueFile(c).takeIf { it.exists() }?.readLines()?.filter { it.isNotBlank() } ?: emptyList()
    }
    fun enqueue(c: Context, paths: List<String>) = synchronized(lock) {
        write(queueFile(c), (queue(c) + paths).distinct().joinToString("\n"))
        val failed = readJson(failedFile(c))
        paths.forEach { failed.remove(it) }
        write(failedFile(c), failed.toString())
    }
    fun dequeue(c: Context, path: String) = synchronized(lock) { write(queueFile(c), (queue(c) - path).joinToString("\n")) }
    fun clearQueue(c: Context) = synchronized(lock) { queueFile(c).delete(); failedFile(c).delete(); Unit }

    // ---- calls that could not be uploaded: path → why. The HR can tick them again ----
    private fun failedFile(c: Context) = File(c.filesDir, "failed.json")
    fun failed(c: Context): Map<String, String> = synchronized(lock) {
        val o = readJson(failedFile(c))
        o.keys().asSequence().associateWith { o.optString(it) }
    }
    fun markFailed(c: Context, path: String, why: String) = synchronized(lock) {
        write(failedFile(c), readJson(failedFile(c)).put(path, why).toString())
        dequeue(c, path)
    }

    // ---- files already uploaded (one "name|size" per line) ----
    private fun doneFile(c: Context) = File(c.filesDir, "done.txt")
    fun doneKeys(c: Context): Set<String> = synchronized(lock) {
        doneFile(c).takeIf { it.exists() }?.readLines()?.filter { it.isNotBlank() }?.toSet() ?: emptySet()
    }
    fun markDone(c: Context, key: String) = synchronized(lock) { doneFile(c).appendText("$key\n") }
    /** "Send again" on a synced call. */
    fun unmarkDone(c: Context, key: String) = synchronized(lock) { write(doneFile(c), (doneKeys(c) - key).joinToString("") { "$it\n" }) }
    fun keyOf(f: File) = "${f.name}|${f.length()}"
}
