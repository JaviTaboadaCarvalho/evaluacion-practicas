package es.rumbo.practicas;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Consulta de notas en la sede de la DGT: abre su formulario, rellena los datos
 * del alumno y deja que el profesor pulse el botón de consulta. Esta vista no
 * expone ningún puente JavaScript y solo navega dentro de dgt.gob.es.
 */
public class DgtNotesActivity extends Activity {

    static final String EXTRA_URL = "url";
    static final String EXTRA_SCRIPT = "script";
    static final String EXTRA_SUMMARY = "summary";
    static final String FORM_HOST = "sedeapl.dgt.gob.es";

    private WebView web;
    private boolean filled;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent intent = getIntent();
        String url = intent.getStringExtra(EXTRA_URL);
        final String script = intent.getStringExtra(EXTRA_SCRIPT);
        String summary = intent.getStringExtra(EXTRA_SUMMARY);
        if (url == null || script == null) {
            finish();
            return;
        }

        int pad = Math.round(12 * getResources().getDisplayMetrics().density);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);

        TextView data = new TextView(this);
        data.setText(summary);
        data.setTextIsSelectable(true);
        data.setPadding(pad, pad, pad, 0);
        root.addView(data);

        Button close = new Button(this);
        close.setText("Cerrar");
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                finish();
            }
        });
        root.addView(close);

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                String host = target.getHost();
                boolean dgt = "https".equals(target.getScheme()) && host != null
                        && (host.equals("dgt.gob.es") || host.endsWith(".dgt.gob.es"));
                return !dgt;
            }

            @Override
            public void onPageFinished(WebView view, String pageUrl) {
                if (filled || !FORM_HOST.equals(Uri.parse(pageUrl).getHost())) return;
                view.evaluateJavascript(script, new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        boolean any = value != null && !"0".equals(value) && !"null".equals(value);
                        if (any) filled = true;
                        String message = "4".equals(value)
                                ? "Datos rellenados. Revísalos y pulsa el botón de consulta."
                                : "Revisa el formulario: completa a mano lo que falte.";
                        Toast.makeText(DgtNotesActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        web.loadUrl(url);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
