package com.thoughtflows.callsync

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class AuthError(msg: String) : Exception(msg)
/** [retry]: worth trying again later (server busy, storage hiccup); false = this recording is refused. */
class HttpError(val code: Int, msg: String, val retry: Boolean = code !in 400..499 || code in setOf(408, 409, 425, 429)) : Exception(msg)
class StoppedError : Exception("Upload stopped")

/** Talks to the ThoughtFlows server (same endpoints the dashboard uses). */
object Api {
    private fun call(method: String, url: String, token: String?, body: JSONObject?): JSONObject {
        val con = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 30_000
            readTimeout = 90_000 // the Render server can take a while to wake up
            setRequestProperty("Accept", "application/json")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) con.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = con.responseCode
            val text = (if (code in 200..299) con.inputStream else con.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            if (code == 401) throw AuthError(json.optString("error", json.optString("message", "Please sign in again")))
            if (code !in 200..299) throw HttpError(code, json.optString("error", json.optString("message", "Server error $code")))
            return json
        } finally {
            con.disconnect()
        }
    }

    /** Email + password → recordings-only device token (valid ~6 months). */
    fun signIn(base: String, email: String, password: String): JSONObject {
        val login = call("POST", "$base/auth/login", null, JSONObject().put("email", email).put("password", password))
        val session = login.optJSONObject("user")?.optString("token").orEmpty()
        if (session.isBlank()) throw AuthError(login.optString("message", "Sign-in failed"))
        return call("POST", "$base/auth/device-token", session, JSONObject())
    }

    fun check(base: String, token: String) = call("GET", "$base/auth/device-check", token, null)

    fun uploadUrl(base: String, token: String, f: File) = call(
        "POST", "$base/recordings/phone-sync/upload-url", token,
        JSONObject().put("fileName", f.name).put("fileSize", f.length())
    )

    /** PUT the file straight into the academy's S3 bucket using the signed link. */
    fun putFile(uploadUrl: String, f: File, mime: String, stopped: () -> Boolean = { false }) {
        val size = f.length()
        val con = (URL(uploadUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "PUT"
            doOutput = true
            connectTimeout = 30_000
            readTimeout = 120_000
            setRequestProperty("Content-Type", mime)
            setFixedLengthStreamingMode(size)
        }
        try {
            f.inputStream().use { input ->
                val out = con.outputStream
                val buf = ByteArray(64 * 1024)
                var left = size
                while (left > 0) {
                    if (stopped()) throw StoppedError()
                    val n = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                    if (n < 0) throw IOException("The recording changed while uploading")
                    out.write(buf, 0, n)
                    left -= n
                }
                out.close()
            }
            if (f.length() != size) throw IOException("The recording was still being saved")
            val code = con.responseCode
            if (code !in 200..299) throw HttpError(code, "Storage upload failed ($code)", retry = true)
        } finally {
            con.disconnect()
        }
    }

    /** [callTime]: when the call was made, 0 = not known (a file added by hand). */
    fun phoneSync(base: String, token: String, f: File, storageKey: String, storageUrl: String, durationSec: Int, callTime: Long,
                  name: String = "", phone: String = "", contactSource: String = "", callType: String = "") = call(
        "POST", "$base/recordings/phone-sync", token,
        JSONObject()
            .put("fileName", f.name)
            .put("storageKey", storageKey)
            .put("storageUrl", storageUrl)
            .put("durationSeconds", durationSec)
            .put("lastModified", callTime)
            .put("leadName", name)
            .put("leadPhone", phone)
            .put("contactSource", contactSource)
            .put("callType", callType)
    )

    /** Correct the student name / number on a recording already in the dashboard. */
    fun updateContact(base: String, token: String, recId: String, name: String, phone: String, callType: String = "") = call(
        "PATCH", "$base/recordings/$recId/contact", token,
        JSONObject().put("leadName", name).put("leadPhone", phone).put("callType", callType)
    )
}
