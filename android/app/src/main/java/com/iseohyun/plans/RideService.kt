package com.iseohyun.plans

import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import org.json.JSONObject

/**
 * 이동 구간 위치 추적. 화면이 꺼지거나 다른 앱을 봐도 위치와 시각을 화면(rideTrack.ts)에 이어 준다.
 * 어디쯤인지 · 언제 알릴지는 모두 화면이 정하고, 여기서는 위치를 저장하지 않는다.
 */
class RideService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var wake: PowerManager.WakeLock? = null
    private var asked = false
    private val client by lazy { LocationServices.getFusedLocationProviderClient(this) }

    private val onLocation = object : LocationCallback() {
        override fun onLocationResult(r: LocationResult) {
            val l = r.lastLocation ?: return
            send("fix", JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("accuracy", if (l.hasAccuracy()) l.accuracy.toDouble() else 9999.0))
        }
    }
    private val tick = object : Runnable {
        override fun run() {
            send("tick", null)
            handler.postDelayed(this, TICK_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("MissingPermission") // 화면이 위치 권한을 받은 뒤에만 켠다. 그 사이 거두면 아래에서 잡는다
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
            ServiceCompat.startForeground(this, Notices.RIDE_ID, Notices.ride(this, text), type)
            if (intent?.action == ACTION_STOP) {
                end()
                return START_NOT_STICKY
            }
            if (!asked) {
                val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5_000).setMinUpdateIntervalMillis(3_000).build()
                client.requestLocationUpdates(request, onLocation, Looper.getMainLooper())
                    .addOnFailureListener { Log.w(TAG, "위치를 요청하지 못함", it) }
                asked = true
                wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "plans:ride").apply { acquire(MAX_MS) }
                handler.postDelayed(tick, TICK_MS)
                // 끄는 것을 잊어도 배터리를 계속 쓰지 않게 한다
                handler.postDelayed({ end() }, MAX_MS)
            }
            running = this
        } catch (e: Exception) {
            Log.w(TAG, "추적을 시작하지 못함", e)
            end()
        }
        return START_NOT_STICKY
    }

    /** 최근 앱 목록에서 앱을 밀어 없앰 */
    override fun onTaskRemoved(rootIntent: Intent?) = end()

    override fun onDestroy() {
        running = null
        handler.removeCallbacksAndMessages(null)
        if (asked) client.removeLocationUpdates(onLocation)
        wake?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    private fun end() {
        send("rideEnd", null)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        private const val TAG = "Plans"
        private const val TICK_MS = 10_000L
        private const val MAX_MS = 6 * 60 * 60_000L
        const val ACTION_STOP = "com.iseohyun.plans.RIDE_STOP"

        /** 화면(Bridge)이 듣는다 */
        var listener: ((String, Any?) -> Unit)? = null
        private fun send(ev: String, data: Any?) = listener?.invoke(ev, data) ?: Unit

        private var running: RideService? = null
        private var text = ""
        val isRunning get() = running != null

        fun start(c: Context) {
            text = c.getString(R.string.ride_finding)
            ContextCompat.startForegroundService(c, Intent(c, RideService::class.java))
        }

        fun stop(c: Context) {
            c.stopService(Intent(c, RideService::class.java))
        }

        @SuppressLint("MissingPermission")
        fun say(t: String) {
            text = t
            val s = running ?: return
            if (Notices.canNotify(s)) NotificationManagerCompat.from(s).notify(Notices.RIDE_ID, Notices.ride(s, t))
        }
    }
}
