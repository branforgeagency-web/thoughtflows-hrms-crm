package com.thoughtflows.callsync

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import kotlin.concurrent.thread

/** One screen: sign in, then shows sync status and the permissions the phone needs. */
class MainActivity : AppCompatActivity() {

    private lateinit var root: LinearLayout
    private val ui = Handler(Looper.getMainLooper())
    private val refresher = object : Runnable {
        override fun run() { if (Prefs.token(this@MainActivity) != null) render(); ui.postDelayed(this, 4000) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(20), dp(20), dp(20)) }
        setContentView(ScrollView(this).apply { addView(root) })
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
    }

    override fun onResume() {
        super.onResume()
        render()
        ui.postDelayed(refresher, 4000)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(refresher)
    }

    private fun render() {
        root.removeAllViews()
        if (Prefs.token(this) == null) renderSignIn() else renderStatus()
    }

    // ---------------- sign in ----------------
    private fun renderSignIn() {
        title("TF Call Sync")
        text("Sign in with your ThoughtFlows dashboard login. Your phone's call recordings will then upload to the dashboard automatically.")
        val email = input("Email", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS or InputType.TYPE_CLASS_TEXT).apply { setText(Prefs.email(this@MainActivity)) }
        val pass = input("Password", InputType.TYPE_TEXT_VARIATION_PASSWORD or InputType.TYPE_CLASS_TEXT)
        val server = input("Server", InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_CLASS_TEXT).apply { setText(Prefs.apiBase(this@MainActivity)); textSize = 12f }
        val msg = text("")
        button("Sign in") { btn ->
            btn.isEnabled = false
            msg.text = "Signing in… (the server can take up to a minute to wake up)"
            val base = server.text.toString().trim().trimEnd('/')
            thread {
                try {
                    val r = Api.signIn(base, email.text.toString().trim(), pass.text.toString())
                    Prefs.setApiBase(this, base)
                    Prefs.signIn(this, r.getString("token"), r.optString("name"), r.optString("email"))
                    SyncWorker.schedule(this)
                    runOnUiThread { render() }
                } catch (e: Exception) {
                    runOnUiThread { msg.text = e.message ?: "Sign-in failed"; btn.isEnabled = true }
                }
            }
        }
    }

    // ---------------- status ----------------
    @SuppressLint("BatteryLife")
    private fun renderStatus() {
        title("TF Call Sync")
        text("Signed in as ${Prefs.name(this).ifBlank { Prefs.email(this) }}")

        section("Status")
        val hasAccess = SyncWorker.hasFileAccess(this)
        text(Prefs.status(this))
        text("Uploaded from this phone: ${Prefs.totalSent(this)}")
        if (hasAccess) {
            val folders = RecordingScanner.folders(this)
            text(if (folders.isEmpty()) "⚠ No call-recording folder found. Turn on call recording in your Phone app, make one call, then check again — or add the folder below."
                 else "Watching: " + folders.joinToString { it.absolutePath.substringAfter("/0/") })
            text("Waiting to upload: ${RecordingScanner.pending(this).size}")
        }

        section("Setup")
        if (!hasAccess) {
            text("1. Allow access to files so the app can read your call recordings.")
            button("Allow file access") { requestFileAccess() }
        } else text("✓ File access allowed")
        val pm = getSystemService(PowerManager::class.java)
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            text("2. Let the app run in the background (otherwise the phone may stop it).")
            button("Allow background sync") {
                startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
            }
        } else text("✓ Background sync allowed")

        section("Actions")
        button("Sync now") { SyncWorker.syncNow(this); Toast.makeText(this, "Syncing…", Toast.LENGTH_SHORT).show() }
        CheckBox(this).apply {
            text = "Upload on Wi-Fi only"
            isChecked = Prefs.wifiOnly(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setWifiOnly(this@MainActivity, v); SyncWorker.schedule(this@MainActivity) }
            root.addView(this)
        }

        section("Recordings in another folder?")
        val extra = input("e.g. Recordings/MyCalls", InputType.TYPE_CLASS_TEXT).apply { setText(Prefs.extraFolder(this@MainActivity)) }
        button("Save folder") {
            Prefs.setExtraFolder(this, extra.text.toString())
            Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show()
            render()
        }

        section("")
        button("Sign out") {
            Prefs.signOut(this)
            SyncWorker.cancel(this)
            render()
        }
    }

    private fun requestFileAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            }
        } else {
            requestPermissions(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), 1)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        render()
    }

    // ---------------- tiny view helpers ----------------
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun title(s: String) = TextView(this).apply { text = s; textSize = 22f; setTypeface(null, Typeface.BOLD); setPadding(0, 0, 0, dp(8)); root.addView(this) }
    private fun section(s: String) = TextView(this).apply { text = s; textSize = 15f; setTypeface(null, Typeface.BOLD); setPadding(0, dp(18), 0, dp(4)); root.addView(this) }
    private fun text(s: String) = TextView(this).apply { text = s; textSize = 14f; setPadding(0, dp(3), 0, dp(3)); root.addView(this) }
    private fun input(hint: String, type: Int) = EditText(this).apply { this.hint = hint; inputType = type; isSingleLine = true; root.addView(this) }
    private fun button(label: String, onClick: (Button) -> Unit) = Button(this).apply {
        text = label
        setOnClickListener { onClick(this) }
        root.addView(this, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) })
    }
}
