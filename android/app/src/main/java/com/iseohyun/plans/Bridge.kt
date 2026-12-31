package com.iseohyun.plans

import android.annotation.SuppressLint
import android.util.Log
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject

/**
 * 웹 화면(src/services/native.ts)과 주고받는 말.
 * 화면 → 앱 {id, cmd, …}, 앱 → 화면 {id, ok|error} 또는 {ev, data}
 */
@SuppressLint("RequiresFeature") // MainActivity가 WEB_MESSAGE_LISTENER를 확인한 뒤에만 만든다
class Bridge(private val act: MainActivity) {
    private var reply: JavaScriptReplyProxy? = null

    init {
        RideService.listener = ::send
    }

    fun close() {
        reply = null
        RideService.listener = null
    }

    private fun send(ev: String, data: Any?) {
        reply?.postMessage(JSONObject().put("ev", ev).put("data", data ?: JSONObject.NULL).toString())
    }

    fun onMessage(text: String, to: JavaScriptReplyProxy) {
        reply = to
        val m = JSONObject(text)
        val id = m.getInt("id")
        val ok = { v: Any? -> to.postMessage(JSONObject().put("id", id).put("ok", v ?: JSONObject.NULL).toString()) }
        val fail = { e: String -> to.postMessage(JSONObject().put("id", id).put("error", e).toString()) }
        try {
            when (m.getString("cmd")) {
                "info" -> ok(JSONObject().put("versionCode", BuildConfig.VERSION_CODE).put("versionName", BuildConfig.VERSION_NAME))
                "bars" -> {
                    act.bars(m.getString("color"))
                    ok(null)
                }
                "login" -> act.login(m.getString("nonce")) { ok(it) }
                "takeLogin" -> ok(act.takeLogin())
                "save" -> act.save(m.getString("name"), m.getString("mime"), m.getString("text")) { ok(it) }
                "ride" -> if (m.getBoolean("on")) act.askRide { located ->
                    if (located) {
                        RideService.start(act)
                        ok(JSONObject().put("notify", Notices.canNotify(act)))
                    } else fail("위치 권한이 막혀 있습니다. 앱 설정에서 정확한 위치를 허용해 주세요.")
                } else {
                    RideService.stop(act)
                    ok(null)
                }
                "rideText" -> {
                    RideService.say(m.getString("text"))
                    ok(null)
                }
                "alert" -> {
                    Notices.alert(act, m.getString("title"), m.getString("body"))
                    ok(null)
                }
                else -> fail("모르는 명령")
            }
        } catch (e: Exception) {
            Log.w("Plans", "화면이 시킨 일을 하지 못함", e)
            fail(e.message ?: "처리하지 못했습니다")
        }
    }
}
