package com.mercusuar.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.presagetech.smartspectra.CameraSelection
import com.presagetech.smartspectra.ProcessingStatus
import com.presagetech.smartspectra.SmartSpectraConfig
import com.presagetech.smartspectra.SmartSpectraSdk
import com.presagetech.smartspectra.ValidationCode
import com.presagetech.smartspectra.proto.MetricTypesProto.MetricType
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

/**
 * Mercusuar on Android.
 *
 * The SmartSpectra SDK runs on this phone and talks to Presage directly.
 * The player types their own API key here; it is stored only in this app's
 * private preferences on the phone and is never bundled, logged, or sent
 * anywhere except to Presage by the SDK itself for key validation.
 * Camera frames are processed on device by the SDK. Telemetry is off.
 * The Babylon.js game in the WebView receives only the small signal snapshot
 * (breathing rate, pulse rate, blinking, talking), never frames or the key.
 */
class MainActivity : ComponentActivity() {

    private companion object {
        const val PREFS = "mercusuar_private"
        const val PREF_KEY = "smartspectra_api_key"
        const val PREF_TUTORIAL_SEEN = "tutorial_seen_v3"
        const val GAME_URL =
            "https://appassets.androidplatform.net/assets/game/index.html"

        val PANEL = 0xD90A1626.toInt()
        val CARD = 0xF20D1D33.toInt()
        val TEXT = Color.WHITE
        val MUTED = 0xFF9DB8DD.toInt()
        val TEAL = 0xFF4FCCC4.toInt()
        val AMBER = 0xFFFBBF24.toInt()
        val CORAL = 0xFFFF8A7A.toInt()
    }

    private val sdk by lazy { SmartSpectraSdk.shared }
    private val prefs by lazy { getSharedPreferences(PREFS, Context.MODE_PRIVATE) }

    private lateinit var webView: WebView
    private var pageReady = false

    private lateinit var statusLabel: TextView
    private lateinit var loadingBar: ProgressBar
    private lateinit var validationLabel: TextView
    private lateinit var previewWrap: FrameLayout
    private lateinit var bottomPanel: LinearLayout
    private lateinit var signalPanel: LinearLayout
    private lateinit var tutorialOverlay: FrameLayout
    private lateinit var restartButton: Button
    private lateinit var setupCard: ScrollView
    private lateinit var consentBox: CheckBox
    private lateinit var keyInput: EditText
    private lateinit var startButton: Button
    private lateinit var forgetButton: Button
    private lateinit var setupError: TextView
    private lateinit var savedNote: TextView

    private lateinit var signalChip: TextView
    private lateinit var signalDetail: LinearLayout
    private lateinit var previewToggle: Button
    private lateinit var soundButton: Button
    private var signalExpanded = false
    private var soundOn = true

    private lateinit var breathingValue: TextView
    private lateinit var pulseValue: TextView
    private lateinit var blinkValue: TextView
    private lateinit var talkingValue: TextView

    // Last real SDK values. Null until the SDK actually produces them;
    // the UI shows an em dash instead of inventing a number.
    private var lastBreathing: Float? = null
    private var lastPulse: Float? = null
    private var lastBlinking: Boolean? = null
    private var lastTalking: Boolean? = null
    private var blinkCount = 0
    private var lastInjectMs = 0L
    private var sessionActive = false

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            startSdk()
        } else {
            showSetupError(
                "Izin kamera ditolak, jadi SDK tidak bisa mengukur apa pun. " +
                    "Izinkan kamera lalu tekan Mulai lagi.",
            )
            showSetup()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        bindSdk()
        loadSavedKey()
        updateStartEnabled()
        setStatus("Diam")
        validationLabel.text =
            "Langkah 1: tempel kunci. Langkah 2: centang persetujuan. " +
                "Langkah 3: tekan tombol hijau Mulai kamera."
        if (!prefs.getBoolean(PREF_TUTORIAL_SEEN, false)) showTutorial()
    }

    override fun onPause() {
        super.onPause()
        // Leaving the app ends the measurement session and revokes consent;
        // the next shift needs a fresh tick. Rendering pauses too.
        if (sessionActive) stopSessionToSetup()
        evalJs("window.MercusuarNative && MercusuarNative.setPaused(true)")
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        evalJs("window.MercusuarNative && MercusuarNative.setPaused(false)")
    }

    override fun onDestroy() {
        if (sessionActive) {
            lifecycleScope.launch { runCatching { sdk.stop() } }
        }
        webView.destroy()
        super.onDestroy()
    }

    /* ---------------- SDK wiring ---------------- */

    private fun bindSdk() {
        sdk.processingStatus.observe(this) { status -> onProcessingStatus(status) }
        sdk.validationStatus.observe(this) { status ->
            val code = status?.code
            val hint = status?.hint?.trim().orEmpty()
            validationLabel.text = when {
                code == null -> "Panduan: —"
                hint.isNotEmpty() -> "${guidanceFor(code)} ($hint)"
                else -> guidanceFor(code)
            }
        }
        sdk.error.observe(this) { error ->
            if (error != null) {
                val message = error.message?.takeIf { it.isNotBlank() }
                    ?: "Error SmartSpectra (${error.code})"
                setStatus("Error")
                showSetupError(
                    "$message\n\nKalau ini error autentikasi, cek kuncinya tersalin " +
                        "lengkap dari physiology.presagetech.com dan akunnya punya " +
                        "akses SmartSpectra. Lalu tekan Mulai lagi untuk mencoba ulang.",
                )
            }
        }
        sdk.metrics.observe(this) { metrics ->
            if (metrics == null) return@observe
            if (metrics.hasBreathing() && metrics.breathing.rateCount > 0) {
                val rate = metrics.breathing.rateList.last().value
                if (rate > 0f) lastBreathing = rate
            }
            if (metrics.hasCardio()) {
                val pulse = metrics.cardio.pulseRateList
                    .lastOrNull { it.timestamp > 0 }?.value
                if (pulse != null && pulse > 0f) lastPulse = pulse
            }
            if (metrics.hasFace()) {
                metrics.face.blinkingList.lastOrNull()?.let { sample ->
                    if (sample.detected && lastBlinking != true) blinkCount += 1
                    lastBlinking = sample.detected
                }
                metrics.face.talkingList.lastOrNull()?.let { sample ->
                    lastTalking = sample.detected
                }
            }
            updateReadouts()
            injectSnapshot()
        }
    }

    private fun guidanceFor(code: ValidationCode): String = when (code) {
        ValidationCode.NO_FACE_FOUND -> "Wajah tidak ditemukan. Hadapkan wajah ke kamera depan."
        ValidationCode.FACE_TOO_CLOSE -> "Terlalu dekat. Jauhkan HP sedikit."
        ValidationCode.FACE_TOO_FAR -> "Terlalu jauh. Dekatkan HP sedikit."
        ValidationCode.FACE_NOT_CENTERED -> "Tengahkan wajahmu di pratinjau kamera."
        ValidationCode.FACE_NOT_FORWARD -> "Lihat ke arah kamera."
        ValidationCode.FACE_TOO_HIGH -> "Wajah terlalu tinggi. Turunkan HP atau duduk lebih rendah."
        ValidationCode.FACE_TOO_LOW -> "Wajah terlalu rendah. Naikkan HP sedikit."
        ValidationCode.FACE_SIZE_OUT_OF_RANGE -> "Atur jarakmu dari HP."
        ValidationCode.CHEST_NOT_VISIBLE ->
            "Tunjukkan wajah dan dada atas. Sandarkan HP lalu duduk agak mundur."
        ValidationCode.EXCESSIVE_MOTION -> "Terlalu banyak gerakan. Diam sebentar beberapa detik."
        ValidationCode.TOO_DARK -> "Terlalu gelap. Hadap jendela atau lampu."
        ValidationCode.TOO_BRIGHT -> "Terlalu terang. Hindari cahaya kuat di belakangmu."
        ValidationCode.CAMERA_TUNING -> "Kamera sedang menyesuaikan. Diam sebentar."
        ValidationCode.FRAME_RATE_TOO_LOW -> "Frame kamera terlalu lambat. Tutup aplikasi kamera lain."
        ValidationCode.MULTIPLE_FACES_FOUND -> "Ada lebih dari satu wajah. Cuma penjaga mercusuar yang boleh masuk frame."
        else -> "Panduan: ${code.name.replace('_', ' ').lowercase()}"
    }

    private fun onProcessingStatus(status: ProcessingStatus?) {
        when (status) {
            ProcessingStatus.IDLE -> {
                sessionActive = false
                setStatus("Diam")
                loadingBar.visibility = View.GONE
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            ProcessingStatus.STARTING -> {
                sessionActive = true
                setStatus("Menyiapkan")
                loadingBar.visibility = View.VISIBLE
            }
            ProcessingStatus.RUNNING -> {
                sessionActive = true
                setStatus("Berjalan")
                loadingBar.visibility = View.GONE
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (lastBreathing == null) {
                    validationLabel.text =
                        "Kamera jalan. Sekarang duduk mundur, wajah dan dada " +
                            "atas terlihat di pratinjau kanan atas, cahaya cukup. " +
                            "Tunggu beberapa detik sampai angka Napas muncul, " +
                            "baru kapal mulai menyeberang."
                }
            }
            ProcessingStatus.STOPPING -> setStatus("Berhenti")
            ProcessingStatus.ERROR -> {
                sessionActive = false
                setStatus("Error")
                loadingBar.visibility = View.GONE
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                showSetup()
            }
            null -> Unit
        }
    }

    private fun startFromSetup() {
        val key = keyInput.text.toString().trim()
        if (!consentBox.isChecked) {
            showSetupError("Centang kotak persetujuan dulu. Kamera tetap mati sebelum itu.")
            return
        }
        if (key.isEmpty()) {
            showSetupError("Tempel kunci API SmartSpectra kamu dulu. Kuncinya tetap di HP ini.")
            return
        }
        // Private app storage on this phone only, so repeat demo takes do
        // not need re-pasting. "Forget saved key" wipes it.
        prefs.edit().putString(PREF_KEY, key).apply()
        savedNote.text = "Kunci tersimpan di penyimpanan pribadi aplikasi ini, hanya di HP ini."
        forgetButton.visibility = View.VISIBLE
        setupError.visibility = View.GONE

        sdk.config.apiKey = key
        sdk.config.enableTelemetry = false
        sdk.config.imageOutputEnabled = false
        sdk.config.requestedMetrics =
            SmartSpectraConfig.breathingMetrics +
                SmartSpectraConfig.cardioMetrics +
                listOf(MetricType.BLINKING, MetricType.TALKING, MetricType.EXPRESSIONS)
        sdk.useCamera(CameraSelection.Front)
        // Audio starts from this Start tap only (autoplay policy); if the
        // WebView still holds it suspended, the first lamp/sea tap resumes.
        evalJs("window.MercusuarNative && MercusuarNative.audioStart()")

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            return
        }
        startSdk()
    }

    private fun startSdk() {
        resetSignals()
        setupCard.visibility = View.GONE
        previewWrap.visibility = View.VISIBLE
        previewToggle.visibility = View.GONE
        signalPanel.visibility = View.VISIBLE
        bottomPanel.visibility = View.VISIBLE
        restartButton.visibility = View.VISIBLE
        setStatus("Menyiapkan")
        loadingBar.visibility = View.VISIBLE
        validationLabel.text =
            "Menyiapkan SmartSpectra. SDK sedang memvalidasi kuncimu ke Presage, tunggu sebentar."
        lifecycleScope.launch {
            runCatching { sdk.start() }
                .onFailure { error ->
                    setStatus("Error")
                    loadingBar.visibility = View.GONE
                    showSetupError(
                        "SmartSpectra gagal mulai: ${error.message ?: "error tidak dikenal"}\n\n" +
                            "Cek kuncinya dan koneksi internet HP, lalu tekan Mulai lagi.",
                    )
                    showSetup()
                }
        }
    }

    private fun stopSessionToSetup() {
        sessionActive = false
        lifecycleScope.launch { runCatching { sdk.stop() } }
        evalJs("window.MercusuarNative && MercusuarNative.audioStop()")
        resetSignals()
        evalJs("window.MercusuarNative && MercusuarNative.reset()")
        showSetup()
    }

    private fun showSetup() {
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        loadingBar.visibility = View.GONE
        setupCard.visibility = View.VISIBLE
        previewWrap.visibility = View.GONE
        previewToggle.visibility = View.GONE
        signalPanel.visibility = View.GONE
        bottomPanel.visibility = View.GONE
        restartButton.visibility = View.GONE
        consentBox.isChecked = false
        updateStartEnabled()
        if (sdk.processingStatus.value != ProcessingStatus.ERROR) setStatus("Diam")
    }

    private fun resetSignals() {
        lastBreathing = null
        lastPulse = null
        lastBlinking = null
        lastTalking = null
        blinkCount = 0
        updateReadouts()
    }

    private fun injectSnapshot() {
        val now = System.currentTimeMillis()
        if (now - lastInjectMs < 100) return // about 10 Hz into the game
        lastInjectMs = now
        fun num(value: Float?): String = value?.toString() ?: "null"
        fun bool(value: Boolean?): String = value?.toString() ?: "null"
        evalJs(
            "window.MercusuarNative && MercusuarNative.onSignal({" +
                "\"breathingRate\":${num(lastBreathing)}," +
                "\"pulseRate\":${num(lastPulse)}," +
                "\"blinking\":${bool(lastBlinking)}," +
                "\"talking\":${bool(lastTalking)}})",
        )
    }

    private fun evalJs(script: String) {
        if (pageReady) webView.evaluateJavascript(script, null)
    }

    /* ---------------- UI ---------------- */

    private fun buildUi() {
        // Column layout, not a full-screen frame with floating panels:
        // the WebView takes the leftover height (weight 1) and the bottom
        // control bar is a real layout child, so it can never be pushed
        // off-screen or under the gesture/navigation bar. Window insets
        // pad the root for status bar (top) and nav bar (bottom). This
        // fixes v1, where the bottom panel was drawn to the physical
        // screen edge and its buttons were cut off / unpressable on
        // gesture-nav phones.
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xFF050B16.toInt())
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        // Top status bar: title, small Cara main + Ulang buttons, status,
        // one guidance line that always says what to do next.
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = panelDrawable()
            setPadding(dp(12), dp(6), dp(12), dp(6))
            elevation = dp(8).toFloat()
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        // v3 slim top row: title never wraps, status is a small chip,
        // buttons compact. v2 wrapped "Mercusu ar" over two lines.
        titleRow.addView(
            text("Mercusuar", 16.5f, TEXT, bold = true).apply {
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            },
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        statusLabel = text("Diam", 12f, TEAL, bold = true).apply {
            setSingleLine(true)
            background = GradientDrawable().apply {
                setColor(0xFF0E2A3A.toInt())
                setStroke(dp(1), TEAL)
                cornerRadius = dp(999).toFloat()
            }
            setPadding(dp(8), dp(3), dp(8), dp(3))
        }
        titleRow.addView(
            statusLabel,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { marginEnd = dp(6) },
        )
        val howToButton = smallTopButton("Cara main") { showTutorial() }
        titleRow.addView(
            howToButton,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(44),
            ).apply { marginEnd = dp(6) },
        )
        restartButton = smallTopButton("Ulang") {
            evalJs("window.MercusuarNative && MercusuarNative.restart()")
        }.apply { visibility = View.GONE }
        titleRow.addView(
            restartButton,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(44),
            ).apply { marginEnd = dp(6) },
        )
        soundButton = smallTopButton("Suara on") {
            soundOn = !soundOn
            soundButton.text = if (soundOn) "Suara on" else "Suara off"
            evalJs(
                "window.MercusuarNative && MercusuarNative.setAudioMuted(${!soundOn})",
            )
            if (soundOn) {
                evalJs("window.MercusuarNative && MercusuarNative.audioStart()")
            }
        }
        titleRow.addView(
            soundButton,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(44),
            ),
        )
        topBar.addView(titleRow)
        loadingBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = true
            visibility = View.GONE
            setPadding(0, dp(2), 0, 0)
        }
        topBar.addView(loadingBar)
        validationLabel = text("", 12.5f, 0xFFD7E6FA.toInt()).apply {
            setPadding(0, dp(3), 0, 0)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        topBar.addView(validationLabel)
        root.addView(
            topBar,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )

        // Game area: WebView fills leftover space; overlays live inside it.
        val gameArea = FrameLayout(this)
        webView = WebView(this).apply {
            setBackgroundColor(0xFF050B16.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false
            val assetLoader = WebViewAssetLoader.Builder()
                .setDomain("appassets.androidplatform.net")
                .addPathHandler(
                    "/assets/",
                    WebViewAssetLoader.AssetsPathHandler(this@MainActivity),
                )
                .build()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? =
                    assetLoader.shouldInterceptRequest(request.url)
                        ?: super.shouldInterceptRequest(view, request)

                override fun onPageFinished(view: WebView, url: String) {
                    pageReady = true
                }
            }
            loadUrl(GAME_URL)
        }
        gameArea.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        // v3 signal readouts: ONE slim chip row by default so the scene
        // and boats stay visible; tap the chip to expand the detailed
        // 2x2 panel (still captioned as readings, not buttons).
        signalPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            elevation = dp(6).toFloat()
            visibility = View.GONE
        }
        signalChip = text("Napas — · Denyut — · Kedip — · Bicara —  ▾", 13f, TEXT, bold = true).apply {
            setSingleLine(true)
            ellipsize = TextUtils.TruncateAt.END
            background = GradientDrawable().apply {
                setColor(0xCC0A1626.toInt())
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(999).toFloat()
            }
            setPadding(dp(12), dp(7), dp(12), dp(7))
            contentDescription = "Bacaan sinyal tubuh. Ketuk untuk detail."
            setOnClickListener {
                signalExpanded = !signalExpanded
                signalDetail.visibility = if (signalExpanded) View.VISIBLE else View.GONE
                updateReadouts()
            }
        }
        signalPanel.addView(
            signalChip,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )
        signalDetail = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(0xCC0A1626.toInt())
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(14).toFloat()
            }
            setPadding(dp(10), dp(7), dp(10), dp(7))
            visibility = View.GONE
        }
        signalDetail.addView(
            text("SINYAL TUBUHMU · bukan tombol", 9.5f, MUTED, bold = true),
        )
        val signalGridTop = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(4), 0, 0)
        }
        breathingValue = readoutCard(signalGridTop, "Napas", "Breathing", TEAL, true)
        pulseValue = readoutCard(signalGridTop, "Denyut", "Pulse", CORAL, false)
        signalDetail.addView(signalGridTop)
        val signalGridBottom = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(6), 0, 0)
        }
        blinkValue = readoutCard(signalGridBottom, "Kedip", "Blink", AMBER, true)
        talkingValue = readoutCard(signalGridBottom, "Bicara", "Talking", MUTED, false)
        signalDetail.addView(signalGridBottom)
        signalPanel.addView(
            signalDetail,
            LinearLayout.LayoutParams(dp(196), ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(6) },
        )
        gameArea.addView(
            signalPanel,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.START,
            ).apply {
                topMargin = dp(8)
                marginStart = dp(8)
            },
        )

        // Camera preview, picture-in-picture corner. Visible only in session.
        val previewView = PreviewView(this).apply {
            contentDescription = "Pratinjau kameramu"
            setBackgroundColor(Color.BLACK)
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
        sdk.config.previewSurfaceProvider = previewView.surfaceProvider
        previewWrap = FrameLayout(this).apply {
            background = GradientDrawable().apply {
                setColor(Color.BLACK)
                setStroke(dp(2), TEAL)
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(2), dp(2), dp(2), dp(2))
            elevation = dp(6).toFloat()
            visibility = View.GONE
            contentDescription = "Pratinjau kamera. Ketuk untuk menyembunyikan."
            setOnClickListener {
                visibility = View.GONE
                previewToggle.visibility = View.VISIBLE
            }
            addView(
                previewView,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        // v3: smaller preview (72dp wide), tap to hide, "Kamera" chip to
        // bring it back. Visible by default for demo proof.
        gameArea.addView(
            previewWrap,
            FrameLayout.LayoutParams(dp(72), dp(96), Gravity.TOP or Gravity.END).apply {
                topMargin = dp(8)
                marginEnd = dp(8)
            },
        )
        previewToggle = smallTopButton("Kamera") {
            previewWrap.visibility = View.VISIBLE
            previewToggle.visibility = View.GONE
        }.apply { visibility = View.GONE }
        gameArea.addView(
            previewToggle,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(40),
                Gravity.TOP or Gravity.END,
            ).apply {
                topMargin = dp(8)
                marginEnd = dp(8)
            },
        )

        setupCard = buildSetupCard()
        gameArea.addView(
            setupCard,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ).apply {
                marginStart = dp(14)
                marginEnd = dp(14)
                topMargin = dp(10)
                bottomMargin = dp(10)
            },
        )

        tutorialOverlay = buildTutorialOverlay()
        gameArea.addView(
            tutorialOverlay,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        root.addView(
            gameArea,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f,
            ),
        )

        // Bottom controls: ONE big primary action + Berhenti. A real
        // layout child above the nav-bar inset padding, so always fully
        // visible and pressable. Caption explains the primary button.
        bottomPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = panelDrawable()
            setPadding(dp(12), dp(10), dp(12), dp(12))
            elevation = dp(10).toFloat()
            visibility = View.GONE
        }
        val buttonRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        val flashButton = Button(this).apply {
            text = "Nyalakan lampu"
            setAllCaps(false)
            textSize = 17f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFF2A1A00.toInt())
            background = GradientDrawable().apply {
                setColor(AMBER)
                cornerRadius = dp(14).toFloat()
            }
            elevation = dp(4).toFloat()
            setOnClickListener {
                evalJs("window.MercusuarNative && MercusuarNative.flash()")
            }
        }
        val stopButton = Button(this).apply {
            text = "Berhenti"
            setAllCaps(false)
            textSize = 15f
            setTextColor(TEXT)
            background = GradientDrawable().apply {
                setColor(0xFF17365A.toInt())
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(14).toFloat()
            }
            setOnClickListener { stopSessionToSetup() }
        }
        buttonRow.addView(
            flashButton,
            LinearLayout.LayoutParams(0, dp(64), 2f).apply { marginEnd = dp(10) },
        )
        buttonRow.addView(
            stopButton,
            LinearLayout.LayoutParams(0, dp(64), 1f),
        )
        bottomPanel.addView(buttonRow)
        root.addView(
            bottomPanel,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ),
        )

        setContentView(root)
        ViewCompat.requestApplyInsets(root)
        updateReadouts()
    }

    private fun smallTopButton(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        setAllCaps(false)
        textSize = 12f
        setTextColor(TEXT)
        minWidth = 0
        minimumWidth = 0
        setSingleLine(true)
        setPadding(dp(8), 0, dp(8), 0)
        background = GradientDrawable().apply {
            setColor(0xFF17365A.toInt())
            setStroke(dp(1), 0xFF2A4A73.toInt())
            cornerRadius = dp(10).toFloat()
        }
        setOnClickListener { onClick() }
    }

    /* ---------------- Cara main tutorial ---------------- */

    private fun showTutorial() {
        tutorialOverlay.visibility = View.VISIBLE
        tutorialOverlay.bringToFront()
    }

    private fun hideTutorial() {
        tutorialOverlay.visibility = View.GONE
        prefs.edit().putBoolean(PREF_TUTORIAL_SEEN, true).apply()
    }

    private fun buildTutorialOverlay(): FrameLayout {
        val overlay = FrameLayout(this).apply {
            setBackgroundColor(0xD9040A14.toInt())
            isClickable = true
            isFocusable = true
            elevation = dp(20).toFloat()
            visibility = View.GONE
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(CARD)
                setStroke(dp(1), TEAL)
                cornerRadius = dp(18).toFloat()
            }
            setPadding(dp(20), dp(18), dp(20), dp(18))
        }
        card.addView(text("Cara main Mercusuar", 22f, TEXT, bold = true))
        card.addView(
            text(
                "Kamu penjaga mercusuar. Kapal menyeberang laut berkabut " +
                    "menuju karang. Tugasmu menyalakan lampu tepat waktu " +
                    "supaya kapal pulang selamat. Shift berlangsung 90 detik.",
                14.5f, 0xFFD7E6FA.toInt(),
            ).apply { setPadding(0, dp(8), 0, dp(4)) },
        )
        val steps = listOf(
            "1. Sandarkan HP, duduk agak mundur. Wajah dan dada atas " +
                "harus terlihat kamera, cahaya cukup terang.",
            "2. Napas pelan dan teratur membuat kabut menipis. " +
                "Napas cepat membuat kabut tebal, kapal sulit terlihat.",
            "3. Saat kapal masuk zona sorot kuning, KEDIPKAN mata untuk " +
                "menyalakan lampu dan menyelamatkan kapal. Klakson kapal " +
                "berbunyi saat kapal masuk zona. Susah kedip tepat waktu? " +
                "Tekan tombol kuning besar \"Nyalakan lampu\" di bawah, " +
                "atau ketuk lautnya.",
            "4. Bicara menghentikan kapal baru datang. Denyut jantungmu " +
                "mengatur ombak: makin kencang, laut makin kasar.",
            "5. Zoom: cubit layar dengan dua jari untuk memperbesar atau " +
                "memperkecil tampilan kapal, tombol + dan − di kanan " +
                "bawah juga bisa. Ketuk dua kali layar untuk kembali ke " +
                "tampilan awal.",
            "6. Cuaca berubah-ubah selama shift: cerah, berkabut, hujan, " +
                "badai, petir, salju, sampai tornado air di kejauhan. " +
                "Cuaca berat membuat kapal lebih cepat dan ombak lebih " +
                "besar, tapi poinnya berlipat (badai dan petir x2, " +
                "tornado air x3). Suara ombak, angin, hujan, klakson, dan " +
                "guntur mengikuti cuaca. Tombol \"Suara on/off\" di atas " +
                "untuk mematikan atau menyalakan suara.",
        )
        for (step in steps) {
            card.addView(
                text(step, 15f, TEXT).apply { setPadding(0, dp(10), 0, 0) },
            )
        }
        card.addView(
            text(
                "Sensornya apa? Cuma kamera depan HP, tanpa alat tambahan. " +
                    "Denyut diukur dari perubahan warna wajah yang sangat " +
                    "kecil mengikuti aliran darah. Napas diukur dari " +
                    "gerakan dada naik-turun. Kedip dari kelopak mata, " +
                    "bicara dari gerakan mulut. Kalau cahaya kurang, posisi " +
                    "wajah atau dada tidak pas, atau kamu banyak bergerak, " +
                    "angka bisa kosong atau kurang akurat. Ikuti panduan " +
                    "di atas layar, itu normal. Ini game, bukan alat medis.",
                13.5f, 0xFFD7E6FA.toInt(),
            ).apply { setPadding(0, dp(14), 0, 0) },
        )
        card.addView(
            text(
                "Baris kecil \"Napas · Denyut · Kedip · Bicara\" di kiri " +
                    "atas itu bacaan sinyal tubuhmu, bukan tombol. Ketuk " +
                    "baris itu untuk melihat detailnya. Pratinjau kamera " +
                    "kecil di kanan atas bisa diketuk untuk disembunyikan. " +
                    "Tombol besarnya cuma dua di bawah: Nyalakan lampu dan " +
                    "Berhenti. Tombol Ulang di atas untuk shift baru.",
                13.5f, MUTED,
            ).apply { setPadding(0, dp(12), 0, 0) },
        )
        val understandButton = Button(this).apply {
            text = "Paham, lanjut"
            setAllCaps(false)
            textSize = 16f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFF04211D.toInt())
            background = GradientDrawable().apply {
                setColor(TEAL)
                cornerRadius = dp(12).toFloat()
            }
            setOnClickListener { hideTutorial() }
        }
        card.addView(
            understandButton,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(58),
            ).apply { topMargin = dp(18) },
        )
        val scroll = ScrollView(this).apply {
            isFillViewport = false
            addView(card)
        }
        overlay.addView(
            scroll,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER,
            ).apply {
                marginStart = dp(16)
                marginEnd = dp(16)
                topMargin = dp(12)
                bottomMargin = dp(12)
            },
        )
        return overlay
    }

    private fun buildSetupCard(): ScrollView {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(CARD)
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(18).toFloat()
            }
            setPadding(dp(18), dp(16), dp(18), dp(16))
        }
        card.addView(text("Sebelum kamera dibuka", 20f, TEXT, bold = true))
        card.addView(
            text(
                "Cara main singkat: napas pelan menipiskan kabut, kedip " +
                    "menyalakan lampu saat kapal di zona kuning, bicara " +
                    "menghentikan kapal baru. Panduan lengkap: tombol " +
                    "\"Cara main\" di atas.",
                13.5f, TEAL,
            ).apply { setPadding(0, dp(8), 0, 0) },
        )
        card.addView(
            text(
                "• Kamera baru menyala setelah kamu centang persetujuan dan tekan Mulai.\n" +
                    "• SDK Presage SmartSpectra mengukur napas, denyut, kedip, dan " +
                    "bicara di HP ini. Gambar kamera diproses di HP dan tidak " +
                    "disimpan atau direkam aplikasi ini.\n" +
                    "• Kunci API kamu tetap di HP ini, di penyimpanan pribadi " +
                    "aplikasi. Kunci hanya dikirim ke Presage oleh SDK untuk " +
                    "validasi. Kunci tidak pernah ditunjukkan ke halaman game.\n" +
                    "• Telemetri SDK dimatikan.\n" +
                    "• Tombol Berhenti mengakhiri sesi, membersihkan angka, dan " +
                    "mencabut persetujuan. Shift berikutnya harus centang lagi.\n" +
                    "• Ini game kebugaran, bukan alat medis. Tidak mendiagnosis " +
                    "atau mengobati apa pun.",
                13.5f, 0xFFD7E6FA.toInt(),
            ).apply { setPadding(0, dp(10), 0, dp(6)) },
        )
        consentBox = CheckBox(this).apply {
            text = "Saya paham dan setuju menyalakan kamera untuk sesi game ini."
            setTextColor(TEXT)
            textSize = 14f
            setOnCheckedChangeListener { _, _ -> updateStartEnabled() }
        }
        card.addView(consentBox)

        card.addView(
            text("Kunci API SmartSpectra kamu", 13.5f, MUTED, bold = true)
                .apply { setPadding(0, dp(12), 0, dp(4)) },
        )
        keyInput = EditText(this).apply {
            hint = "Tempel kunci dari physiology.presagetech.com"
            setHintTextColor(0xFF6E87A8.toInt())
            setTextColor(TEXT)
            textSize = 14f
            inputType = InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_VARIATION_PASSWORD or
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            isSingleLine = true
            background = GradientDrawable().apply {
                setColor(0xFF081426.toInt())
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(10).toFloat()
            }
            setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
                override fun afterTextChanged(s: Editable?) = updateStartEnabled()
            })
        }
        val keyRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        keyRow.addView(
            keyInput,
            LinearLayout.LayoutParams(0, dp(52), 1f).apply { marginEnd = dp(8) },
        )
        val showKeyButton = Button(this).apply {
            text = "Lihat"
            setAllCaps(false)
            setTextColor(TEXT)
            background = GradientDrawable().apply {
                setColor(0xFF17365A.toInt())
                setStroke(dp(1), 0xFF2A4A73.toInt())
                cornerRadius = dp(10).toFloat()
            }
            setOnClickListener {
                val hidden = keyInput.inputType and
                    InputType.TYPE_TEXT_VARIATION_PASSWORD != 0
                keyInput.inputType = if (hidden) {
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                } else {
                    InputType.TYPE_CLASS_TEXT or
                        InputType.TYPE_TEXT_VARIATION_PASSWORD or
                        InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                }
                text = if (hidden) "Sembunyi" else "Lihat"
                keyInput.setSelection(keyInput.text.length)
            }
        }
        keyRow.addView(showKeyButton, LinearLayout.LayoutParams(dp(92), dp(52)))
        card.addView(keyRow)
        savedNote = text("", 12f, MUTED).apply { setPadding(0, dp(6), 0, 0) }
        card.addView(savedNote)

        setupError = text("", 13f, CORAL).apply {
            setPadding(0, dp(10), 0, 0)
            visibility = View.GONE
        }
        card.addView(setupError)

        startButton = Button(this).apply {
            text = "Mulai kamera"
            setAllCaps(false)
            textSize = 15f
            setTextColor(0xFF04211D.toInt())
            background = GradientDrawable().apply {
                setColor(TEAL)
                cornerRadius = dp(12).toFloat()
            }
            setOnClickListener { startFromSetup() }
        }
        card.addView(
            startButton,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(58),
            ).apply { topMargin = dp(14) },
        )
        forgetButton = Button(this).apply {
            text = "Hapus kunci tersimpan"
            setAllCaps(false)
            setTextColor(MUTED)
            setBackgroundColor(Color.TRANSPARENT)
            visibility = View.GONE
            setOnClickListener {
                prefs.edit().remove(PREF_KEY).apply()
                keyInput.setText("")
                savedNote.text = "Kunci tersimpan sudah dihapus dari HP ini."
                visibility = View.GONE
                updateStartEnabled()
            }
        }
        card.addView(forgetButton)

        return ScrollView(this).apply {
            isFillViewport = false
            addView(card)
        }
    }

    private fun loadSavedKey() {
        val saved = prefs.getString(PREF_KEY, null)
        if (!saved.isNullOrBlank()) {
            keyInput.setText(saved)
            savedNote.text =
                "Kunci tersimpan dimuat dari HP ini saja. Tempel kunci lain untuk menggantinya."
            forgetButton.visibility = View.VISIBLE
        } else {
            savedNote.text =
                "Ambil kunci gratis di physiology.presagetech.com, lalu tempel di sini. " +
                    "Kunci tidak keluar dari HP ini kecuali ke Presage untuk validasi."
        }
    }

    private fun updateStartEnabled() {
        if (!::startButton.isInitialized) return
        val ready = consentBox.isChecked && keyInput.text.toString().isNotBlank()
        startButton.isEnabled = ready
        startButton.alpha = if (ready) 1f else 0.45f
    }

    private fun showSetupError(message: String) {
        setupError.text = message
        setupError.visibility = View.VISIBLE
    }

    private fun setStatus(value: String) {
        statusLabel.text = "● $value"
    }

    private fun updateReadouts() {
        if (!::breathingValue.isInitialized) return
        if (::signalChip.isInitialized) {
            val napas = lastBreathing?.let { "${(it * 10).roundToInt() / 10.0}" } ?: "—"
            val denyut = lastPulse?.let { "${it.roundToInt()}" } ?: "—"
            val kedip = when (lastBlinking) {
                null -> "—"
                true -> "kedip!"
                false -> "terbuka"
            }
            val bicara = when (lastTalking) {
                null -> "—"
                true -> "bicara"
                false -> "diam"
            }
            signalChip.text =
                "Napas $napas · Denyut $denyut · Kedip $kedip · $bicara  " +
                    if (signalExpanded) "▴" else "▾"
        }
        breathingValue.text = lastBreathing?.let {
            "${(it * 10).roundToInt() / 10.0} /mnt"
        } ?: "—"
        pulseValue.text = lastPulse?.let { "${it.roundToInt()} bpm" } ?: "—"
        blinkValue.text = when (lastBlinking) {
            null -> "—"
            true -> "kedip! ($blinkCount)"
            false -> "terbuka ($blinkCount)"
        }
        talkingValue.text = when (lastTalking) {
            null -> "—"
            true -> "bicara"
            false -> "diam"
        }
    }

    /* ---------------- small view helpers ---------------- */

    private fun panelDrawable() = GradientDrawable().apply {
        setColor(PANEL)
    }

    private fun text(value: String, sizeSp: Float, color: Int, bold: Boolean = false) =
        TextView(this).apply {
            text = value
            textSize = sizeSp
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }

    private fun readoutCard(
        parent: LinearLayout,
        title: String,
        subtitle: String,
        accent: Int,
        endMargin: Boolean,
    ): TextView {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            background = GradientDrawable().apply {
                setColor(0xB312243C.toInt())
                setStroke(dp(1), accent)
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(6), dp(6), dp(6), dp(7))
        }
        card.addView(text(title.uppercase(), 11.5f, TEXT, bold = true))
        card.addView(text(subtitle, 9.5f, MUTED))
        val value = text("—", 17f, TEXT, bold = true).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(2), 0, 0)
        }
        card.addView(value)
        parent.addView(card, weighted(endMargin))
        return value
    }

    private fun actionButton(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        setAllCaps(false)
        textSize = 13.5f
        setTextColor(TEXT)
        background = GradientDrawable().apply {
            setColor(0xFF17365A.toInt())
            setStroke(dp(1), 0xFF2A4A73.toInt())
            cornerRadius = dp(12).toFloat()
        }
        setOnClickListener { onClick() }
    }

    private fun weighted(endMargin: Boolean) = LinearLayout.LayoutParams(
        0,
        ViewGroup.LayoutParams.WRAP_CONTENT,
        1f,
    ).apply { if (endMargin) marginEnd = dp(8) }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).roundToInt()
}
