package space.apianwiki.mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

object WidgetSettings {
    private fun prefs(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
    fun stop(context: Context, id: Int): Stop = Stop.fromId(prefs(context).getString("stop-$id", null)) ?: Stop.APIAN
    fun save(context: Context, id: Int, stop: Stop) { prefs(context).edit().putString("stop-$id", stop.id).apply() }
    fun remove(context: Context, id: Int) { prefs(context).edit().remove("stop-$id").apply() }
    fun ids(context: Context): IntArray = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, DeparturesWidget::class.java))
}

class DeparturesWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { render(context, it) }
        schedule(context)
        refresh(context)
    }
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == REFRESH && WidgetSettings.ids(context).contains(intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1))) {
            refresh(context)
        }
    }
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: android.os.Bundle) { render(context, id) }
    override fun onDeleted(context: Context, ids: IntArray) { ids.forEach { WidgetSettings.remove(context, it) } }
    override fun onDisabled(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
        WorkManager.getInstance(context).cancelUniqueWork(MANUAL)
    }
    companion object {
        private const val REFRESH = "space.apianwiki.mobile.REFRESH"
        private const val PERIODIC = "apian-departures-periodic"
        private const val MANUAL = "apian-departures-manual"
        fun schedule(context: Context) {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<DepartureWorker>(15, TimeUnit.MINUTES).build())
        }
        fun refresh(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork(MANUAL, ExistingWorkPolicy.KEEP, OneTimeWorkRequestBuilder<DepartureWorker>().build())
        }
        fun render(context: Context, id: Int) {
            val stop = WidgetSettings.stop(context, id)
            val repository = BoardRepository(context)
            val board = repository.read(stop)
            val now = System.currentTimeMillis()
            val views = RemoteViews(context.packageName, R.layout.departures_widget)
            views.setTextViewText(R.id.stop_name, stop.label)
            val open = Intent(context, MainActivity::class.java).setData(Uri.parse("apianwiki://departures?stop=${stop.id}"))
            views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            val refresh = Intent(context, DeparturesWidget::class.java).setAction(REFRESH).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            views.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(context, id, refresh, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            views.removeAllViews(R.id.departure_rows)
            val height = AppWidgetManager.getInstance(context).getAppWidgetOptions(id)
                .getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 240)
            val fontScale = context.resources.configuration.fontScale
            val rowCount = when {
                fontScale >= 1.6f -> 1
                height in 1..229 || fontScale >= 1.25f -> 2
                else -> 3
            }
            val rows = board?.upcoming(now)?.take(rowCount).orEmpty()
            rows.forEach { departure ->
                val row = RemoteViews(context.packageName, R.layout.departure_row)
                row.setTextViewText(R.id.line, departure.line)
                row.setTextViewText(R.id.direction, departure.direction)
                row.setTextViewText(R.id.departure_time, "${TransitTime.clock(departure.timestamp)} · ${if (departure.live) "tahmin" else "tarife"}")
                row.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + departure.timestamp - now, null, true)
                row.setChronometerCountDown(R.id.countdown, true)
                row.setContentDescription(R.id.countdown, "Kalan süre; eksi değer kalkış saatinin geçtiğini gösterir")
                views.addView(R.id.departure_rows, row)
            }
            views.setViewVisibility(R.id.empty, if (rows.isEmpty()) View.VISIBLE else View.GONE)
            views.setTextViewText(R.id.empty, when {
                repository.failed(stop) -> "Bağlantı yok. Yeniden deneyebilirsin."
                board == null -> "Seferler yükleniyor…"
                board.expired(now) -> "Veri eskidi. Yenile."
                else -> "Sefer görünmüyor. MVV’den kontrol edebilirsin."
            })
            val status = when {
                repository.failed(stop) -> "Bağlantı yok · "
                board?.stale(now) == true -> "Eski veri · "
                else -> ""
            }
            views.setTextViewText(R.id.updated, if (board == null) "Yenile düğmesiyle tekrar dene" else "$status${TransitTime.updated(board.fetchedAt)}${if (board.hasAlerts) " · Uyarı var" else ""}")
            views.setViewVisibility(R.id.age_group, if (board == null) View.GONE else View.VISIBLE)
            if (board != null) {
                views.setChronometer(R.id.data_age, SystemClock.elapsedRealtime() - (now - board.fetchedAt).coerceAtLeast(0), null, true)
            }
            AppWidgetManager.getInstance(context).updateAppWidget(id, views)
        }
    }
}

class DepartureWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result {
        val context = applicationContext
        val ids = WidgetSettings.ids(context)
        if (ids.isEmpty()) return Result.success()
        val repository = BoardRepository(context)
        ids.map { WidgetSettings.stop(context, it) }.distinct().forEach { stop ->
            if (isStopped) return Result.success()
            runCatching { repository.fetch(stop) }
        }
        // Read IDs again: a widget may have been removed or reconfigured during the request.
        WidgetSettings.ids(context).forEach { DeparturesWidget.render(context, it) }
        return Result.success()
    }
}
