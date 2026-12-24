package space.apianwiki.mobile

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.view.Gravity
import android.widget.Chronometer
import android.widget.FrameLayout
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Run on an emulator after `adb shell appwidget grantbind --package space.apianwiki.mobile --user 0`. */
@RunWith(AndroidJUnit4::class)
class WidgetInstrumentedTest {
    @Test fun widgetPickerUsesSupportedFeatures() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val widget = ComponentName(context, DeparturesWidget::class.java)
        val info = AppWidgetManager.getInstance(context).installedProviders.single { it.provider == widget }
        assertEquals(ComponentName(context, WidgetConfigurationActivity::class.java), info.configure)
        assertEquals(R.layout.departures_widget, info.initialLayout)
        assertEquals(AppWidgetProviderInfo.RESIZE_BOTH, info.resizeMode)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            assertTrue(info.widgetFeatures and AppWidgetProviderInfo.WIDGET_FEATURE_RECONFIGURABLE != 0)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            assertEquals(4, info.targetCellWidth)
            assertEquals(3, info.targetCellHeight)
            assertEquals(R.layout.departures_widget, info.previewLayout)
            assertEquals(R.string.widget_description, info.descriptionRes)
        }
    }

    @Test fun realHostRendersThreeRowsAndIndependentStops() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val expectedRows = InstrumentationRegistry.getArguments().getString("expectedRows", "3").toInt()
        val now = System.currentTimeMillis()
        val preferences = context.getSharedPreferences("departure-boards", 0)
        // Deterministic UI fixtures stay in the test APK and never appear in a production response.
        Stop.entries.forEach { stop ->
            val rows = JSONArray()
            listOf("Garching, Forschungszentrum", "Unterföhring (S)", "Arabellapark").forEachIndexed { index, direction ->
                rows.put(JSONObject().put("line", if (index == 1) "188" else "X205").put("direction", direction).put("track", "")
                    .put("timestamp", now + (index + 1) * 300_000).put("live", index == 0))
            }
            preferences.edit().putString(stop.id, JSONObject().put("fetchedAt", now).put("departures", rows).put("hasAlerts", false).toString())
                .putBoolean("failed-${stop.id}", false).commit()
        }
        val host = AppWidgetHost(context, 20261208)
        val manager = AppWidgetManager.getInstance(context)
        val ids = listOf(host.allocateAppWidgetId(), host.allocateAppWidgetId())
        var activity: android.app.Activity? = null
        try {
            ids.forEach { assertTrue("Grant widget binding permission before this test", manager.bindAppWidgetIdIfAllowed(it, ComponentName(context, DeparturesWidget::class.java))) }
            WidgetSettings.save(context, ids[0], Stop.APIAN)
            WidgetSettings.save(context, ids[1], Stop.FRITZ)
            assertEquals(Stop.APIAN, WidgetSettings.stop(context, ids[0]))
            assertEquals(Stop.FRITZ, WidgetSettings.stop(context, ids[1]))
            activity = instrumentation.startActivitySync(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            var firstWidget: android.appwidget.AppWidgetHostView? = null
            instrumentation.runOnMainSync {
                host.startListening()
                val screen = checkNotNull(activity)
                val frame = FrameLayout(screen)
                ids.forEachIndexed { index, id ->
                    DeparturesWidget.render(context, id)
                    val view = host.createView(screen, id, manager.getAppWidgetInfo(id))
                    val density = context.resources.displayMetrics.density
                    frame.addView(view, FrameLayout.LayoutParams((340 * density).toInt(), (240 * density).toInt()).apply {
                        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
                        topMargin = ((40 + index * 260) * density).toInt()
                    })
                    assertEquals(WidgetSettings.stop(context, id).label, view.findViewById<TextView>(R.id.stop_name).text.toString())
                    val rows = view.findViewById<android.widget.LinearLayout>(R.id.departure_rows)
                    assertEquals(expectedRows, rows.childCount)
                    if (index == 0) firstWidget = view
                }
                screen.setContentView(frame)
            }
            instrumentation.waitForIdleSync()
            var before = ""
            instrumentation.runOnMainSync { before = firstWidget!!.findViewById<Chronometer>(R.id.countdown).text.toString() }
            Thread.sleep(1500)
            instrumentation.runOnMainSync {
                // A background RemoteViews reapply can replace the original row instance.
                val timer = firstWidget!!.findViewById<Chronometer>(R.id.countdown)
                assertTrue("Widget timer must be attached and visible", timer.isShown)
                assertNotEquals("System timer should continue without another network response", before, timer.text.toString())
            }
            val screenshot = instrumentation.uiAutomation.takeScreenshot()
            val output = File(context.getExternalFilesDir(null), "widget-host.png")
            output.outputStream().use { screenshot.compress(Bitmap.CompressFormat.PNG, 100, it) }
            // Stale data must not be re-stamped as a successful refresh.
            val snapshot = JSONObject(preferences.getString(Stop.APIAN.id, "")!!)
            snapshot.put("fetchedAt", now - 1_800_001)
            preferences.edit().putString(Stop.APIAN.id, snapshot.toString()).commit()
            assertTrue(BoardRepository(context).read(Stop.APIAN)!!.upcoming(now).isEmpty())
        } finally {
            instrumentation.runOnMainSync { host.stopListening(); activity?.finish() }
            ids.forEach { host.deleteAppWidgetId(it); WidgetSettings.remove(context, it) }
            preferences.edit().clear().commit()
        }
    }
}
