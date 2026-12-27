package com.spotifree.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.audiofx.Equalizer;
import android.media.audiofx.LoudnessEnhancer;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;

import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Foreground MediaLibraryService backed by AndroidX Media3 ExoPlayer.
 * Features:
 * - Unkillable background playback (FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK + WAKE_MODE_NETWORK)
 * - 512 MB LRU SimpleCache + permanent offline downloads + 3 MB next-track pre-buffering
 * - Hardware 5-band Equalizer + EBU R128 Volume Normalization (attenuation + LoudnessEnhancer)
 * - Dual-deck equal-power Crossfade (0-12s)
 * - Home-screen Player Widget synchronization
 * - Browsable Android Auto MediaLibraryService (Playlists, Liked Songs, Downloaded, All Songs)
 */
@OptIn(markerClass = UnstableApi.class)
public class SpotiFreePlaybackService extends MediaLibraryService {

    public interface PlaybackEventListener {
        void onPlayStateChanged(boolean playing);
        void onTrackTransition(String trackId, boolean autoAdvance);
        void onTrackEnded(String trackId);
        void onRemoteNext();
        void onRemotePrevious();
        void onPlaybackError(String message);
        void onDownloadEvent(String trackId, String status);
    }

    private static final long AUDIO_CACHE_MAX_BYTES = 512L * 1024L * 1024L;
    private static final long PREFETCH_CAP_BYTES = 3L * 1024L * 1024L;
    private static final String AUTO_LIB_PREFS = "spotifree_auto_lib";
    private static final String AUTO_LIB_KEY = "library_json";

    private static final String ROOT_ID = "sf_root";
    private static final String CAT_PLAYLISTS = "sf_cat_playlists";
    private static final String CAT_LIKED = "sf_cat_liked";
    private static final String CAT_DOWNLOADED = "sf_cat_downloaded";
    private static final String CAT_ALL = "sf_cat_all";

    private static volatile SpotiFreePlaybackService instance;
    private static volatile PlaybackEventListener eventListener;
    private static final List<Runnable> pendingCommands = new ArrayList<>();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());

    private static final Object CACHE_LOCK = new Object();
    private static SimpleCache sharedAudioCache;
    private static final ExecutorService downloadExecutor = Executors.newFixedThreadPool(2);
    private static final ExecutorService prefetchExecutor = Executors.newSingleThreadExecutor();
    private static volatile CacheWriter activePrefetchWriter;
    private static volatile AtomicBoolean currentPrefetchCancel = new AtomicBoolean(false);

    private ExoPlayer player;
    private ExoPlayer crossfadePlayer;
    private MediaLibrarySession mediaSession;
    private Equalizer hardwareEq;
    private LoudnessEnhancer loudnessEnhancer;
    private CacheDataSource.Factory cacheDataSourceFactory;

    private boolean eqEnabled = false;
    private final float[] eqBandsDb = new float[]{0f, 0f, 0f, 0f, 0f};
    private static final int[] TARGET_BAND_HZ = new int[]{60, 230, 910, 3600, 14000};

    private float baseVolume = 1.0f;
    private boolean normalizeVolume = true;
    private float currentTrackNormGainDb = 0f;
    private float nextTrackNormGainDb = 0f;

    private int crossfadeSec = 0;
    private boolean crossfadeInProgress = false;
    private Runnable crossfadeStepRunnable;
    @Nullable
    private JSONObject nextTrackObj = null;

    private String currentTitle = "SpotiFree";
    private String currentArtist = "";
    private String currentCoverUrl = "";

    private volatile boolean cachedPlaying = false;
    private volatile long cachedPositionMs = 0L;
    private volatile long cachedDurationMs = 0L;
    private volatile String cachedTrackId = "";
    private volatile long lastSnapshotTimeMs = 0L;

    private final Runnable positionSnapshotTask = new Runnable() {
        @Override
        public void run() {
            if (player != null) {
                cachedPlaying = player.isPlaying();
                cachedPositionMs = Math.max(0L, player.getCurrentPosition());
                long dur = player.getDuration();
                if (dur > 0 && dur != C.TIME_UNSET) {
                    cachedDurationMs = dur;
                }
                MediaItem cur = player.getCurrentMediaItem();
                if (cur != null && cur.mediaId != null) {
                    cachedTrackId = cur.mediaId;
                }
                lastSnapshotTimeMs = System.currentTimeMillis();
                maybeTriggerNativeCrossfade(cachedPositionMs, cachedDurationMs);
            }
            if (instance != null) {
                mainHandler.postDelayed(this, 250L);
            }
        }
    };

    public static void setEventListener(@Nullable PlaybackEventListener listener) {
        eventListener = listener;
    }

    @Nullable
    public static SpotiFreePlaybackService getInstance() {
        return instance;
    }

    public static void runWhenReady(@NonNull Runnable action) {
        mainHandler.post(() -> {
            SpotiFreePlaybackService svc = instance;
            if (svc != null && svc.player != null) {
                action.run();
            } else {
                pendingCommands.add(action);
            }
        });
    }

    public static void saveAutoLibraryJson(@NonNull Context context, @NonNull String json) {
        context.getApplicationContext()
                .getSharedPreferences(AUTO_LIB_PREFS, MODE_PRIVATE)
                .edit()
                .putString(AUTO_LIB_KEY, json)
                .apply();
    }

    public static void handleWidgetAction(@NonNull Context context, @NonNull String action) {
        mainHandler.post(() -> {
            SpotiFreePlaybackService svc = instance;
            if (svc == null || svc.player == null) {
                // Launch app if playback service isn't active yet
                Intent launch = new Intent(context, MainActivity.class);
                launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                context.startActivity(launch);
                return;
            }
            if (SpotiFreeWidgetProvider.ACTION_PLAY_PAUSE.equals(action)) {
                if (svc.player.isPlaying()) {
                    svc.pause();
                } else {
                    svc.play();
                }
            } else if (SpotiFreeWidgetProvider.ACTION_NEXT.equals(action)) {
                svc.handleRemoteSkipNext();
            } else if (SpotiFreeWidgetProvider.ACTION_PREV.equals(action)) {
                svc.handleRemoteSkipPrev();
            }
        });
    }

    private static SimpleCache getOrCreateAudioCache(@NonNull Context context) {
        synchronized (CACHE_LOCK) {
            if (sharedAudioCache == null) {
                File cacheDir = new File(context.getApplicationContext().getCacheDir(), "exo_audio_cache");
                if (!cacheDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    cacheDir.mkdirs();
                }
                LeastRecentlyUsedCacheEvictor evictor = new LeastRecentlyUsedCacheEvictor(AUDIO_CACHE_MAX_BYTES);
                StandaloneDatabaseProvider dbProvider = new StandaloneDatabaseProvider(context.getApplicationContext());
                sharedAudioCache = new SimpleCache(cacheDir, evictor, dbProvider);
            }
            return sharedAudioCache;
        }
    }

    private static File getOfflineDir(@NonNull Context context) {
        File dir = new File(context.getApplicationContext().getFilesDir(), "offline_tracks");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public static File getOfflineTrackFile(@NonNull Context context, @NonNull String trackId) {
        String safe = trackId.replaceAll("[^a-zA-Z0-9_-]", "_");
        return new File(getOfflineDir(context), safe + ".audio");
    }

    public static boolean isTrackDownloaded(@NonNull Context context, @NonNull String trackId) {
        if (trackId == null || trackId.isEmpty()) return false;
        File f = getOfflineTrackFile(context, trackId);
        return f.exists() && f.length() > 0;
    }

    public static String listDownloadedTrackIdsJson(@NonNull Context context) {
        JSONArray arr = new JSONArray();
        File[] files = getOfflineDir(context).listFiles();
        if (files != null) {
            for (File f : files) {
                String name = f.getName();
                if (f.isFile() && f.length() > 0 && name.endsWith(".audio")) {
                    arr.put(name.substring(0, name.length() - ".audio".length()));
                }
            }
        }
        return arr.toString();
    }

    public static void downloadTrackAsync(
            @NonNull Context context,
            @NonNull String trackId,
            @NonNull String urlString
    ) {
        Context appCtx = context.getApplicationContext();
        downloadExecutor.execute(() -> {
            File dest = getOfflineTrackFile(appCtx, trackId);
            if (dest.exists() && dest.length() > 0) {
                PlaybackEventListener l = eventListener;
                if (l != null) l.onDownloadEvent(trackId, "done");
                return;
            }
            File tmp = new File(dest.getParentFile(), dest.getName() + "." + System.currentTimeMillis() + ".tmp");
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlString);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new Exception("HTTP " + code);
                }
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[32768];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                    out.flush();
                }
                if (dest.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dest.delete();
                }
                if (!tmp.renameTo(dest)) {
                    throw new Exception("Rename failed");
                }
                PlaybackEventListener l = eventListener;
                if (l != null) l.onDownloadEvent(trackId, "done");
            } catch (Throwable t) {
                if (tmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }
                PlaybackEventListener l = eventListener;
                if (l != null) l.onDownloadEvent(trackId, "error");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    public static boolean removeDownloadedTrack(@NonNull Context context, @NonNull String trackId) {
        File dest = getOfflineTrackFile(context, trackId);
        return !dest.exists() || dest.delete();
    }

    @Override
    public void onCreate() {
        super.onCreate();

        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000);
        DefaultDataSource.Factory upstreamFactory = new DefaultDataSource.Factory(this, httpFactory);
        SimpleCache audioCache = getOrCreateAudioCache(this);
        cacheDataSourceFactory = new CacheDataSource.Factory()
                .setCache(audioCache)
                .setUpstreamDataSourceFactory(upstreamFactory)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(cacheDataSourceFactory))
                .setAudioAttributes(audioAttributes, /* handleAudioFocus= */ true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                cachedPlaying = isPlaying;
                cachedPositionMs = Math.max(0L, player.getCurrentPosition());
                lastSnapshotTimeMs = System.currentTimeMillis();
                notifyWidget();
                PlaybackEventListener l = eventListener;
                if (l != null) {
                    l.onPlayStateChanged(isPlaying);
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    long dur = player.getDuration();
                    if (dur > 0 && dur != C.TIME_UNSET) {
                        cachedDurationMs = dur;
                    }
                } else if (playbackState == Player.STATE_ENDED) {
                    cachedPlaying = false;
                    notifyWidget();
                    PlaybackEventListener l = eventListener;
                    if (l != null) {
                        l.onTrackEnded(cachedTrackId);
                    }
                }
            }

            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (mediaItem == null) return;
                String nextId = mediaItem.mediaId != null ? mediaItem.mediaId : "";
                cachedTrackId = nextId;
                cachedPositionMs = Math.max(0L, player.getCurrentPosition());
                lastSnapshotTimeMs = System.currentTimeMillis();
                syncMetaFromMediaItem(mediaItem);

                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                    currentTrackNormGainDb = nextTrackNormGainDb;
                    nextTrackNormGainDb = 0f;
                    nextTrackObj = null;
                    applyEffectiveVolumeAndNormalization();

                    int idx = player.getCurrentMediaItemIndex();
                    if (idx > 0) {
                        player.removeMediaItems(0, idx);
                    }
                    PlaybackEventListener l = eventListener;
                    if (l != null) {
                        l.onTrackTransition(nextId, true);
                    }
                }
                notifyWidget();
            }

            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                attachAudioEffects(audioSessionId);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                PlaybackEventListener l = eventListener;
                if (l != null) {
                    l.onPlaybackError(error.getMessage() != null ? error.getMessage() : "Playback error");
                }
            }
        });

        attachAudioEffects(player.getAudioSessionId());

        ForwardingPlayer sessionPlayer = new ForwardingPlayer(player) {
            @Override
            public boolean isCommandAvailable(int command) {
                if (command == COMMAND_SEEK_TO_NEXT
                        || command == COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                        || command == COMMAND_SEEK_TO_PREVIOUS
                        || command == COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) {
                    return true;
                }
                return super.isCommandAvailable(command);
            }

            @NonNull
            @Override
            public Commands getAvailableCommands() {
                return super.getAvailableCommands()
                        .buildUpon()
                        .add(COMMAND_SEEK_TO_NEXT)
                        .add(COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                        .add(COMMAND_SEEK_TO_PREVIOUS)
                        .add(COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                        .build();
            }

            @Override
            public boolean hasNextMediaItem() {
                return true;
            }

            @Override
            public boolean hasPreviousMediaItem() {
                return true;
            }

            @Override
            public void seekToNext() {
                handleRemoteSkipNext();
            }

            @Override
            public void seekToNextMediaItem() {
                handleRemoteSkipNext();
            }

            @Override
            public void seekToPrevious() {
                handleRemoteSkipPrev();
            }

            @Override
            public void seekToPreviousMediaItem() {
                handleRemoteSkipPrev();
            }
        };

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivity = PendingIntent.getActivity(
                this,
                0,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        MediaLibrarySession.Callback libraryCallback = new MediaLibrarySession.Callback() {
            @NonNull
            @Override
            public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(
                    @NonNull MediaLibrarySession session,
                    @NonNull MediaSession.ControllerInfo browser,
                    @Nullable LibraryParams params
            ) {
                MediaItem root = new MediaItem.Builder()
                        .setMediaId(ROOT_ID)
                        .setMediaMetadata(new MediaMetadata.Builder()
                                .setTitle("SpotiFree")
                                .setIsBrowsable(true)
                                .setIsPlayable(false)
                                .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
                                .build())
                        .build();
                return Futures.immediateFuture(LibraryResult.ofItem(root, params));
            }

            @NonNull
            @Override
            public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(
                    @NonNull MediaLibrarySession session,
                    @NonNull MediaSession.ControllerInfo browser,
                    @NonNull String parentId,
                    int page,
                    int pageSize,
                    @Nullable LibraryParams params
            ) {
                List<MediaItem> children = buildAutoChildren(parentId);
                return Futures.immediateFuture(LibraryResult.ofItemList(ImmutableList.copyOf(children), params));
            }

            @NonNull
            @Override
            public ListenableFuture<LibraryResult<MediaItem>> onGetItem(
                    @NonNull MediaLibrarySession session,
                    @NonNull MediaSession.ControllerInfo browser,
                    @NonNull String mediaId
            ) {
                MediaItem found = resolveAutoMediaItem(mediaId);
                if (found != null) {
                    return Futures.immediateFuture(LibraryResult.ofItem(found, null));
                }
                return Futures.immediateFuture(LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE));
            }

            @NonNull
            @Override
            public ListenableFuture<List<MediaItem>> onAddMediaItems(
                    @NonNull MediaSession mediaSession,
                    @NonNull MediaSession.ControllerInfo controller,
                    @NonNull List<MediaItem> mediaItems
            ) {
                List<MediaItem> resolved = new ArrayList<>();
                for (MediaItem item : mediaItems) {
                    if (item.localConfiguration != null) {
                        resolved.add(item);
                    } else {
                        MediaItem full = resolveAutoMediaItem(item.mediaId);
                        if (full != null) {
                            resolved.add(full);
                        }
                    }
                }
                return Futures.immediateFuture(resolved);
            }
        };

        mediaSession = new MediaLibrarySession.Builder(this, sessionPlayer, libraryCallback)
                .setSessionActivity(sessionActivity)
                .build();

        instance = this;
        mainHandler.post(positionSnapshotTask);

        List<Runnable> toRun = new ArrayList<>(pendingCommands);
        pendingCommands.clear();
        for (Runnable r : toRun) {
            r.run();
        }
    }

    // --- Android Auto Browsable Library Helpers ---

    @Nullable
    private JSONObject readAutoLibrary() {
        try {
            SharedPreferences prefs = getSharedPreferences(AUTO_LIB_PREFS, MODE_PRIVATE);
            String raw = prefs.getString(AUTO_LIB_KEY, "");
            if (raw == null || raw.isEmpty()) return null;
            return new JSONObject(raw);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private MediaItem buildBrowsableFolder(String id, String title, int mediaType) {
        return new MediaItem.Builder()
                .setMediaId(id)
                .setMediaMetadata(new MediaMetadata.Builder()
                        .setTitle(title)
                        .setIsBrowsable(true)
                        .setIsPlayable(false)
                        .setMediaType(mediaType)
                        .build())
                .build();
    }

    private List<MediaItem> buildAutoChildren(String parentId) {
        List<MediaItem> out = new ArrayList<>();
        if (ROOT_ID.equals(parentId)) {
            out.add(buildBrowsableFolder(CAT_PLAYLISTS, "Playlists", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS));
            out.add(buildBrowsableFolder(CAT_LIKED, "Liked Songs", MediaMetadata.MEDIA_TYPE_PLAYLIST));
            out.add(buildBrowsableFolder(CAT_DOWNLOADED, "Downloaded", MediaMetadata.MEDIA_TYPE_PLAYLIST));
            out.add(buildBrowsableFolder(CAT_ALL, "All Songs", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED));
            return out;
        }

        JSONObject lib = readAutoLibrary();
        if (lib == null) return out;

        JSONArray tracksArr = lib.optJSONArray("tracks");
        Map<String, JSONObject> trackById = new HashMap<>();
        if (tracksArr != null) {
            for (int i = 0; i < tracksArr.length(); i++) {
                JSONObject t = tracksArr.optJSONObject(i);
                if (t != null) {
                    trackById.put(t.optString("id", ""), t);
                }
            }
        }

        if (CAT_PLAYLISTS.equals(parentId)) {
            JSONArray pls = lib.optJSONArray("playlists");
            if (pls != null) {
                for (int i = 0; i < pls.length(); i++) {
                    JSONObject pl = pls.optJSONObject(i);
                    if (pl == null) continue;
                    String pid = pl.optString("id", "");
                    String title = pl.optString("title", "Playlist");
                    out.add(buildBrowsableFolder("pl:" + pid, title, MediaMetadata.MEDIA_TYPE_PLAYLIST));
                }
            }
            return out;
        }

        if (CAT_LIKED.equals(parentId)) {
            JSONArray liked = lib.optJSONArray("likedTrackIds");
            if (liked != null) {
                for (int i = 0; i < liked.length(); i++) {
                    JSONObject t = trackById.get(liked.optString(i, ""));
                    if (t != null) out.add(buildMediaItem(t));
                }
            }
            return out;
        }

        if (CAT_DOWNLOADED.equals(parentId)) {
            Set<String> dlIds = new HashSet<>();
            File[] files = getOfflineDir(this).listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.isFile() && f.length() > 0 && f.getName().endsWith(".audio")) {
                        dlIds.add(f.getName().substring(0, f.getName().length() - ".audio".length()));
                    }
                }
            }
            if (tracksArr != null) {
                for (int i = 0; i < tracksArr.length(); i++) {
                    JSONObject t = tracksArr.optJSONObject(i);
                    if (t != null && dlIds.contains(t.optString("id", ""))) {
                        out.add(buildMediaItem(t));
                    }
                }
            }
            return out;
        }

        if (CAT_ALL.equals(parentId)) {
            if (tracksArr != null) {
                for (int i = 0; i < Math.min(tracksArr.length(), 200); i++) {
                    JSONObject t = tracksArr.optJSONObject(i);
                    if (t != null) out.add(buildMediaItem(t));
                }
            }
            return out;
        }

        if (parentId.startsWith("pl:")) {
            String targetPlId = parentId.substring(3);
            JSONArray pls = lib.optJSONArray("playlists");
            if (pls != null) {
                for (int i = 0; i < pls.length(); i++) {
                    JSONObject pl = pls.optJSONObject(i);
                    if (pl != null && targetPlId.equals(pl.optString("id", ""))) {
                        JSONArray tids = pl.optJSONArray("trackIds");
                        if (tids != null) {
                            for (int j = 0; j < tids.length(); j++) {
                                JSONObject t = trackById.get(tids.optString(j, ""));
                                if (t != null) out.add(buildMediaItem(t));
                            }
                        }
                        break;
                    }
                }
            }
        }
        return out;
    }

    @Nullable
    private MediaItem resolveAutoMediaItem(String mediaId) {
        if (mediaId == null || mediaId.isEmpty()) return null;
        JSONObject lib = readAutoLibrary();
        if (lib == null) return null;
        JSONArray tracksArr = lib.optJSONArray("tracks");
        if (tracksArr != null) {
            for (int i = 0; i < tracksArr.length(); i++) {
                JSONObject t = tracksArr.optJSONObject(i);
                if (t != null && mediaId.equals(t.optString("id", ""))) {
                    return buildMediaItem(t);
                }
            }
        }
        return null;
    }

    private void syncMetaFromMediaItem(@NonNull MediaItem item) {
        MediaMetadata m = item.mediaMetadata;
        if (m.title != null) currentTitle = m.title.toString();
        if (m.artist != null) currentArtist = m.artist.toString();
        currentCoverUrl = m.artworkUri != null ? m.artworkUri.toString() : "";
    }

    private void notifyWidget() {
        SpotiFreeWidgetProvider.updateAllWidgets(
                this,
                currentTitle,
                currentArtist,
                currentCoverUrl,
                cachedPlaying
        );
    }

    private void handleRemoteSkipNext() {
        PlaybackEventListener l = eventListener;
        if (l != null) {
            l.onRemoteNext();
        } else if (player != null && player.hasNextMediaItem()) {
            player.seekToNextMediaItem();
        }
    }

    private void handleRemoteSkipPrev() {
        PlaybackEventListener l = eventListener;
        if (l != null) {
            l.onRemotePrevious();
        } else if (player != null) {
            player.seekTo(0L);
        }
    }

    @Nullable
    @Override
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        cancelActivePrefetch();
        cancelNativeCrossfade();
        mainHandler.removeCallbacks(positionSnapshotTask);
        releaseAudioEffects();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }

    private MediaItem buildMediaItem(@NonNull JSONObject obj) {
        String id = obj.optString("id", "");
        String url = obj.optString("url", "");
        String title = obj.optString("title", "SpotiFree");
        String artist = obj.optString("artist", "");
        String album = obj.optString("album", "");
        String coverUrl = obj.optString("coverUrl", "");

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .setTitle(title)
                .setArtist(artist)
                .setAlbumTitle(album)
                .setIsBrowsable(false)
                .setIsPlayable(true)
                .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC);
        if (!coverUrl.isEmpty()) {
            meta.setArtworkUri(Uri.parse(coverUrl));
        }

        File offlineFile = getOfflineTrackFile(this, id);
        Uri playUri = (offlineFile.exists() && offlineFile.length() > 0)
                ? Uri.fromFile(offlineFile)
                : Uri.parse(url);

        return new MediaItem.Builder()
                .setMediaId(id)
                .setUri(playUri)
                .setMediaMetadata(meta.build())
                .build();
    }

    private void cancelActivePrefetch() {
        currentPrefetchCancel.set(true);
        CacheWriter w = activePrefetchWriter;
        if (w != null) {
            try {
                w.cancel();
            } catch (Throwable ignored) {
            }
        }
    }

    private void startPrefetchForNext(@NonNull String trackId, @NonNull String url) {
        cancelActivePrefetch();
        if (url.isEmpty() || url.startsWith("file:") || isTrackDownloaded(this, trackId)) {
            return;
        }
        if (cacheDataSourceFactory == null) return;

        final AtomicBoolean cancelFlag = new AtomicBoolean(false);
        currentPrefetchCancel = cancelFlag;
        final CacheDataSource.Factory factory = cacheDataSourceFactory;

        prefetchExecutor.execute(() -> {
            if (cancelFlag.get()) return;
            try {
                DataSpec spec = new DataSpec.Builder()
                        .setUri(Uri.parse(url))
                        .setPosition(0)
                        .setLength(C.LENGTH_UNSET)
                        .build();
                CacheDataSource ds = factory.createDataSourceForDownloading();
                final CacheWriter[] holder = new CacheWriter[1];
                CacheWriter writer = new CacheWriter(
                        ds,
                        spec,
                        /* temporaryBuffer= */ null,
                        (requestLength, bytesCached, newBytesCached) -> {
                            if (bytesCached >= PREFETCH_CAP_BYTES && holder[0] != null) {
                                cancelFlag.set(true);
                                holder[0].cancel();
                            }
                        }
                );
                holder[0] = writer;
                activePrefetchWriter = writer;
                if (!cancelFlag.get()) {
                    writer.cache();
                }
            } catch (Throwable ignored) {
            } finally {
                if (cancelFlag == currentPrefetchCancel) {
                    activePrefetchWriter = null;
                }
            }
        });
    }

    // --- Dual-Deck Equal-Power Native Crossfade ---

    private void cancelNativeCrossfade() {
        crossfadeInProgress = false;
        if (crossfadeStepRunnable != null) {
            mainHandler.removeCallbacks(crossfadeStepRunnable);
            crossfadeStepRunnable = null;
        }
        if (crossfadePlayer != null) {
            try {
                crossfadePlayer.stop();
                crossfadePlayer.release();
            } catch (Throwable ignored) {
            }
            crossfadePlayer = null;
        }
        applyEffectiveVolumeAndNormalization();
    }

    private void maybeTriggerNativeCrossfade(long posMs, long durMs) {
        if (crossfadeSec <= 0
                || crossfadeInProgress
                || player == null
                || !player.isPlaying()
                || player.getRepeatMode() == Player.REPEAT_MODE_ONE
                || nextTrackObj == null) {
            return;
        }
        long fadeWindowMs = crossfadeSec * 1000L;
        if (durMs <= fadeWindowMs + 2000L) return;
        long remainingMs = durMs - posMs;
        if (remainingMs <= 450L || remainingMs > fadeWindowMs) return;

        final JSONObject incomingObj = nextTrackObj;
        final String incomingId = incomingObj.optString("id", "");
        if (incomingId.isEmpty()) return;

        crossfadeInProgress = true;
        final MediaItem incomingItem = buildMediaItem(incomingObj);
        final float incomingNormDb = clampGainDb((float) incomingObj.optDouble("normGainDb", 0.0));
        final float outBase = computeNormalizedLinearVolume(currentTrackNormGainDb);
        final float inBase = computeNormalizedLinearVolume(incomingNormDb);

        crossfadePlayer = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(cacheDataSourceFactory))
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();
        crossfadePlayer.setVolume(0f);
        crossfadePlayer.setMediaItem(incomingItem, 0L);
        crossfadePlayer.prepare();
        crossfadePlayer.play();

        final long startTimeMs = System.currentTimeMillis();
        final long fadeDurMs = Math.max(400L, remainingMs - 150L);

        crossfadeStepRunnable = new Runnable() {
            @Override
            public void run() {
                if (!crossfadeInProgress || crossfadePlayer == null || player == null) {
                    cancelNativeCrossfade();
                    return;
                }
                float p = Math.min(1f, (System.currentTimeMillis() - startTimeMs) / (float) fadeDurMs);
                float outGain = (float) Math.cos(p * Math.PI * 0.5);
                float inGain = (float) Math.sin(p * Math.PI * 0.5);

                player.setVolume(Math.max(0f, Math.min(1f, outBase * outGain)));
                crossfadePlayer.setVolume(Math.max(0f, Math.min(1f, inBase * inGain)));

                if (p >= 1f) {
                    long handoffPosMs = Math.max(0L, crossfadePlayer.getCurrentPosition());
                    cancelNativeCrossfade();

                    currentTrackNormGainDb = incomingNormDb;
                    nextTrackNormGainDb = 0f;
                    nextTrackObj = null;
                    cachedTrackId = incomingId;
                    cachedPositionMs = handoffPosMs;
                    syncMetaFromMediaItem(incomingItem);

                    player.setMediaItem(incomingItem, handoffPosMs);
                    player.prepare();
                    player.play();
                    applyEffectiveVolumeAndNormalization();
                    notifyWidget();

                    PlaybackEventListener l = eventListener;
                    if (l != null) {
                        l.onTrackTransition(incomingId, true);
                    }
                    return;
                }
                mainHandler.postDelayed(this, 50L);
            }
        };
        mainHandler.postDelayed(crossfadeStepRunnable, 50L);
    }

    public void loadTrack(@NonNull JSONObject trackObj, boolean autoPlay, double startSec) {
        if (player == null) return;
        cancelNativeCrossfade();

        String id = trackObj.optString("id", "");
        String url = trackObj.optString("url", "");
        if (url.isEmpty() && !isTrackDownloaded(this, id)) return;

        currentTrackNormGainDb = clampGainDb((float) trackObj.optDouble("normGainDb", 0.0));
        long startMs = Math.max(0L, Math.round(startSec * 1000.0));
        MediaItem current = player.getCurrentMediaItem();
        boolean sameLoaded = current != null && id.equals(current.mediaId);

        if (sameLoaded) {
            if (startMs > 0 && Math.abs(player.getCurrentPosition() - startMs) > 1000L) {
                player.seekTo(startMs);
                cachedPositionMs = startMs;
            }
            applyEffectiveVolumeAndNormalization();
            if (autoPlay) {
                player.play();
            } else {
                player.pause();
            }
            notifyWidget();
            return;
        }

        MediaItem item = buildMediaItem(trackObj);
        cachedTrackId = id;
        cachedPositionMs = startMs;
        double durSec = trackObj.optDouble("durationSec", 0.0);
        cachedDurationMs = durSec > 0 ? Math.round(durSec * 1000.0) : 0L;
        lastSnapshotTimeMs = System.currentTimeMillis();
        syncMetaFromMediaItem(item);

        player.setMediaItem(item, startMs);
        player.prepare();
        applyEffectiveVolumeAndNormalization();
        player.setPlayWhenReady(autoPlay);
        notifyWidget();
    }

    public void setNextTrack(@Nullable JSONObject nextObj) {
        if (player == null || player.getMediaItemCount() == 0) return;
        int curIdx = player.getCurrentMediaItemIndex();
        if (curIdx > 0) {
            player.removeMediaItems(0, curIdx);
        }
        int count = player.getMediaItemCount();
        if (nextObj == null || (nextObj.optString("url", "").isEmpty()
                && !isTrackDownloaded(this, nextObj.optString("id", "")))) {
            nextTrackObj = null;
            nextTrackNormGainDb = 0f;
            cancelActivePrefetch();
            if (count > 1) {
                player.removeMediaItems(1, count);
            }
            return;
        }

        nextTrackObj = nextObj;
        nextTrackNormGainDb = clampGainDb((float) nextObj.optDouble("normGainDb", 0.0));
        MediaItem nextItem = buildMediaItem(nextObj);
        if (count > 1) {
            MediaItem existingNext = player.getMediaItemAt(1);
            if (!existingNext.mediaId.equals(nextItem.mediaId)) {
                player.replaceMediaItem(1, nextItem);
            }
            if (count > 2) {
                player.removeMediaItems(2, count);
            }
        } else {
            player.addMediaItem(nextItem);
        }

        startPrefetchForNext(nextObj.optString("id", ""), nextObj.optString("url", ""));
    }

    public void play() {
        if (player != null) {
            if (player.getPlaybackState() == Player.STATE_ENDED) {
                player.seekTo(0L);
            } else if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
                player.prepare();
            }
            player.play();
        }
    }

    public void pause() {
        cancelNativeCrossfade();
        if (player != null) {
            player.pause();
        }
    }

    public void seekTo(double sec) {
        cancelNativeCrossfade();
        if (player != null) {
            long ms = Math.max(0L, Math.round(sec * 1000.0));
            player.seekTo(ms);
            cachedPositionMs = ms;
            lastSnapshotTimeMs = System.currentTimeMillis();
        }
    }

    public void setVolume(float vol) {
        baseVolume = Math.max(0f, Math.min(1f, vol));
        if (!crossfadeInProgress) {
            applyEffectiveVolumeAndNormalization();
        }
    }

    public void setVolumeNormalization(boolean enabled) {
        normalizeVolume = enabled;
        if (!crossfadeInProgress) {
            applyEffectiveVolumeAndNormalization();
        }
    }

    public void setCrossfadeSec(int sec) {
        crossfadeSec = Math.max(0, Math.min(12, sec));
        if (crossfadeSec == 0) {
            cancelNativeCrossfade();
        }
    }

    public void setRepeatTrack(boolean repeatOne) {
        if (player != null) {
            player.setRepeatMode(repeatOne ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
        }
    }

    public void setEqualizer(boolean enabled, @Nullable JSONArray bands) {
        eqEnabled = enabled;
        if (bands != null) {
            for (int i = 0; i < Math.min(bands.length(), eqBandsDb.length); i++) {
                float db = (float) bands.optDouble(i, 0.0);
                eqBandsDb[i] = Math.max(-12f, Math.min(12f, db));
            }
        }
        applyEqualizerSettings();
    }

    private float clampGainDb(float db) {
        return Math.max(-12f, Math.min(6f, db));
    }

    private float computeNormalizedLinearVolume(float gainDb) {
        if (!normalizeVolume || gainDb >= 0f) {
            return baseVolume;
        }
        float atten = (float) Math.pow(10.0, gainDb / 20.0);
        return Math.max(0f, Math.min(1f, baseVolume * atten));
    }

    private void applyEffectiveVolumeAndNormalization() {
        if (player != null) {
            player.setVolume(computeNormalizedLinearVolume(currentTrackNormGainDb));
        }
        if (loudnessEnhancer != null) {
            try {
                if (normalizeVolume && currentTrackNormGainDb > 0.2f && baseVolume > 0f) {
                    int gainMb = Math.round(Math.min(6f, currentTrackNormGainDb) * 100f);
                    loudnessEnhancer.setTargetGain(gainMb);
                    loudnessEnhancer.setEnabled(true);
                } else {
                    loudnessEnhancer.setTargetGain(0);
                    loudnessEnhancer.setEnabled(false);
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private void attachAudioEffects(int audioSessionId) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId == 0) return;
        releaseAudioEffects();
        try {
            hardwareEq = new Equalizer(0, audioSessionId);
            applyEqualizerSettings();
        } catch (Throwable ignored) {
            hardwareEq = null;
        }
        try {
            loudnessEnhancer = new LoudnessEnhancer(audioSessionId);
            applyEffectiveVolumeAndNormalization();
        } catch (Throwable ignored) {
            loudnessEnhancer = null;
        }
    }

    private void applyEqualizerSettings() {
        if (hardwareEq == null) return;
        try {
            hardwareEq.setEnabled(eqEnabled);
            if (!eqEnabled) return;
            short[] range = hardwareEq.getBandLevelRange();
            short minMb = range[0];
            short maxMb = range[1];
            short numBands = hardwareEq.getNumberOfBands();
            for (short b = 0; b < numBands; b++) {
                int centerHz = hardwareEq.getCenterFreq(b) / 1000;
                int nearestIdx = 0;
                int bestDiff = Integer.MAX_VALUE;
                for (int i = 0; i < TARGET_BAND_HZ.length; i++) {
                    int diff = Math.abs(centerHz - TARGET_BAND_HZ[i]);
                    if (diff < bestDiff) {
                        bestDiff = diff;
                        nearestIdx = i;
                    }
                }
                int targetMb = Math.round(eqBandsDb[nearestIdx] * 100f);
                short clamped = (short) Math.max(minMb, Math.min(maxMb, targetMb));
                hardwareEq.setBandLevel(b, clamped);
            }
        } catch (Throwable ignored) {
        }
    }

    private void releaseAudioEffects() {
        if (hardwareEq != null) {
            try {
                hardwareEq.release();
            } catch (Throwable ignored) {
            }
            hardwareEq = null;
        }
        if (loudnessEnhancer != null) {
            try {
                loudnessEnhancer.release();
            } catch (Throwable ignored) {
            }
            loudnessEnhancer = null;
        }
    }

    public double getCurrentPositionSec() {
        long base = cachedPositionMs;
        if (cachedPlaying && lastSnapshotTimeMs > 0) {
            long elapsed = Math.max(0L, System.currentTimeMillis() - lastSnapshotTimeMs);
            base += Math.min(elapsed, 600L);
        }
        if (cachedDurationMs > 0 && base > cachedDurationMs) {
            base = cachedDurationMs;
        }
        return base / 1000.0;
    }

    public double getDurationSec() {
        return cachedDurationMs / 1000.0;
    }

    public boolean isCurrentlyPlaying() {
        return cachedPlaying;
    }

    public String getCurrentTrackId() {
        return cachedTrackId;
    }
}
