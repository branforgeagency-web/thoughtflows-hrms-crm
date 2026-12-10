package com.thoughtflows.callsync

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.concurrent.thread

/** One screen in ThoughtFlows colours: sign in, then sync status, setup steps and actions. */
class MainActivity : AppCompatActivity() {

    // ---- ThoughtFlows palette (from the logo) ----
    private val navyDark = Color.parseColor("#1B2A3D")
    private val navy = Color.parseColor("#2A4058")
    private val teal = Color.parseColor("#30B4B8")
    private val tealDark = Color.parseColor("#20888F")
    private val tealSoft = Color.parseColor("#E3F5F5")
    private val ink = Color.parseColor("#1F2D3D")
    private val muted = Color.parseColor("#6B7785")
    private val line = Color.parseColor("#DCE3EA")
    private val pageBg = Color.parseColor("#F3F6F9")
    private val green = Color.parseColor("#16A34A")
    private val amber = Color.parseColor("#D97706")
    private val red = Color.parseColor("#DC2626")

    private lateinit var page: LinearLayout
    private var topInset = 0
    private var bottomInset = 0
    private val ui = Handler(Looper.getMainLooper())
    private val refresher = object : Runnable {
        override fun run() { if (Prefs.token(this@MainActivity) != null) render(); ui.postDelayed(this, 5000) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Header colour runs under the status bar (white status icons)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        page = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(this).apply { setBackgroundColor(pageBg); isFillViewport = true; addView(page) }
        setContentView(scroll)
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { v, insets ->
            // Status / navigation bars: redraw once when they are first known
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            if (bars.top != topInset || bars.bottom != bottomInset) { topInset = bars.top; bottomInset = bars.bottom; render() }
            // Keyboard: only lift the page above it. Never redraw here — a redraw takes the
            // focus off the email / password box and closes the keyboard again.
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            v.setPadding(0, 0, 0, maxOf(0, ime - bars.bottom))
            insets
        }
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
    }

    override fun onResume() {
        super.onResume()
        render()
        ui.postDelayed(refresher, 5000)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(refresher)
    }

    private fun render() {
        page.removeAllViews()
        val signedIn = Prefs.token(this) != null
        header(if (signedIn) "Hi ${firstName()} 👋" else "Call recordings, uploaded automatically")
        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(18), dp(16), dp(24) + bottomInset)
        }
        page.addView(body)
        if (signedIn) renderStatus(body) else renderSignIn(body)
        body.addView(footer())
    }

    private fun firstName() = Prefs.name(this).trim().split(" ").firstOrNull()?.takeIf { it.isNotBlank() } ?: "there"

    // ---------------- header ----------------
    private fun header(subtitle: String) {
        val h = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), topInset + dp(22), dp(22), dp(28))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(navyDark, navy, tealDark)).apply {
                cornerRadii = floatArrayOf(0f, 0f, 0f, 0f, dpf(28), dpf(28), dpf(28), dpf(28))
            }
        }
        // Full ThoughtFlows logo on a white plate
        val plate = FrameLayout(this).apply {
            setPadding(dp(14), dp(10), dp(14), dp(10))
            background = rounded(Color.WHITE, 16f)
            elevation = dpf(4)
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.tf_logo)
                adjustViewBounds = true
                maxHeight = dp(46)
                contentDescription = "ThoughtFlows"
            }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(46)))
        }
        h.addView(plate, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        h.addView(label("Call Sync", 28f, Color.WHITE, bold = true).apply { setPadding(0, dp(20), 0, 0); letterSpacing = 0.01f })
        h.addView(label(subtitle, 15f, Color.argb(220, 255, 255, 255)).apply { setPadding(0, dp(4), 0, 0) })
        page.addView(h)
    }

    // ---------------- sign in ----------------
    private fun renderSignIn(body: LinearLayout) {
        val c = card(body)
        c.addView(label("Sign in", 20f, ink, bold = true))
        c.addView(label("Use your ThoughtFlows dashboard email and password. Your phone's call recordings will then reach the dashboard on their own.", 14f, muted).apply { setPadding(0, dp(4), 0, dp(14)) })
        val email = field(c, "Email", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS).apply { setText(Prefs.email(this@MainActivity)) }
        val pass = field(c, "Password", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val server = field(c, "Server", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI).apply {
            setText(Prefs.apiBase(this@MainActivity)); textSize = 12f; visibility = View.GONE
        }
        val msg = label("", 13f, red).apply { visibility = View.GONE; setPadding(0, dp(6), 0, 0) }
        c.addView(msg)
        primaryButton(c, "Sign in") { btn ->
            btn.isEnabled = false
            btn.alpha = 0.7f
            msg.visibility = View.VISIBLE
            msg.setTextColor(muted)
            msg.text = "Signing in… the server can take up to a minute to wake up."
            val base = server.text.toString().trim().trimEnd('/')
            thread {
                try {
                    val r = Api.signIn(base, email.text.toString().trim(), pass.text.toString())
                    Prefs.setApiBase(this, base)
                    Prefs.signIn(this, r.getString("token"), r.optString("name"), r.optString("email"))
                    SyncWorker.schedule(this)
                    runOnUiThread { render() }
                } catch (e: Exception) {
                    runOnUiThread {
                        msg.setTextColor(red)
                        msg.text = e.message ?: "Sign-in failed"
                        btn.isEnabled = true
                        btn.alpha = 1f
                    }
                }
            }
        }
        c.addView(label("Server settings", 13f, tealDark, bold = true).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, 0)
            setOnClickListener { server.visibility = if (server.visibility == View.GONE) View.VISIBLE else View.GONE }
        })
    }

    // ---------------- signed in ----------------
    @SuppressLint("BatteryLife")
    private fun renderStatus(body: LinearLayout) {
        val hasAccess = SyncWorker.hasFileAccess(this)
        val pm = getSystemService(PowerManager::class.java)
        val bgOk = pm.isIgnoringBatteryOptimizations(packageName)
        val status = Prefs.status(this)
        val folders = if (hasAccess) RecordingScanner.folders(this) else emptyList()
        val waiting = if (hasAccess) RecordingScanner.pending(this).size else 0

        // ---- status card ----
        val s = card(body)
        val (pillText, pillColor) = when {
            !hasAccess -> "Needs file access" to amber
            folders.isEmpty() -> "No recording folder" to amber
            status.contains("failed") -> "Retrying" to amber
            status.startsWith("Last sync") -> "Syncing automatically" to green
            else -> "Ready" to tealDark
        }
        s.addView(pill(pillText, pillColor))
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.BOTTOM; setPadding(0, dp(14), 0, 0) }
        row.addView(label("${Prefs.totalSent(this)}", 40f, navy, bold = true))
        row.addView(label("  recordings uploaded\n  from this phone", 13f, muted).apply { setPadding(0, 0, 0, dp(8)) })
        s.addView(row)
        s.addView(divider())
        infoLine(s, "Last activity", status)
        if (hasAccess) {
            infoLine(s, "Waiting to upload", "$waiting")
            infoLine(s, "Watching", if (folders.isEmpty()) "Not found — turn on call recording in your Phone app, make one call, then check again." else folders.joinToString("\n") { it.absolutePath.substringAfter("/0/") })
        }
        primaryButton(s, "Sync now") { SyncWorker.syncNow(this); Toast.makeText(this, "Syncing…", Toast.LENGTH_SHORT).show() }

        // ---- setup card ----
        val st = card(body)
        st.addView(sectionTitle("Setup"))
        step(st, 1, hasAccess, "File access", "Lets the app read your phone's call recordings.", "Allow file access") { requestFileAccess() }
        step(st, 2, bgOk, "Background sync", "Stops the phone from pausing the upload.", "Allow background sync") {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }

        // ---- preferences card ----
        val p = card(body)
        p.addView(sectionTitle("Preferences"))
        val sw = SwitchCompat(this).apply {
            text = "Upload on Wi-Fi only"
            textSize = 15f
            setTextColor(ink)
            isChecked = Prefs.wifiOnly(this@MainActivity)
            thumbTintList = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(teal, Color.WHITE))
            trackTintList = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(tealSoft, line))
            setOnCheckedChangeListener { _, v -> Prefs.setWifiOnly(this@MainActivity, v); SyncWorker.schedule(this@MainActivity) }
            setPadding(0, dp(6), 0, dp(10))
        }
        p.addView(sw, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        p.addView(divider())
        p.addView(label("Recordings saved in another folder?", 14f, ink, bold = true).apply { setPadding(0, dp(4), 0, dp(8)) })
        val extra = field(p, "e.g. Recordings/MyCalls", InputType.TYPE_CLASS_TEXT).apply { setText(Prefs.extraFolder(this@MainActivity)) }
        outlineButton(p, "Save folder") {
            Prefs.setExtraFolder(this, extra.text.toString())
            Toast.makeText(this, "Folder saved", Toast.LENGTH_SHORT).show()
            render()
        }

        // ---- account ----
        val a = card(body)
        a.addView(label("Signed in as", 12f, muted))
        a.addView(label(Prefs.name(this).ifBlank { "HR" }, 16f, ink, bold = true).apply { setPadding(0, dp(2), 0, 0) })
        a.addView(label(Prefs.email(this), 13f, muted))
        outlineButton(a, "Sign out", red) {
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

    // ---------------- building blocks ----------------
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun dpf(v: Int) = v * resources.displayMetrics.density
    private fun dpf(v: Float) = v * resources.displayMetrics.density

    private fun rounded(color: Int, radiusDp: Float, strokeColor: Int? = null) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dpf(radiusDp)
        if (strokeColor != null) setStroke(dp(1), strokeColor)
    }

    private fun label(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = s
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        setLineSpacing(0f, 1.15f)
    }

    private fun sectionTitle(s: String) = label(s, 17f, ink, bold = true).apply { setPadding(0, 0, 0, dp(10)) }

    private fun card(parent: LinearLayout) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(18), dp(18), dp(18), dp(18))
        background = rounded(Color.WHITE, 20f)
        elevation = dpf(2)
        parent.addView(this, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(14) })
    }

    private fun divider() = View(this).apply {
        setBackgroundColor(line)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1).apply { topMargin = dp(14); bottomMargin = dp(10) }
    }

    private fun pill(text: String, color: Int) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(10), dp(5), dp(12), dp(5))
        background = rounded(Color.argb(28, Color.red(color), Color.green(color), Color.blue(color)), 50f)
        addView(View(this@MainActivity).apply { background = rounded(color, 50f) }, LinearLayout.LayoutParams(dp(8), dp(8)).apply { rightMargin = dp(7) })
        addView(label(text, 13f, color, bold = true))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    private fun infoLine(parent: LinearLayout, key: String, value: String) {
        parent.addView(label(key.uppercase(), 11f, muted, bold = true).apply { letterSpacing = 0.06f; setPadding(0, dp(8), 0, dp(2)) })
        parent.addView(label(value, 14f, ink))
    }

    private fun field(parent: LinearLayout, hint: String, type: Int) = EditText(this).apply {
        this.hint = hint
        inputType = type
        isSingleLine = true
        textSize = 15f
        setTextColor(ink)
        setHintTextColor(Color.parseColor("#9AA5B1"))
        setPadding(dp(14), dp(13), dp(14), dp(13))
        background = rounded(Color.parseColor("#F7F9FB"), 12f, line)
        parent.addView(this, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })
    }

    private fun primaryButton(parent: LinearLayout, text: String, onClick: (TextView) -> Unit) = label(text, 16f, Color.WHITE, bold = true).apply {
        gravity = Gravity.CENTER
        setPadding(0, dp(15), 0, dp(15))
        background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(tealDark, teal)).apply { cornerRadius = dpf(14) }
        elevation = dpf(3)
        isClickable = true
        isFocusable = true
        setOnClickListener { onClick(this) }
        parent.addView(this, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(14) })
    }

    private fun outlineButton(parent: LinearLayout, text: String, color: Int = tealDark, onClick: () -> Unit) = label(text, 15f, color, bold = true).apply {
        gravity = Gravity.CENTER
        setPadding(0, dp(12), 0, dp(12))
        background = rounded(Color.WHITE, 14f, Color.argb(110, Color.red(color), Color.green(color), Color.blue(color)))
        isClickable = true
        setOnClickListener { onClick() }
        parent.addView(this, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
    }

    /** Numbered setup step: teal tick when done, otherwise a button to fix it. */
    private fun step(parent: LinearLayout, n: Int, done: Boolean, title: String, desc: String, action: String, onClick: () -> Unit) {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(6), 0, dp(6)) }
        val badge = label(if (done) "✓" else "$n", 14f, if (done) Color.WHITE else tealDark, bold = true).apply {
            gravity = Gravity.CENTER
            background = if (done) rounded(teal, 50f) else rounded(Color.WHITE, 50f, teal)
        }
        row.addView(badge, LinearLayout.LayoutParams(dp(30), dp(30)).apply { rightMargin = dp(14); topMargin = dp(2) })
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(label(title, 15f, ink, bold = true))
        col.addView(label(if (done) "Done" else desc, 13f, if (done) green else muted))
        if (!done) primaryButton(col, action) { onClick() }
        row.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        parent.addView(row)
    }

    private fun footer() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(0, dp(10), 0, 0)
        addView(ImageView(this@MainActivity).apply { setImageResource(R.drawable.tf_mark); alpha = 0.85f }, LinearLayout.LayoutParams(dp(34), dp(34)))
        addView(label("ThoughtFlows · No:1 Medical Coding Academy", 12f, muted).apply { gravity = Gravity.CENTER; setPadding(0, dp(6), 0, 0) })
    }
}
