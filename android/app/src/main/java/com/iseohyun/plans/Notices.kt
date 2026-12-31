package com.iseohyun.plans

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

object Notices {
    const val RIDE_ID = 1
    private const val ALERT_ID = 2
    private const val RIDE = "ride"
    private const val ALERT = "alert"
    private val BUZZ = longArrayOf(0, 400, 150, 400, 150, 400)

    private fun channels(c: Context) = NotificationManagerCompat.from(c).createNotificationChannelsCompat(listOf(
        NotificationChannelCompat.Builder(RIDE, NotificationManagerCompat.IMPORTANCE_LOW).setName(c.getString(R.string.ride_on)).build(),
        NotificationChannelCompat.Builder(ALERT, NotificationManagerCompat.IMPORTANCE_HIGH).setName(c.getString(R.string.ride_alerts))
            .setVibrationEnabled(true).setVibrationPattern(BUZZ).build(),
    ))

    private fun open(c: Context): PendingIntent = PendingIntent.getActivity(
        c, 0,
        Intent(c, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun canNotify(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled()

    fun ride(c: Context, text: String): Notification {
        channels(c)
        val stop = PendingIntent.getService(c, 0, Intent(c, RideService::class.java).setAction(RideService.ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(c, RIDE)
            .setSmallIcon(R.drawable.ic_stat_plans)
            .setColor(c.getColor(R.color.brand))
            .setContentTitle(c.getString(R.string.ride_on))
            .setContentText(text)
            .setContentIntent(open(c))
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .addAction(0, c.getString(R.string.ride_stop), stop)
            .build()
    }

    @SuppressLint("MissingPermission") // 바로 앞에서 canNotify로 확인한다
    fun alert(c: Context, title: String, body: String) {
        if (!canNotify(c)) return
        channels(c)
        val n = NotificationCompat.Builder(c, ALERT)
            .setSmallIcon(R.drawable.ic_stat_plans)
            .setColor(c.getColor(R.color.brand))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open(c))
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(c).notify(ALERT_ID, n)
    }
}
