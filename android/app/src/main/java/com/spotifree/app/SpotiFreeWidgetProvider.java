package com.spotifree.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.widget.RemoteViews;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Compact dark Spotify-style Android Home-Screen Player Widget.
 * Displays album cover art, track title/artist, and Prev / Play-Pause / Next controls
 * wired directly to SpotiFreePlaybackService.
 */
public class SpotiFreeWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_PREV = "com.spotifree.app.WIDGET_PREV";
    public static final String ACTION_PLAY_PAUSE = "com.spotifree.app.WIDGET_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.spotifree.app.WIDGET_NEXT";

    private static final String WIDGET_PREFS = "spotifree_widget_state";
    private static final ExecutorService coverExecutor = Executors.newSingleThreadExecutor();
    private static volatile String lastCoverUrl = "";
    private static volatile Bitmap lastCoverBitmap = null;

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        SharedPreferences prefs = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE);
        String title = prefs.getString("title", "SpotiFree");
        String artist = prefs.getString("artist", "Tap to play music");
        String coverUrl = prefs.getString("coverUrl", "");
        boolean playing = prefs.getBoolean("playing", false);
        pushViews(context, appWidgetManager, appWidgetIds, title, artist, coverUrl, playing);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (ACTION_PREV.equals(action) || ACTION_PLAY_PAUSE.equals(action) || ACTION_NEXT.equals(action)) {
            SpotiFreePlaybackService.handleWidgetAction(context, action);
        }
    }

    public static void updateAllWidgets(
            @NonNull Context context,
            @NonNull String title,
            @NonNull String artist,
            @Nullable String coverUrl,
            boolean playing
    ) {
        Context appCtx = context.getApplicationContext();
        String safeCover = coverUrl != null ? coverUrl : "";
        appCtx.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString("title", title)
                .putString("artist", artist)
                .putString("coverUrl", safeCover)
                .putBoolean("playing", playing)
                .apply();

        AppWidgetManager mgr = AppWidgetManager.getInstance(appCtx);
        ComponentName cn = new ComponentName(appCtx, SpotiFreeWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        if (ids == null || ids.length == 0) return;

        pushViews(appCtx, mgr, ids, title, artist, safeCover, playing);

        if (!safeCover.isEmpty() && !safeCover.equals(lastCoverUrl)) {
            coverExecutor.execute(() -> {
                Bitmap bmp = fetchSmallBitmap(safeCover);
                if (bmp != null) {
                    lastCoverUrl = safeCover;
                    lastCoverBitmap = bmp;
                    AppWidgetManager m2 = AppWidgetManager.getInstance(appCtx);
                    int[] ids2 = m2.getAppWidgetIds(cn);
                    if (ids2 != null && ids2.length > 0) {
                        pushViews(appCtx, m2, ids2, title, artist, safeCover, playing);
                    }
                }
            });
        }
    }

    private static void pushViews(
            Context context,
            AppWidgetManager mgr,
            int[] ids,
            String title,
            String artist,
            String coverUrl,
            boolean playing
    ) {
        for (int appWidgetId : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_player);
            views.setTextViewText(R.id.widgetTitle, title.isEmpty() ? "SpotiFree" : title);
            views.setTextViewText(R.id.widgetArtist, artist.isEmpty() ? "Tap to open" : artist);
            views.setImageViewResource(
                    R.id.widgetPlayPause,
                    playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
            );

            if (!coverUrl.isEmpty() && coverUrl.equals(lastCoverUrl) && lastCoverBitmap != null) {
                views.setImageViewBitmap(R.id.widgetCover, lastCoverBitmap);
            } else {
                views.setImageViewResource(R.id.widgetCover, R.mipmap.ic_launcher);
            }

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openPi = PendingIntent.getActivity(
                    context,
                    10,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widgetCover, openPi);
            views.setOnClickPendingIntent(R.id.widgetMeta, openPi);

            views.setOnClickPendingIntent(R.id.widgetPrev, broadcastPi(context, ACTION_PREV, 11));
            views.setOnClickPendingIntent(R.id.widgetPlayPause, broadcastPi(context, ACTION_PLAY_PAUSE, 12));
            views.setOnClickPendingIntent(R.id.widgetNext, broadcastPi(context, ACTION_NEXT, 13));

            mgr.updateAppWidget(appWidgetId, views);
        }
    }

    private static PendingIntent broadcastPi(Context context, String action, int reqCode) {
        Intent i = new Intent(context, SpotiFreeWidgetProvider.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(
                context,
                reqCode,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Nullable
    private static Bitmap fetchSmallBitmap(String urlStr) {
        HttpURLConnection conn = null;
        try {
            String target = urlStr.contains("size=")
                    ? urlStr
                    : (urlStr.contains("?") ? urlStr + "&size=sm" : urlStr + "?size=sm");
            conn = (HttpURLConnection) new URL(target).openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                try (InputStream in = conn.getInputStream()) {
                    Bitmap raw = BitmapFactory.decodeStream(in);
                    if (raw == null) return null;
                    return Bitmap.createScaledBitmap(raw, 128, 128, true);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }
}
