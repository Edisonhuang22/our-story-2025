package com.ourstory.memories;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final String HOME_URL = "https://edisonhuang22.github.io/our-story-2025/";
    private static final String[] ALLOWED_HOSTS = {
        "edisonhuang22.github.io"
    };
    private static final int REQ_FILE_CHOOSER = 1001;

    private boolean isAllowedAppHost(String host) {
        if (host == null) return false;
        for (String allowed : ALLOWED_HOSTS) {
            if (allowed.equalsIgnoreCase(host)) return true;
        }
        return false;
    }

    private WebView webView;
    private ProgressBar progressBar;
    private ValueCallback<Uri[]> filePathCallback;
    private String lastRequestedUrl = HOME_URL;
    private long lastBackPressMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFE8E3F8);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets sys = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(sys.left, sys.top, sys.right, sys.bottom);
            } else {
                view.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom()
                );
            }
            return insets;
        });

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF6F2FB);
        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgressDrawable(new ClipDrawable(
            new ColorDrawable(0xFF7D6FB5), Gravity.START, ClipDrawable.HORIZONTAL
        ));
        progressBar.setVisibility(View.GONE);
        int barHeight = Math.max(4, Math.round(3 * getResources().getDisplayMetrics().density));
        root.addView(progressBar, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, barHeight, Gravity.TOP
        ));

        setContentView(root);
        configureStatusBar();
        configureWebView();

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                this::handleBackAction
            );
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            String initialUrl = resolveIntentUrl(getIntent());
            lastRequestedUrl = initialUrl;
            webView.loadUrl(initialUrl);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = resolveIntentUrl(intent);
        if (url != null && !url.equals(HOME_URL)) {
            lastRequestedUrl = url;
            webView.loadUrl(url);
        }
    }

    private String resolveIntentUrl(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) {
            Uri data = intent.getData();
            if (data != null && "https".equalsIgnoreCase(data.getScheme())
                && isAllowedAppHost(data.getHost())) {
                return data.toString();
            }
        }
        return HOME_URL;
    }

    private void configureStatusBar() {
        getWindow().setStatusBarColor(0xFFE8E3F8);
        getWindow().setNavigationBarColor(0xFFE8E3F8);
        View decor = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(mask, mask);
            }
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new BlobDownloadBridge(), "OurStoryAndroid");
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null) return;
            String suggested = URLUtil.guessFileName(url, contentDisposition, mimeType);
            if (url.startsWith("blob:")) {
                String safeUrl = url.replace("\\", "\\\\").replace("'", "\\'");
                String safeMime = (mimeType != null ? mimeType : "application/octet-stream").replace("'", "");
                webView.evaluateJavascript(
                    "(function(){fetch('" + safeUrl + "').then(function(r){return r.blob();}).then(function(b){"
                    + "var fr=new FileReader();fr.onloadend=function(){"
                    + "if(window.OurStoryAndroid)window.OurStoryAndroid.saveDataUrl(fr.result,'','" + safeMime + "');"
                    + "};fr.readAsDataURL(b);});})()",
                    null
                );
                return;
            }
            if (url.startsWith("https://") || url.startsWith("http://")) {
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setMimeType(mimeType);
                    if (userAgent != null) req.addRequestHeader("User-Agent", userAgent);
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setTitle(suggested);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, suggested);
                    DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        Toast.makeText(MainActivity.this, "已开始下载：" + suggested, Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "下载启动失败", Toast.LENGTH_SHORT).show();
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("blob".equalsIgnoreCase(scheme) || "data".equalsIgnoreCase(scheme)) {
                    return false;
                }
                if ("https".equalsIgnoreCase(scheme) && isAllowedAppHost(uri.getHost())) {
                    lastRequestedUrl = uri.toString();
                    return false;
                }
                if ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showOfflinePage();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }

            @Override
            public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
                boolean acceptsVideo = false;
                if (acceptTypes != null) {
                    for (String t : acceptTypes) {
                        if (t != null && t.toLowerCase().contains("video")) {
                            acceptsVideo = true;
                            break;
                        }
                    }
                }
                intent.setType(acceptsVideo ? "*/*" : "image/*");
                if (acceptTypes != null && acceptTypes.length > 0 && acceptTypes[0] != null && !acceptTypes[0].isEmpty()) {
                    String[] expanded = acceptTypes.length == 1 && acceptTypes[0].contains(",")
                        ? acceptTypes[0].split(",")
                        : acceptTypes;
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, expanded);
                }
                if (fileChooserParams == null || fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }

                try {
                    startActivityForResult(Intent.createChooser(intent, "选择照片"), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("好", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }
        });
    }

    private void showOfflinePage() {
        String safeTarget = lastRequestedUrl != null && lastRequestedUrl.startsWith("https://")
            ? lastRequestedUrl : HOME_URL;
        String html = "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            + "<style>"
            + "body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(160deg,#ede6fb,#fbeaf0);"
            + "font-family:sans-serif;color:#3d3252;padding:24px;box-sizing:border-box;text-align:center}"
            + ".card{max-width:340px;background:#fffdfa;border:1px solid #e3d9ec;border-radius:24px;padding:28px 24px;"
            + "box-shadow:0 16px 40px rgba(74,58,118,.12)}"
            + "h1{font-size:1.15rem;margin:10px 0 8px}p{font-size:.88rem;line-height:1.7;color:#6d6185;margin:0 0 20px}"
            + "a{display:inline-block;padding:11px 26px;border-radius:999px;background:#6d5ca8;color:#fff;"
            + "text-decoration:none;font-size:.9rem}"
            + "</style></head><body><div class='card'><div style='font-size:2rem'>💌</div>"
            + "<h1>暂时连不上网络</h1>"
            + "<p>请检查手机数据网络或 Wi-Fi 连接是否正常（若使用海外节点请确认连接状态），然后点击下方按钮重试。</p>"
            + "<a href='" + safeTarget + "'>重新加载</a>"
            + "</div></body></html>";
        webView.loadDataWithBaseURL(HOME_URL, html, "text/html", "UTF-8", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE_CHOOSER) return;
        ValueCallback<Uri[]> callback = filePathCallback;
        filePathCallback = null;
        if (callback == null) return;

        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null);
            return;
        }

        Uri[] results = null;
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            results = new Uri[clip.getItemCount()];
            for (int i = 0; i < clip.getItemCount(); i++) {
                results[i] = clip.getItemAt(i).getUri();
            }
        } else if (data.getData() != null) {
            results = new Uri[] { data.getData() };
        }
        callback.onReceiveValue(results);
    }

    private final class BlobDownloadBridge {
        @JavascriptInterface
        public void saveDataUrl(String dataUrl, String explicitName, String fallbackMime) {
            runOnUiThread(() -> {
                String currentUrl = webView != null ? webView.getUrl() : null;
                if (currentUrl == null) return;
                Uri currentUri = Uri.parse(currentUrl);
                if (!"https".equalsIgnoreCase(currentUri.getScheme()) || !isAllowedAppHost(currentUri.getHost())) {
                    return;
                }
                if (dataUrl == null || !dataUrl.startsWith("data:")) {
                    Toast.makeText(MainActivity.this, "导出失败：数据为空", Toast.LENGTH_SHORT).show();
                    return;
                }
                int comma = dataUrl.indexOf(',');
                if (comma < 0) return;
                String meta = dataUrl.substring(5, comma);
                String mime = fallbackMime != null && !fallbackMime.isEmpty() ? fallbackMime : "application/octet-stream";
                int semi = meta.indexOf(';');
                if (semi > 0) mime = meta.substring(0, semi);

                String ext = mime.contains("zip") ? ".zip" : (mime.contains("text") ? ".txt" : ".bin");
                String fileName = (explicitName != null && !explicitName.trim().isEmpty())
                    ? explicitName.trim()
                    : ("我们的故事导出-" + (System.currentTimeMillis() / 1000) + ext);

                try {
                    byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                        values.put(MediaStore.Downloads.MIME_TYPE, mime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        ContentResolver resolver = getContentResolver();
                        Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (itemUri != null) {
                            try (OutputStream os = resolver.openOutputStream(itemUri)) {
                                if (os != null) os.write(bytes);
                            }
                            Toast.makeText(MainActivity.this, "已保存到手机「下载」目录：" + fileName, Toast.LENGTH_LONG).show();
                            return;
                        }
                    }
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir != null) {
                        File out = new File(dir, fileName);
                        try (FileOutputStream fos = new FileOutputStream(out)) {
                            fos.write(bytes);
                        }
                        Toast.makeText(MainActivity.this, "已保存：" + out.getAbsolutePath(), Toast.LENGTH_LONG).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "保存文件失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    private void handleBackAction() {
        webView.evaluateJavascript(
            "(function(){"
            + "var lb=document.getElementById('memory-lightbox');"
            + "if(lb&&lb.open){lb.close();return 'closed';}"
            + "var d=document.querySelector('dialog[open]');"
            + "if(d){var ev=new Event('cancel',{cancelable:true});if(d.dispatchEvent(ev))d.close();return 'closed';}"
            + "var m=document.getElementById('memory-modal');"
            + "if(m&&!m.hidden&&window.closeMemoryModal){window.closeMemoryModal();return 'closed';}"
            + "var lr=document.getElementById('letter-reader');var btm=document.getElementById('back-to-mailbox');"
            + "if(lr&&!lr.hidden&&btm){btm.click();return 'closed';}"
            + "var lc=document.getElementById('letter-compose');var cl=document.getElementById('cancel-letter');"
            + "if(lc&&!lc.hidden&&cl){cl.click();return 'closed';}"
            + "var g=document.getElementById('gate');"
            + "if(g&&g.classList.contains('is-visible')&&localStorage.getItem('story-gate-complete')==='1'){"
            + "g.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return 'closed';}"
            + "return 'none';"
            + "})()",
            value -> {
                if ("\"closed\"".equals(value)) return;
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackPressMs < 2000L) {
                    finish();
                } else {
                    lastBackPressMs = now;
                    Toast.makeText(this, "再按一次退出", Toast.LENGTH_SHORT).show();
                }
            }
        );
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackAction();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
