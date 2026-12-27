package com.spotifree.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * SpotiFree native Android shell.
 * Loads the live SpotiFree web app from the user's Raspberry Pi / Tailscale URL,
 * bridges audio playback to SpotiFreePlaybackService (Media3 ExoPlayer Foreground Service),
 * intercepts hardware volume keys when casting to Sonos / Cast, handles native Android Back,
 * provides native haptics, and supports multi-file audio/image upload pickers.
 */
public class MainActivity extends AppCompatActivity {

    private static final String PREFS_NAME = "spotifree_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String DEFAULT_SERVER_URL = "http://192.168.0.149:4173";

    private WebView webView;
    private View loadingOverlay;
    private View errorOverlay;
    private TextView errorDetailText;

    private ListenableFuture<MediaController> controllerFuture;
    private ValueCallback<Uri[]> pendingFileCallback;

    private volatile boolean castingActive = false;
    private boolean pageHadMainError = false;
    private String currentServerUrl = "";

    private final ActivityResultLauncher<String> notificationPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {});

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                ValueCallback<Uri[]> cb = pendingFileCallback;
                pendingFileCallback = null;
                if (cb == null) return;

                if (result.getResultCode() != RESULT_OK || result.getData() == null) {
                    cb.onReceiveValue(null);
                    return;
                }

                Intent data = result.getData();
                List<Uri> uris = new ArrayList<>();
                ClipData clipData = data.getClipData();
                if (clipData != null && clipData.getItemCount() > 0) {
                    for (int i = 0; i < clipData.getItemCount(); i++) {
                        Uri u = clipData.getItemAt(i).getUri();
                        if (u != null) uris.add(u);
                    }
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }

                cb.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webView);
        loadingOverlay = findViewById(R.id.loadingOverlay);
        errorOverlay = findViewById(R.id.errorOverlay);
        errorDetailText = findViewById(R.id.errorDetailText);
        Button retryButton = findViewById(R.id.retryButton);
        Button changeServerButton = findViewById(R.id.changeServerButton);

        retryButton.setOnClickListener(v -> loadConfiguredServer());
        changeServerButton.setOnClickListener(v -> showServerUrlDialog(false));

        requestNotificationPermissionIfNeeded();
        ensurePlaybackServiceConnected();
        setupPlaybackEventForwarding();
        setupWebView();
        setupBackNavigation();

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String saved = prefs.getString(KEY_SERVER_URL, "");
        if (saved == null || saved.trim().isEmpty()) {
            showServerUrlDialog(true);
        } else {
            currentServerUrl = normalizeServerUrl(saved);
            loadConfiguredServer();
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
    }

    private void ensurePlaybackServiceConnected() {
        if (controllerFuture != null) return;
        SessionToken token = new SessionToken(
                this,
                new ComponentName(this, SpotiFreePlaybackService.class)
        );
        controllerFuture = new MediaController.Builder(this, token).buildAsync();
    }

    private void setupPlaybackEventForwarding() {
        SpotiFreePlaybackService.setEventListener(new SpotiFreePlaybackService.PlaybackEventListener() {
            @Override
            public void onPlayStateChanged(boolean playing) {
                dispatchNativeEvent("playState", "{\"playing\":" + playing + "}");
            }

            @Override
            public void onTrackTransition(String trackId, boolean autoAdvance) {
                String json = "{\"trackId\":" + JSONObject.quote(trackId)
                        + ",\"autoAdvance\":" + autoAdvance + "}";
                dispatchNativeEvent("trackTransition", json);
            }

            @Override
            public void onTrackEnded(String trackId) {
                String json = "{\"trackId\":" + JSONObject.quote(trackId) + "}";
                dispatchNativeEvent("trackEnded", json);
            }

            @Override
            public void onRemoteNext() {
                dispatchNativeEvent("remoteNext", "{}");
            }

            @Override
            public void onRemotePrevious() {
                dispatchNativeEvent("remotePrev", "{}");
            }

            @Override
            public void onPlaybackError(String message) {
                String json = "{\"message\":" + JSONObject.quote(message) + "}";
                dispatchNativeEvent("playbackError", json);
            }

            @Override
            public void onDownloadEvent(String trackId, String status) {
                String json = "{\"trackId\":" + JSONObject.quote(trackId)
                        + ",\"status\":" + JSONObject.quote(status) + "}";
                dispatchNativeEvent("downloadProgress", json);
            }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void setupWebView() {
        webView.setBackgroundColor(Color.parseColor("#121212"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " SpotiFreeAndroid/1.0");

        webView.addJavascriptInterface(new SpotiFreeJsBridge(), "SpotiFreeAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!pageHadMainError) {
                    loadingOverlay.setVisibility(View.GONE);
                    errorOverlay.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
            ) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    pageHadMainError = true;
                    loadingOverlay.setVisibility(View.GONE);
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Network error";
                    errorDetailText.setText(currentServerUrl + "\n(" + desc + ")");
                    errorOverlay.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] acceptTypes = fileChooserParams != null
                        ? fileChooserParams.getAcceptTypes()
                        : null;
                boolean wantsImage = false;
                boolean wantsAudio = false;
                if (acceptTypes != null) {
                    for (String t : acceptTypes) {
                        if (t == null) continue;
                        if (t.contains("image")) wantsImage = true;
                        if (t.contains("audio") || t.contains(".mp3") || t.contains(".flac")) {
                            wantsAudio = true;
                        }
                    }
                }
                if (wantsImage && !wantsAudio) {
                    intent.setType("image/*");
                } else if (wantsAudio && !wantsImage) {
                    intent.setType("audio/*");
                } else {
                    intent.setType("*/*");
                }
                boolean allowMultiple = fileChooserParams != null
                        && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);

                try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Select files"));
                    return true;
                } catch (Exception e) {
                    pendingFileCallback = null;
                    return false;
                }
            }
        });
    }

    private void setupBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (errorOverlay.getVisibility() == View.VISIBLE) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ return window.__spotifreeHandleBack ? Boolean(window.__spotifreeHandleBack()) : false; })()",
                        result -> {
                            if ("true".equals(result)) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                // Minimize without killing foreground audio playback
                                moveTaskToBack(true);
                            }
                        }
                );
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (castingActive && event != null) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    String delta = (code == KeyEvent.KEYCODE_VOLUME_UP) ? "0.05" : "-0.05";
                    dispatchNativeEvent("volumeStep", "{\"delta\":" + delta + "}");
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void loadConfiguredServer() {
        if (currentServerUrl == null || currentServerUrl.isEmpty()) {
            currentServerUrl = DEFAULT_SERVER_URL;
        }
        pageHadMainError = false;
        errorOverlay.setVisibility(View.GONE);
        loadingOverlay.setVisibility(View.VISIBLE);
        webView.loadUrl(currentServerUrl);
    }

    private String normalizeServerUrl(String raw) {
        String trimmed = raw == null ? "" : raw.trim();
        if (trimmed.isEmpty()) return DEFAULT_SERVER_URL;
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = trimmed.contains(".ts.net") ? "https://" + trimmed : "http://" + trimmed;
        }
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private void showServerUrlDialog(boolean firstRun) {
        runOnUiThread(() -> {
            int pad = Math.round(20 * getResources().getDisplayMetrics().density);
            LinearLayout container = new LinearLayout(this);
            container.setOrientation(LinearLayout.VERTICAL);
            container.setPadding(pad, pad / 2, pad, 0);

            TextView hint = new TextView(this);
            hint.setText("Enter your Raspberry Pi LAN URL (e.g. http://192.168.0.149:4173) or Tailscale HTTPS URL (e.g. https://raspberrypi.tailxxxx.ts.net).");
            hint.setTextColor(Color.parseColor("#B3B3B3"));
            hint.setTextSize(13f);
            container.addView(hint);

            EditText input = new EditText(this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
            input.setSingleLine(true);
            input.setTextColor(Color.WHITE);
            input.setHintTextColor(Color.parseColor("#7A7A7A"));
            input.setHint(DEFAULT_SERVER_URL);
            String prefill = currentServerUrl.isEmpty() ? DEFAULT_SERVER_URL : currentServerUrl;
            input.setText(prefill);
            input.setSelection(prefill.length());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            lp.topMargin = Math.round(12 * getResources().getDisplayMetrics().density);
            input.setLayoutParams(lp);
            container.addView(input);

            AlertDialog.Builder builder = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                    .setTitle("SpotiFree Server URL")
                    .setView(container)
                    .setCancelable(!firstRun)
                    .setPositiveButton("Connect", (dialog, which) -> {
                        String nextUrl = normalizeServerUrl(input.getText().toString());
                        currentServerUrl = nextUrl;
                        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                                .edit()
                                .putString(KEY_SERVER_URL, nextUrl)
                                .apply();
                        loadConfiguredServer();
                    });

            if (!firstRun) {
                builder.setNegativeButton("Cancel", null);
            }
            builder.show();
        });
    }

    private void dispatchNativeEvent(@NonNull String type, @NonNull String detailJson) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__spotifreeNativeEvent && window.__spotifreeNativeEvent("
                    + JSONObject.quote(type) + "," + detailJson + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    @Override
    protected void onDestroy() {
        SpotiFreePlaybackService.setEventListener(null);
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /**
     * JavaScript bridge exposed as window.SpotiFreeAndroid inside the WebView.
     */
    private class SpotiFreeJsBridge {

        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public String getServerUrl() {
            return currentServerUrl;
        }

        @JavascriptInterface
        public void openServerSettings() {
            showServerUrlDialog(false);
        }

        @JavascriptInterface
        public void setCastingActive(boolean active) {
            castingActive = active;
        }

        @JavascriptInterface
        public void haptic(String style) {
            runOnUiThread(() -> {
                if (webView == null) return;
                int feedback;
                if ("heavy".equals(style)) {
                    feedback = HapticFeedbackConstants.LONG_PRESS;
                } else if ("medium".equals(style)) {
                    feedback = HapticFeedbackConstants.CONTEXT_CLICK;
                } else {
                    feedback = HapticFeedbackConstants.CLOCK_TICK;
                }
                webView.performHapticFeedback(feedback);
            });
        }

        @JavascriptInterface
        public void loadTrack(String trackJson, boolean autoPlay, double startSec) {
            runOnUiThread(() -> ensurePlaybackServiceConnected());
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc == null) return;
                try {
                    JSONObject obj = new JSONObject(trackJson);
                    svc.loadTrack(obj, autoPlay, startSec);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setNextTrack(String trackJson) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc == null) return;
                try {
                    if (trackJson == null || trackJson.trim().isEmpty()) {
                        svc.setNextTrack(null);
                    } else {
                        svc.setNextTrack(new JSONObject(trackJson));
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void play() {
            runOnUiThread(() -> ensurePlaybackServiceConnected());
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.play();
            });
        }

        @JavascriptInterface
        public void pause() {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.pause();
            });
        }

        @JavascriptInterface
        public void seekTo(double sec) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.seekTo(sec);
            });
        }

        @JavascriptInterface
        public void setVolume(float vol) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.setVolume(vol);
            });
        }

        @JavascriptInterface
        public void setRepeatTrack(boolean repeatOne) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.setRepeatTrack(repeatOne);
            });
        }

        @JavascriptInterface
        public void setEqualizer(boolean enabled, String bandsJson) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc == null) return;
                try {
                    JSONArray arr = bandsJson != null && !bandsJson.isEmpty()
                            ? new JSONArray(bandsJson)
                            : null;
                    svc.setEqualizer(enabled, arr);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setVolumeNormalization(boolean enabled) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.setVolumeNormalization(enabled);
            });
        }

        @JavascriptInterface
        public void setCrossfadeSec(int sec) {
            SpotiFreePlaybackService.runWhenReady(() -> {
                SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
                if (svc != null) svc.setCrossfadeSec(sec);
            });
        }

        @JavascriptInterface
        public void syncAutoLibrary(String json) {
            if (json == null || json.isEmpty()) return;
            SpotiFreePlaybackService.saveAutoLibraryJson(MainActivity.this, json);
        }

        @JavascriptInterface
        public double getPositionSec() {
            SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
            return svc != null ? svc.getCurrentPositionSec() : 0.0;
        }

        @JavascriptInterface
        public double getDurationSec() {
            SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
            return svc != null ? svc.getDurationSec() : 0.0;
        }

        @JavascriptInterface
        public boolean isPlaying() {
            SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
            return svc != null && svc.isCurrentlyPlaying();
        }

        @JavascriptInterface
        public String getCurrentTrackId() {
            SpotiFreePlaybackService svc = SpotiFreePlaybackService.getInstance();
            return svc != null ? svc.getCurrentTrackId() : "";
        }

        @JavascriptInterface
        public String getDownloadedTrackIds() {
            return SpotiFreePlaybackService.listDownloadedTrackIdsJson(MainActivity.this);
        }

        @JavascriptInterface
        public boolean isTrackDownloaded(String trackId) {
            return SpotiFreePlaybackService.isTrackDownloaded(MainActivity.this, trackId);
        }

        @JavascriptInterface
        public void downloadTrack(String trackId, String url) {
            if (trackId == null || trackId.isEmpty() || url == null || url.isEmpty()) return;
            SpotiFreePlaybackService.downloadTrackAsync(MainActivity.this, trackId, url);
        }

        @JavascriptInterface
        public boolean removeDownloadedTrack(String trackId) {
            if (trackId == null || trackId.isEmpty()) return false;
            return SpotiFreePlaybackService.removeDownloadedTrack(MainActivity.this, trackId);
        }
    }
}
