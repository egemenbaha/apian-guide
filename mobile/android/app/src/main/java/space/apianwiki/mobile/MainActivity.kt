package space.apianwiki.mobile

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private var stop = Stop.APIAN
    private var board: Board? = null
    private var failed = false
    private var request = 0
    private lateinit var results: LinearLayout
    private lateinit var refreshButton: Button
    private lateinit var spinner: Spinner
    private val executor = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())
    private val ticker = object : Runnable {
        override fun run() { render(); handler.postDelayed(this, 15_000) }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        stop = Stop.fromId(savedInstanceState?.getString("stop")) ?: deepLinkStop(intent) ?: Stop.APIAN
        val body = column(this)
        setContentView(ScrollView(this).apply { addView(body); fitsSystemWindows = true })
        body.addView(label(this, "Apian Wiki", 28f))
        body.addView(label(this, "Yakındaki seferler", 17f))
        spinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, Stop.entries.map { it.label })
            setSelection(stop.ordinal)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    stop = Stop.entries[position]; board = null; load()
                }
                override fun onNothingSelected(parent: AdapterView<*>?) = Unit
            }
        }
        body.addView(spinner)
        refreshButton = Button(this).apply { text = getString(R.string.refresh); setOnClickListener { load() } }
        body.addView(refreshButton)
        results = column(this, 0); body.addView(results)
        body.addView(Button(this).apply {
            text = getString(R.string.add_widget)
            setOnClickListener {
                val manager = AppWidgetManager.getInstance(this@MainActivity)
                if (manager.isRequestPinAppWidgetSupported) {
                    val callback = Intent(this@MainActivity, WidgetConfigurationActivity::class.java).putExtra("preferred-stop", stop.id)
                    manager.requestPinAppWidget(ComponentName(this@MainActivity, DeparturesWidget::class.java), null,
                        PendingIntent.getActivity(this@MainActivity, 800, callback, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE))
                } else android.widget.Toast.makeText(this@MainActivity, "Ana ekrana basılı tut → Widget’lar → Apian Wiki", android.widget.Toast.LENGTH_LONG).show()
            }
        })
        body.addView(label(this, "Ana ekrana basılı tut → Widget’lar → Apian Wiki. Durağı değiştirmek için widget’a basılı tutup düzenle.\n\nSayaç sa:dk:sn biçiminde akar; eksi süre kalkış saatinin geçtiğini belirtir. Veri yaşı, gecikme bilgisinin ne kadar önce alındığını gösterir. Android arka plan yenilemelerini pil durumuna göre erteleyebilir.", 14f))
        body.addView(Button(this).apply { text = getString(R.string.open_mvv); setOnClickListener { open("https://efa.mvv-muenchen.de/") } })
        body.addView(Button(this).apply { text = getString(R.string.open_wiki); setOnClickListener { open("https://apianwiki.space/") } })
        body.addView(label(this, "Veri: MVV · DEFAS Bayern. Bağımsız bir Apian Wiki uygulamasıdır. Konum izni veya hesap gerekmez; durak isteği doğrudan MVV’ye gider.", 12f))
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent)
        deepLinkStop(intent)?.let { stop = it; spinner.setSelection(it.ordinal); load() }
    }
    override fun onResume() { super.onResume(); handler.post(ticker); if (::results.isInitialized) load() }
    override fun onPause() { handler.removeCallbacks(ticker); super.onPause() }
    override fun onDestroy() { request++; executor.shutdownNow(); super.onDestroy() }
    override fun onSaveInstanceState(outState: Bundle) { outState.putString("stop", stop.id); super.onSaveInstanceState(outState) }
    private fun deepLinkStop(intent: Intent): Stop? = intent.data?.takeIf { it.scheme == "apianwiki" && it.host == "departures" }?.let { Stop.fromId(it.getQueryParameter("stop")) }
    private fun load() {
        val selected = stop
        val generation = ++request
        board = BoardRepository(this).read(selected)
        failed = false; refreshButton.isEnabled = false; render()
        executor.execute {
            val result = runCatching { BoardRepository(this).fetch(selected) }
            runOnUiThread {
                if (isDestroyed || generation != request) return@runOnUiThread
                failed = result.isFailure; board = result.getOrNull() ?: BoardRepository(this).read(selected)
                refreshButton.isEnabled = true; render()
                WidgetSettings.ids(this).forEach { DeparturesWidget.render(this, it) }
            }
        }
    }
    private fun render() {
        if (!::results.isInitialized) return
        results.removeAllViews()
        val now = System.currentTimeMillis()
        if (failed) results.addView(label(this, "Bağlantı kurulamadı. Yeniden deneyebilirsin.", 14f))
        val current = board
        if (current == null) { results.addView(label(this, if (failed) "Seferler alınamadı." else "Seferler yükleniyor…", 16f)); return }
        val rows = current.upcoming(now)
        if (rows.isEmpty()) results.addView(label(this, if (current.expired(now)) "Veri eskidi. Seferleri yenile." else "Şu an listelenecek sefer yok.", 16f))
        rows.take(12).forEach { row ->
            results.addView(label(this, "${row.line}  ${row.direction}\n${TransitTime.clock(row.timestamp)} · ${if (row.live) "Son tahmin" else "Tarife"} · ${TransitTime.remaining(row.timestamp, now)}${if (row.track.isEmpty()) "" else " · Peron ${row.track}"}", 16f))
        }
        results.addView(label(this, "Son güncelleme ${TransitTime.updated(current.fetchedAt)} · Münih saati${if (current.stale(now)) " · Eski veri" else ""}", 12f))
        if (current.hasAlerts) results.addView(label(this, "Sefer uyarıları var. Ayrıntıları MVV’de kontrol et.", 14f))
    }
    private fun open(url: String) { runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }
}

class WidgetConfigurationActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID || !WidgetSettings.ids(this).contains(id)) { finish(); return }
        val body = column(this)
        body.addView(label(this, "Widget’ta hangi durak görünsün?", 24f))
        val selected = Stop.fromId(intent.getStringExtra("preferred-stop")) ?: WidgetSettings.stop(this, id)
        val spinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@WidgetConfigurationActivity, android.R.layout.simple_spinner_dropdown_item, Stop.entries.map { it.label })
            setSelection(selected.ordinal)
        }
        body.addView(spinner)
        body.addView(Button(this).apply {
            text = getString(R.string.save)
            setOnClickListener {
                WidgetSettings.save(this@WidgetConfigurationActivity, id, Stop.entries[spinner.selectedItemPosition])
                DeparturesWidget.render(this@WidgetConfigurationActivity, id)
                DeparturesWidget.schedule(this@WidgetConfigurationActivity)
                DeparturesWidget.refresh(this@WidgetConfigurationActivity)
                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); finish()
            }
        })
        setContentView(ScrollView(this).apply { addView(body); fitsSystemWindows = true })
    }
}

internal fun column(context: Context, padding: Int = 20): LinearLayout = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    val px = (padding * resources.displayMetrics.density).toInt(); setPadding(px, px, px, px)
}
internal fun label(context: Context, value: String, size: Float): TextView = TextView(context).apply {
    text = value; textSize = size
    val padding = (8 * resources.displayMetrics.density).toInt(); setPadding(0, padding, 0, padding)
}
