package com.iseohyun.plans

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.Manifest.permission.POST_NOTIFICATIONS
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.webkit.GeolocationPermissions
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** 배포된 Plans 웹 화면을 앱 안에서 보여 주고, 권한 · 파일 · 로그인 넘겨받기를 맡는다 */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var bridge: Bridge
    private var offline: TextView? = null

    private var filePick: ValueCallback<Array<Uri>>? = null
    private val pickFiles = registerForActivityResult(StartActivityForResult()) { r ->
        val many = r.data?.clipData?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }
        filePick?.onReceiveValue(many ?: WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        filePick = null
    }

    private var saving: Pair<String, (Boolean) -> Unit>? = null
    private val saveFile = registerForActivityResult(StartActivityForResult()) { r ->
        val (text, done) = saving ?: return@registerForActivityResult
        saving = null
        val uri = r.data?.data
        done(uri != null && runCatching { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.toByteArray()) } }
            .onFailure { Log.w(TAG, "파일을 저장하지 못함", it) }.isSuccess)
    }

    private var asking: (() -> Unit)? = null
    private val askPermission = registerForActivityResult(RequestMultiplePermissions()) {
        val done = asking
        asking = null
        done?.invoke()
        // 묻는 동안 들어온 다른 물음을 이어서 처리한다
        while (asking == null && queued.isNotEmpty()) queued.removeAt(0)()
    }
    private val queued = mutableListOf<() -> Unit>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            root.addView(note("Play 스토어에서 「Android 시스템 WebView」를 업데이트한 뒤 다시 열어 주세요."))
            return
        }
        gotLogin(intent)
        web = WebView(this)
        root.addView(web)
        setUpWeb()
        web.loadUrl("$ORIGIN/")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
            }
        })
    }

    private fun note(t: String) = TextView(this).apply {
        text = t
        textSize = 16f
        gravity = Gravity.CENTER
        setPadding(64, 64, 64, 64)
        setBackgroundColor(getColor(R.color.app_bg))
    }

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature") // WEB_MESSAGE_LISTENER는 onCreate에서 확인한다
    private fun setUpWeb() {
        web.setBackgroundColor(getColor(R.color.app_bg))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            // 화면의 글자 크기는 화면 설정이 맡는다
            textZoom = 100
        }
        // 화면이 꺼져 있어도 추적 계산을 이어 가게 한다
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame || (request.url.scheme == "https" && request.url.host == HOST)) return false
                openOutside(request.url)
                return true
            }

            // 통신이 없으면 서비스 워커(public/sw.js)의 저장본이 열린다. 한 번도 열지 못한 때만 여기로 온다
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && offline == null) offline = note("인터넷에 연결되지 않았습니다.\n연결한 뒤 화면을 누르면 다시 엽니다.").also {
                    it.setOnClickListener { _ ->
                        root.removeView(offline)
                        offline = null
                        web.loadUrl("$ORIGIN/")
                    }
                    root.addView(it)
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                rideLost()
                recreate()
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                filePick?.onReceiveValue(null)
                filePick = callback
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(if (params.acceptTypes.any { it.startsWith("image/") }) "image/*" else "*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                return runCatching { pickFiles.launch(i) }.onFailure { filePick = null }.isSuccess
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (origin.trimEnd('/') != ORIGIN) return callback.invoke(origin, false, false)
                ask(LOCATION) { callback.invoke(origin, has(ACCESS_FINE_LOCATION) || has(ACCESS_COARSE_LOCATION), false) }
            }
        }
        bridge = Bridge(this)
        WebViewCompat.addWebMessageListener(web, "PlansNative", setOf(ORIGIN)) { _, message, _, isMainFrame, reply ->
            if (isMainFrame) message.data?.let { bridge.onMessage(it, reply) }
        }
    }

    private fun openOutside(url: Uri) {
        val i = try {
            if (url.scheme == "intent") Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME).apply {
                // 웹 화면이 다른 앱 안쪽의 화면을 직접 가리키지 못하게 한다
                component = null
                selector = null
                addCategory(Intent.CATEGORY_BROWSABLE)
            } else if (url.scheme in setOf("https", "http", "mailto", "tel", "geo")) Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE)
            else return
        } catch (_: Exception) {
            return
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(i)
        } catch (_: ActivityNotFoundException) {
            i.`package`?.let { runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$it"))) } }
        } catch (e: SecurityException) {
            Log.w(TAG, "열 수 없는 주소", e)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        gotLogin(intent)
    }

    override fun onResume() {
        super.onResume()
        // 결과는 onNewIntent로 먼저 온다. 없이 돌아왔으면 로그인하지 않은 것이다
        loginDone?.let { done ->
            if (loginLeft) {
                loginDone = null
                done(takeLogin())
            }
        }
    }

    override fun onStop() {
        loginLeft = true
        super.onStop()
    }

    override fun onDestroy() {
        if (::web.isInitialized) {
            if (RideService.isRunning) rideLost()
            bridge.close()
            root.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    /** 계산하는 화면이 사라지면 추적을 이어 갈 수 없으므로 끄고 알린다 */
    private fun rideLost() {
        if (!RideService.isRunning) return
        RideService.stop(this)
        Notices.alert(this, "위치 추적이 끊겼습니다", "눌러서 앱을 열고 추적을 다시 켜 주세요")
    }

    // ── 화면(웹)이 시키는 일 ──

    /** 위 · 아래 막대 자리를 화면의 헤더 색으로 */
    fun bars(color: String) {
        val c = Color.parseColor(color)
        root.setBackgroundColor(c)
        val light = ColorUtils.calculateLuminance(c) > 0.5
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    private var loginDone: ((JSONObject?) -> Unit)? = null
    private var loginLeft = false
    private var loginGot: JSONObject? = null

    private fun gotLogin(i: Intent?) {
        if (i?.data?.scheme != packageName) return
        val get = { k: String -> i.getStringExtra(k) }
        loginGot = JSONObject().put("nonce", get("nonce") ?: return).put("id", get("id") ?: return).put("access", get("access") ?: return)
        // 화면을 돌리거나 다시 만들 때 같은 결과를 또 읽지 않게 한다
        i.data = null
        i.replaceExtras(null as Bundle?)
    }

    fun takeLogin(): JSONObject? = loginGot.also { loginGot = null }

    /** 크롬에서 로그인 화면을 연다. 구글은 WebView 안의 로그인을 막는다 */
    fun login(nonce: String, done: (JSONObject?) -> Unit) {
        loginDone?.invoke(null)
        loginGot = null
        loginLeft = false
        loginDone = done
        val i = Intent(Intent.ACTION_VIEW, Uri.parse("$ORIGIN/?applogin=$nonce")).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(Intent(i).setPackage("com.android.chrome"))
        } catch (_: ActivityNotFoundException) {
            startActivity(i)
        }
    }

    fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PERMISSION_GRANTED

    private fun ask(wanted: Array<String>, done: () -> Unit) {
        if (asking != null) {
            queued += { ask(wanted, done) }
            return
        }
        if (wanted.all(::has)) return done()
        asking = done
        askPermission.launch(wanted)
    }

    /** 추적에 쓸 정확한 위치와 알림을 한 번에 묻는다 */
    fun askRide(done: (Boolean) -> Unit) =
        ask(if (Build.VERSION.SDK_INT >= 33) LOCATION + POST_NOTIFICATIONS else LOCATION) { done(has(ACCESS_FINE_LOCATION)) }

    fun save(name: String, mime: String, text: String, done: (Boolean) -> Unit) {
        saving?.second?.invoke(false)
        saving = text to done
        val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name)
        runCatching { saveFile.launch(i) }.onFailure { saving = null; done(false) }
    }

    private companion object {
        const val TAG = "Plans"
        const val HOST = "plans.iseohyun.com"
        const val ORIGIN = "https://$HOST"
        val LOCATION = arrayOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION)
    }
}
