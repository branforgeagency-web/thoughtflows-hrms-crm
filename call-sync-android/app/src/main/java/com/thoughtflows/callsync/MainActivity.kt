package com.thoughtflows.callsync

import android.Manifest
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
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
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
    // Recordings the HR has ticked (file paths) and how far back the list goes
    private val selected = mutableSetOf<String>()
    private var days = 7
    // What the screen shows. Read from the phone in the background: hundreds of files freeze the screen otherwise
    private class Row(val file: File, val done: Boolean, val queued: Boolean, val complete: Boolean, val error: String,
                      val name: String, val phone: String, val arrow: String, val whatsapp: Boolean, val at: Long, val found: CallLogMatcher.Call?)
    private class Screen(val rows: List<Row>, val days: Int, val noFolder: Boolean, val googleDialer: Boolean, val queued: Int, val failed: Int)
    private var screen: Screen? = null
    private var loadNo = 0
    private var loadedAt = 0L
    private var needsReload = false
    private var statusLine: TextView? = null
    private var syncButton: TextView? = null
    // "Add recordings": pick audio files (WhatsApp call recordings, shared files…) from anywhere
    private val pickAudio = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> importPicked(uris) }

    // While the screen is open: keep the "Last activity" line moving, and read the list again when an upload ends
    private val refresher = object : Runnable {
        override fun run() {
            val c = this@MainActivity
            val s = screen
            if (Prefs.token(c) != null && s != null) {
                statusLine?.let { if (it.text.toString() != Prefs.status(c)) it.text = Prefs.status(c) }
                val syncing = Prefs.syncing(c)
                if (syncing != shownSyncing || (!syncing && Prefs.queue(c).size != s.queued)) needsReload = true
                if (s.rows.any { !it.complete } && System.currentTimeMillis() - loadedAt > 30_000) needsReload = true
                // Not while someone types: a redraw takes the focus off the box and closes the keyboard
                if (needsReload && currentFocus !is EditText) reload()
            } else if (Prefs.token(c) == null && shownSignedIn) render() // the server signed this phone out
            ui.postDelayed(this, 2000)
        }
    }
    private var shownSyncing = false
    private var shownSignedIn = false

    /** Read the recordings, call log and queue in the background, then draw. */
    private fun reload() {
        needsReload = false
        if (Prefs.token(this) == null) { render(); return }
        val no = ++loadNo
        val days = days
        loadedAt = System.currentTimeMillis()
        thread {
            val s = load(days)
            runOnUiThread { if (no == loadNo && !isFinishing && !isDestroyed) { screen = s; render() } }
        }
    }

    private fun load(days: Int): Screen {
        val access = SyncWorker.hasFileAccess(this)
        val files = if (access) RecordingScanner.recent(this, days) else emptyList()
        val calls = CallLogMatcher.load(this, days)
        val done = Prefs.doneKeys(this)
        val queue = Prefs.queue(this).toSet()
        val failed = Prefs.failed(this)
        val contacts = Prefs.contacts(this)
        val rows = files.map { f ->
            val typed = contacts[Prefs.keyOf(f)]
            val at = RecordingScanner.callTime(this, f, typed)
            val whatsapp = typed?.whatsapp ?: RecordingScanner.looksWhatsApp(f)
            val found = if (whatsapp) null else CallLogMatcher.match(at, calls) // WhatsApp calls are not in the call log
            val typedPhone = typed?.phone.orEmpty()
            val isDone = Prefs.keyOf(f) in done
            Row(
                file = f, done = isDone, queued = !isDone && f.absolutePath in queue,
                complete = RecordingScanner.isComplete(this, f),
                error = if (isDone) "" else failed[f.absolutePath].orEmpty(),
                name = typed?.name?.takeIf { it.isNotBlank() } ?: found?.name?.takeIf { it.isNotBlank() } ?: RecordingScanner.displayName(f),
                phone = typedPhone.ifBlank { found?.number.orEmpty() },
                arrow = when { found == null || typedPhone.isNotBlank() -> "📞"; found.incoming -> "↙"; else -> "↗" },
                whatsapp = whatsapp, at = at, found = found
            )
        }
        val noFolder = access && RecordingScanner.callFolders(this).isEmpty()
        val fromPhone = files.any { !RecordingScanner.isPicked(this, it) }
        return Screen(rows, days, noFolder, !fromPhone && RecordingScanner.usesGoogleDialer(this), queue.size, rows.count { it.error.isNotBlank() })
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
        reload()
        thread { SyncWorker.start(this) } // calls still waiting from before go up now
        ui.postDelayed(refresher, 2000)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(refresher)
    }

    private fun render() {
        page.removeAllViews()
        statusLine = null
        syncButton = null
        val signedIn = Prefs.token(this) != null
        shownSignedIn = signedIn
        shownSyncing = Prefs.syncing(this)
        header(if (signedIn) "Hi ${firstName()} 👋" else "Send your call recordings to the dashboard")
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
        c.addView(label("Use your ThoughtFlows dashboard email and password. Then pick the call recordings you want to send to the dashboard.", 14f, muted).apply { setPadding(0, dp(4), 0, dp(14)) })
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
                    SyncWorker.stopAuto(this)
                    SyncWorker.start(this)
                    runOnUiThread { screen = null; render(); reload() }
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
    private fun renderStatus(body: LinearLayout) {
        SyncWorker.stopAuto(this) // this build never uploads on its own
        val hasAccess = SyncWorker.hasFileAccess(this)
        val syncing = Prefs.syncing(this)
        val status = Prefs.status(this)
        val list = screen

        // ---- status card ----
        val s = card(body)
        val (pillText, pillColor) = when {
            !hasAccess -> "Needs file access" to amber
            syncing -> "Syncing…" to tealDark
            list == null -> "Checking…" to muted
            list.queued > 0 -> "${list.queued} waiting to upload" to amber
            list.failed > 0 -> "${list.failed} not uploaded" to amber
            list.googleDialer -> "Can't read recordings" to amber
            list.noFolder -> "No recording folder" to amber
            else -> "Ready" to green
        }
        s.addView(pill(pillText, pillColor))
        // Big count on its own line, caption under it (side by side clipped the number)
        s.addView(TextView(this).apply {
            text = "${Prefs.totalSent(this@MainActivity)}"
            textSize = 40f
            setTextColor(navy)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            includeFontPadding = true
            setPadding(0, dp(12), 0, 0)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        s.addView(label("recordings synced from this phone", 13f, muted))
        s.addView(divider())
        statusLine = infoLine(s, "Last activity", status)

        val hasCallLog = CallLogMatcher.hasAccess(this)
        if (!hasAccess || !hasCallLog) {
            val st = card(body)
            st.addView(sectionTitle("Setup"))
            step(st, 1, hasAccess, "File access", "Lets the app list the call recordings on this phone.", "Allow file access") { requestFileAccess() }
            step(st, 2, hasCallLog, "Call log access", "Fills in each student's real number and saved name automatically.", "Allow call log access") {
                requestPermissions(arrayOf(Manifest.permission.READ_CALL_LOG), 3)
            }
        }
        if (hasAccess) {
            renderRecordings(body, list)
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
            setOnCheckedChangeListener { _, v ->
                Prefs.setWifiOnly(this@MainActivity, v)
                thread { SyncWorker.start(this@MainActivity, restart = true) } // calls already waiting follow the new choice
            }
            setPadding(0, dp(6), 0, dp(10))
        }
        p.addView(sw, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        p.addView(divider())
        p.addView(label("Recordings saved in another folder?", 14f, ink, bold = true).apply { setPadding(0, dp(4), 0, dp(8)) })
        val extra = field(p, "e.g. Recordings/MyCalls", InputType.TYPE_CLASS_TEXT).apply { setText(Prefs.extraFolder(this@MainActivity)) }
        outlineButton(p, "Save folder") {
            Prefs.setExtraFolder(this, extra.text.toString())
            Toast.makeText(this, "Folder saved", Toast.LENGTH_SHORT).show()
            reload()
        }

        // ---- account ----
        val a = card(body)
        a.addView(label("Signed in as", 12f, muted))
        a.addView(label(Prefs.name(this).ifBlank { "HR" }, 16f, ink, bold = true).apply { setPadding(0, dp(2), 0, 0) })
        a.addView(label(Prefs.email(this), 13f, muted))
        outlineButton(a, "Sign out", red) {
            Prefs.signOut(this)
            SyncWorker.cancel(this)
            Prefs.clearQueue(this)
            Prefs.setSyncing(this, false)
            screen = null
            selected.clear()
            render()
        }
    }

    /** Recent call recordings with tick-boxes; the HR picks which ones go to the dashboard. */
    private fun renderRecordings(body: LinearLayout, list: Screen?) {
        val c = card(body)
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(label("Recent calls", 17f, ink, bold = true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        head.addView(label("Last $days days", 13f, muted))
        c.addView(head)
        outlineButton(c, "＋ Add recordings (WhatsApp calls / other files)", tealDark) { pickAudio.launch(arrayOf("audio/*", "video/mp4")) }

        if (list == null) {
            c.addView(label("Looking for call recordings…", 14f, muted).apply { setPadding(0, dp(10), 0, 0) })
            return
        }
        val problem = when {
            list.googleDialer -> "This phone uses the Google Phone app. It keeps call recordings to itself, so no other app can read them. Use the phone brand's own dialer if there is one, or add a recording with the button above."
            list.noFolder -> "No call-recording folder found on this phone. Turn on call recording in your Phone app and make one call, or add your folder under Preferences."
            else -> ""
        }
        if (problem.isNotBlank()) c.addView(label("⚠ $problem", 14f, amber).apply { setPadding(0, dp(10), 0, 0) })
        val files = list.rows
        val fresh = files.filter { !it.done && !it.queued && it.complete }
        selected.retainAll(fresh.map { it.file.absolutePath }.toSet())

        if (files.isEmpty()) {
            if (problem.isBlank()) c.addView(label("No call recordings in the last $days days.", 14f, muted).apply { setPadding(0, dp(10), 0, 0) })
        } else {
            val checks = mutableListOf<Pair<String, CheckBox>>()
            // Select all / clear
            val tools = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(8), 0, dp(4)) }
            val selAll = label("Select all new (${fresh.size})", 13f, tealDark, bold = true).apply { setPadding(0, dp(6), dp(18), dp(6)) }
            val clear = label("Clear", 13f, muted, bold = true).apply { setPadding(0, dp(6), 0, dp(6)) }
            tools.addView(selAll); tools.addView(clear)
            c.addView(tools)

            val fmt = SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH)
            files.forEach { row ->
                val f = row.file
                val isDone = row.done
                val canTick = !isDone && !row.queued && row.complete
                val rowView = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(4), dp(10), dp(4), dp(10))
                }
                val cb = CheckBox(this).apply {
                    buttonTintList = ColorStateList.valueOf(tealDark)
                    isChecked = f.absolutePath in selected
                    isEnabled = canTick
                    visibility = if (isDone || row.queued) View.INVISIBLE else View.VISIBLE
                    setOnCheckedChangeListener { _, v ->
                        if (v) selected.add(f.absolutePath) else selected.remove(f.absolutePath)
                        updateSyncButton()
                    }
                }
                rowView.addView(cb)
                val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(6), 0, dp(8), 0) }
                col.addView(label(row.name, 15f, if (isDone) muted else ink, bold = !isDone).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
                if (row.phone.isNotBlank()) col.addView(label("${row.arrow} ${row.phone}", 13f, tealDark, bold = true))
                col.addView(label("${if (row.at > 0) fmt.format(Date(row.at)) else "Call date not known"}  ·  ${sizeText(f.length())}", 12f, muted))
                if (!row.complete) col.addView(label("Still being saved, ready in a minute", 12f, amber))
                if (row.error.isNotBlank()) col.addView(label("Not uploaded: ${row.error}", 12f, red))
                rowView.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                // Right side: "Synced" badge (if sent) + Edit
                val side = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.END }
                if (row.whatsapp) side.addView(pill("WhatsApp", Color.parseColor("#15803D")))
                if (isDone) side.addView(pill("Synced", green))
                if (row.queued) side.addView(pill("Waiting", amber))
                side.addView(label("✏️ Edit", 13f, tealDark, bold = true).apply {
                    setPadding(dp(8), dp(6), dp(2), dp(6))
                    setOnClickListener { editContact(f, isDone, row.found) }
                })
                rowView.addView(side)
                if (canTick) {
                    checks.add(f.absolutePath to cb)
                    rowView.setOnClickListener { if (cb.isEnabled) cb.isChecked = !cb.isChecked }
                }
                c.addView(rowView)
                c.addView(View(this).apply { setBackgroundColor(Color.parseColor("#EEF2F5")) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1))
            }
            selAll.setOnClickListener { checks.forEach { (_, cb) -> cb.isChecked = true } }
            clear.setOnClickListener { checks.forEach { (_, cb) -> cb.isChecked = false } }
        }
        if (days < 30) c.addView(label("Show older calls (30 days)", 13f, tealDark, bold = true).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, dp(2))
            setOnClickListener { days = 30; reload() }
        })

        syncButton = primaryButton(c, "") {
            if (selected.isEmpty()) { Toast.makeText(this, "Tick the calls you want to sync", Toast.LENGTH_SHORT).show(); return@primaryButton }
            val paths = selected.toList()
            selected.clear()
            if (!Prefs.syncing(this)) Prefs.setStatus(this, "${paths.size} waiting — they upload as soon as there is internet${if (Prefs.wifiOnly(this)) " (Wi-Fi)" else ""}")
            thread {
                SyncWorker.syncFiles(this, paths)
                runOnUiThread { reload() }
            }
        }
        updateSyncButton()
    }

    /** Name / number for one call. Before syncing it goes up with the recording; after, it updates the dashboard. */
    private fun editContact(f: File, isDone: Boolean, found: CallLogMatcher.Call? = null) {
        val typed = Prefs.contact(this, f)
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(label("Student name", 12f, muted, bold = true).apply { setPadding(0, 0, 0, dp(4)) })
        val name = field(box, "e.g. Priya R", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS).apply {
            setText(typed?.name?.takeIf { it.isNotBlank() } ?: found?.name?.takeIf { it.isNotBlank() }
                ?: RecordingScanner.displayName(f).takeUnless { n -> n.any { it.isDigit() } }.orEmpty())
        }
        box.addView(label("Phone number", 12f, muted, bold = true).apply { setPadding(0, dp(4), 0, dp(4)) })
        val phone = field(box, "10-digit mobile number", InputType.TYPE_CLASS_PHONE).apply {
            setText(typed?.phone?.takeIf { it.isNotBlank() } ?: found?.number
                ?: RecordingScanner.displayName(f).filter { it.isDigit() }.takeLast(10).takeIf { it.length == 10 }.orEmpty())
        }
        val waSwitch = SwitchCompat(this).apply {
            text = "WhatsApp call"
            textSize = 15f
            setTextColor(ink)
            isChecked = typed?.whatsapp ?: RecordingScanner.looksWhatsApp(f)
            thumbTintList = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(teal, Color.WHITE))
            trackTintList = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(tealSoft, line))
            setPadding(0, dp(4), 0, dp(4))
        }
        box.addView(waSwitch, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val err = label("", 13f, red).apply { visibility = View.GONE }
        box.addView(err)
        val dlg = AlertDialog.Builder(this)
            .setTitle("Student details")
            .setView(box)
            .setPositiveButton("Save", null)
            .setNegativeButton("Cancel", null)
            .apply { if (isDone) setNeutralButton("Send again") { _, _ -> sendAgain(f) } }
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(tealDark)
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(muted)
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val n = name.text.toString().trim()
                val digits = phone.text.toString().filter { it.isDigit() }.let { if (it.length > 10) it.takeLast(10) else it }
                if (n.isBlank() && digits.isBlank()) { err.text = "Enter the name or the phone number."; err.visibility = View.VISIBLE; return@setOnClickListener }
                if (digits.isNotBlank() && digits.length != 10) { err.text = "Phone number should have 10 digits."; err.visibility = View.VISIBLE; return@setOnClickListener }
                Prefs.saveContact(this, f, name = n, phone = digits, whatsapp = waSwitch.isChecked)
                val recId = Prefs.contact(this, f)?.recId.orEmpty()
                dlg.dismiss()
                reload()
                when {
                    !isDone -> Toast.makeText(this, "Saved — it goes with the recording when you sync", Toast.LENGTH_SHORT).show()
                    recId.isBlank() -> Toast.makeText(this, "Saved on this phone. This call was synced earlier — edit it in the dashboard too.", Toast.LENGTH_LONG).show()
                    else -> thread {
                        val msg = try {
                            val r = Api.updateContact(Prefs.apiBase(this), Prefs.token(this) ?: "", recId, n, digits, if (waSwitch.isChecked) "whatsapp" else "phone")
                            r.optJSONObject("lead")?.optString("fullName")?.takeIf { it.isNotBlank() }?.let { "Updated in dashboard — linked to lead $it" } ?: "Updated in dashboard"
                        } catch (e: Exception) { "Saved on phone, but the dashboard update failed: ${e.message}" }
                        runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
                    }
                }
            }
        }
        dlg.show()
    }

    /** For a call marked Synced that is not in the dashboard. The server skips it when it is there already. */
    private fun sendAgain(f: File) {
        thread {
            Prefs.unmarkDone(this, Prefs.keyOf(f))
            SyncWorker.syncFiles(this, listOf(f.absolutePath))
            runOnUiThread { reload() }
        }
    }

    /** Copy picked recordings into the app's folder so they show in the list. */
    private fun importPicked(uris: List<Uri>) {
        if (uris.isEmpty()) return
        AlertDialog.Builder(this)
            .setTitle(if (uris.size == 1) "What kind of call is this?" else "What kind of calls are these?")
            .setPositiveButton("WhatsApp") { _, _ -> copyPicked(uris, true) }
            .setNegativeButton("Phone call") { _, _ -> copyPicked(uris, false) }
            .show()
    }

    private fun copyPicked(uris: List<Uri>, whatsapp: Boolean) {
        Toast.makeText(this, "Adding ${uris.size} recording(s)…", Toast.LENGTH_SHORT).show()
        thread {
            val dir = RecordingScanner.pickedDir(this) ?: filesDir
            var added = 0
            for (uri in uris) {
                val tmp = File(cacheDir, "picked.tmp")
                try {
                    var name = ""
                    var at = 0L // when the file was saved, if the phone says
                    contentResolver.query(uri, null, null, null, null)?.use { cur ->
                        if (cur.moveToFirst()) {
                            cur.getColumnIndex(OpenableColumns.DISPLAY_NAME).let { if (it >= 0) name = cur.getString(it).orEmpty() }
                            cur.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED).let { if (it >= 0) at = cur.getLong(it) }
                        }
                    }
                    if (at > System.currentTimeMillis()) at = 0L
                    name = name.replace(Regex("[\\\\/:*?\"<>|\n\r]"), "_").ifBlank { "recording-${System.currentTimeMillis()}" }
                    if (name.substringAfterLast('.', "").lowercase() !in RecordingScanner.AUDIO_EXTS) {
                        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(contentResolver.getType(uri))
                        name += "." + (ext?.takeIf { it in RecordingScanner.AUDIO_EXTS } ?: "m4a")
                    }
                    contentResolver.openInputStream(uri)?.use { input -> tmp.outputStream().use { input.copyTo(it) } } ?: continue
                    if (tmp.length() == 0L) continue
                    var dest = File(dir, name)
                    var i = 1
                    // Same name and size = the same file added twice
                    while (dest.exists() && dest.length() != tmp.length()) dest = File(dir, name.substringBeforeLast('.') + " ($i)." + name.substringAfterLast('.')).also { i++ }
                    if (!dest.exists()) tmp.copyTo(dest)
                    dest.setLastModified(System.currentTimeMillis()) // the list shows it as new
                    Prefs.saveContact(this, dest, whatsapp = whatsapp, at = at)
                    added++
                } catch (_: Exception) {
                } finally { tmp.delete() }
            }
            runOnUiThread {
                Toast.makeText(this, if (added > 0) "Added $added — tick and sync. Tap ✏️ Edit to set the student's name / number." else "Could not add those files", Toast.LENGTH_LONG).show()
                reload()
            }
        }
    }

    private fun updateSyncButton() {
        val b = syncButton ?: return
        b.text = when {
            selected.isEmpty() -> "Select calls to sync"
            else -> "Sync selected (${selected.size})"
        }
        b.alpha = if (selected.isEmpty()) 0.55f else 1f
    }

    private fun sizeText(bytes: Long) = if (bytes >= 1024 * 1024) String.format(Locale.ENGLISH, "%.1f MB", bytes / 1048576.0) else "${bytes / 1024} KB"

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
        reload()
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

    private fun infoLine(parent: LinearLayout, key: String, value: String): TextView {
        parent.addView(label(key.uppercase(), 11f, muted, bold = true).apply { letterSpacing = 0.06f; setPadding(0, dp(8), 0, dp(2)) })
        return label(value, 14f, ink).also { parent.addView(it) }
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
