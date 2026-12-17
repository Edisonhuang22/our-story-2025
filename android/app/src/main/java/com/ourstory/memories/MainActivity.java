package com.ourstory.memories;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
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
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String HOME_URL = "https://edisonhuang22.github.io/our-story-2025/";
    private static final String VERSION_INFO_URL = HOME_URL + "app/version.json";
    private static final String[] ALLOWED_HOSTS = {
        "edisonhuang22.github.io"
    };
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_INSTALL_PERMISSION = 1002;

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
    private volatile boolean updateBusy = false;
    private boolean pendingInstallAfterPermission = false;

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
        if (requestCode == REQ_INSTALL_PERMISSION) {
            if (pendingInstallAfterPermission) {
                pendingInstallAfterPermission = false;
                if (getPackageManager().canRequestPackageInstalls()) {
                    launchApkInstaller();
                } else {
                    Toast.makeText(this, "未开启「允许安装未知应用」，请开启后再次点击检查更新", Toast.LENGTH_LONG).show();
                }
            }
            return;
        }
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

    private long getCurrentVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= 28) {
                return info.getLongVersionCode();
            }
            @SuppressWarnings("deprecation")
            long code = info.versionCode;
            return code;
        } catch (Exception e) {
            return 0L;
        }
    }

    private String getCurrentVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0.0";
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    private boolean isWebViewOnAllowedOrigin() {
        String currentUrl = webView != null ? webView.getUrl() : null;
        if (currentUrl == null) return false;
        Uri currentUri = Uri.parse(currentUrl);
        return "https".equalsIgnoreCase(currentUri.getScheme()) && isAllowedAppHost(currentUri.getHost());
    }

    private void checkForAppUpdateInternal() {
        if (updateBusy) {
            Toast.makeText(this, "正在检查或下载更新，请稍候…", Toast.LENGTH_SHORT).show();
            return;
        }
        updateBusy = true;
        Toast.makeText(this, "正在检查软件更新…", Toast.LENGTH_SHORT).show();

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(VERSION_INFO_URL + "?t=" + System.currentTimeMillis());
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache");

                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) {
                    throw new Exception("HTTP " + code);
                }

                StringBuilder sb = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        sb.append(line);
                    }
                }

                JSONObject meta = new JSONObject(sb.toString());
                long remoteCode = meta.optLong("versionCode", 0L);
                String remoteName = meta.optString("versionName", "").trim();
                String apkUrl = meta.optString("apkUrl", "").trim();
                String expectedSha256 = meta.optString("sha256", "").trim().toLowerCase(Locale.ROOT);
                String notes = meta.optString("notes", "").trim();

                Uri parsedApkUri = Uri.parse(apkUrl);
                if (!"https".equalsIgnoreCase(parsedApkUri.getScheme()) || !isAllowedAppHost(parsedApkUri.getHost())) {
                    throw new Exception("更新包地址无效");
                }

                long localCode = getCurrentVersionCode();
                String localName = getCurrentVersionName();

                runOnUiThread(() -> {
                    updateBusy = false;
                    if (isFinishing() || isDestroyed()) return;
                    if (remoteCode <= localCode) {
                        new AlertDialog.Builder(MainActivity.this)
                            .setTitle("已是最新版本")
                            .setMessage("当前版本：v" + localName + "（无需更新）")
                            .setPositiveButton("好", null)
                            .show();
                        return;
                    }
                    StringBuilder msg = new StringBuilder();
                    msg.append("当前版本：v").append(localName).append('\n');
                    msg.append("最新版本：v").append(remoteName.isEmpty() ? String.valueOf(remoteCode) : remoteName);
                    if (!notes.isEmpty()) {
                        msg.append("\n\n更新内容：\n").append(notes);
                    }
                    new AlertDialog.Builder(MainActivity.this)
                        .setTitle("发现新版本")
                        .setMessage(msg.toString())
                        .setPositiveButton("立即更新", (d, w) -> downloadAndInstallUpdate(apkUrl, expectedSha256, remoteName))
                        .setNegativeButton("稍后再说", null)
                        .show();
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    updateBusy = false;
                    if (!isFinishing() && !isDestroyed()) {
                        Toast.makeText(MainActivity.this, "检查更新失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void downloadAndInstallUpdate(String apkUrl, String expectedSha256, String remoteName) {
        if (updateBusy) return;
        updateBusy = true;

        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);

        TextView statusText = new TextView(this);
        statusText.setText("正在下载安装包 v" + (remoteName.isEmpty() ? "" : remoteName) + "…");
        statusText.setTextSize(14f);
        box.addView(statusText);

        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setIndeterminate(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.topMargin = Math.round(12 * getResources().getDisplayMetrics().density);
        box.addView(bar, lp);

        AlertDialog progressDialog = new AlertDialog.Builder(this)
            .setTitle("正在更新")
            .setView(box)
            .setCancelable(false)
            .create();
        progressDialog.show();

        new Thread(() -> {
            HttpURLConnection conn = null;
            File targetFile = ApkUpdateProvider.getUpdateApkFile(MainActivity.this);
            File tempFile = new File(targetFile.getParentFile(), "update.apk.part");
            try {
                URL url = new URL(apkUrl + (apkUrl.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis());
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setUseCaches(false);

                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) {
                    throw new Exception("下载失败 HTTP " + code);
                }

                long total = conn.getContentLengthLong();
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                byte[] buf = new byte[16384];
                long downloaded = 0;

                try (InputStream is = conn.getInputStream();
                     FileOutputStream fos = new FileOutputStream(tempFile)) {
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                        digest.update(buf, 0, n);
                        downloaded += n;
                        final long cur = downloaded;
                        final long tot = total;
                        runOnUiThread(() -> {
                            if (tot > 0) {
                                bar.setIndeterminate(false);
                                int pct = (int) Math.min(100, (cur * 100L) / tot);
                                bar.setProgress(pct);
                                statusText.setText("已下载 " + (cur / 1024) + " KB / " + (tot / 1024) + " KB（" + pct + "%）");
                            } else {
                                statusText.setText("已下载 " + (cur / 1024) + " KB…");
                            }
                        });
                    }
                }

                if (!expectedSha256.isEmpty()) {
                    byte[] hashBytes = digest.digest();
                    StringBuilder hex = new StringBuilder(hashBytes.length * 2);
                    for (byte b : hashBytes) {
                        hex.append(String.format(Locale.ROOT, "%02x", b));
                    }
                    if (!expectedSha256.equals(hex.toString())) {
                        tempFile.delete();
                        throw new Exception("安装包完整性校验失败，请重试");
                    }
                }

                if (targetFile.exists()) targetFile.delete();
                if (!tempFile.renameTo(targetFile)) {
                    throw new Exception("写入安装包缓存失败");
                }

                runOnUiThread(() -> {
                    updateBusy = false;
                    if (progressDialog.isShowing()) progressDialog.dismiss();
                    if (!isFinishing() && !isDestroyed()) {
                        installUpdateApk();
                    }
                });
            } catch (Exception e) {
                tempFile.delete();
                runOnUiThread(() -> {
                    updateBusy = false;
                    if (progressDialog.isShowing()) progressDialog.dismiss();
                    if (!isFinishing() && !isDestroyed()) {
                        Toast.makeText(MainActivity.this, "更新失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void installUpdateApk() {
        if (!getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this)
                .setTitle("需要开启安装权限")
                .setMessage("首次在应用内更新需要允许本应用安装更新包。\n\n请在接下来的系统设置页中打开「允许来自此来源的应用」，返回后将自动继续覆盖安装。")
                .setPositiveButton("前往开启", (d, w) -> {
                    pendingInstallAfterPermission = true;
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                    );
                    try {
                        startActivityForResult(permIntent, REQ_INSTALL_PERMISSION);
                    } catch (Exception e) {
                        pendingInstallAfterPermission = false;
                        Toast.makeText(this, "无法打开安装权限设置，请手动开启后重试", Toast.LENGTH_LONG).show();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
            return;
        }
        launchApkInstaller();
    }

    private void launchApkInstaller() {
        File apkFile = ApkUpdateProvider.getUpdateApkFile(this);
        if (!apkFile.isFile() || apkFile.length() <= 0) {
            Toast.makeText(this, "安装包不存在，请重新检查更新", Toast.LENGTH_SHORT).show();
            return;
        }
        Uri apkUri = ApkUpdateProvider.getUpdateApkUri();
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, ApkUpdateProvider.APK_MIME);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "启动系统安装器失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private final class BlobDownloadBridge {
        @JavascriptInterface
        public String getAppVersionInfo() {
            try {
                JSONObject obj = new JSONObject();
                obj.put("versionCode", getCurrentVersionCode());
                obj.put("versionName", getCurrentVersionName());
                return obj.toString();
            } catch (Exception e) {
                return "{\"versionCode\":0,\"versionName\":\"\"}";
            }
        }

        @JavascriptInterface
        public void checkForAppUpdate() {
            runOnUiThread(() -> {
                if (!isWebViewOnAllowedOrigin()) return;
                checkForAppUpdateInternal();
            });
        }

        @JavascriptInterface
        public void saveDataUrl(String dataUrl, String explicitName, String fallbackMime) {
            runOnUiThread(() -> {
                if (!isWebViewOnAllowedOrigin()) return;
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
