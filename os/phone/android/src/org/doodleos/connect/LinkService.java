package org.doodleos.connect;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.StatFs;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Keeps the link alive in the background, from when the phone starts, and does what the computer asks for. */
public final class LinkService extends Service implements Core.Ears {
    static final String QUIET = "link", NEWS = "news";
    static LinkService me;                                                    // there's only one
    static Runnable onChange = () -> { };                                     // the window, when it's open
    static Heard onAi = (n, t) -> { };
    interface Heard { void piece(String n, String t); }

    Core core;
    Handler main;
    final JSONObject media = new JSONObject();                                // what plays on the computer
    private final List<String> received = new ArrayList<>();
    private Ringtone ringing;
    private ConnectivityManager.NetworkCallback net;
    private ContentObserver pics;
    private Mirror mirror;
    private int battery = -1, level = -1;
    private boolean charging, plugged;

    static void start(Context c) { if (Core.get(c).prefs.getBoolean("on", true)) c.startForegroundService(new Intent(c, LinkService.class)); }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        me = this;
        main = new Handler(Looper.getMainLooper());
        core = Core.get(this);
        core.ears = this;
        NotificationManager m = getSystemService(NotificationManager.class);
        NotificationChannel q = new NotificationChannel(QUIET, "Runs in the background", NotificationManager.IMPORTANCE_MIN), n = new NotificationChannel(NEWS, "From the computer", NotificationManager.IMPORTANCE_HIGH);
        q.setShowBadge(false);
        m.createNotificationChannel(q);
        m.createNotificationChannel(n);
        foreground(false);
        core.pool.execute(core::start);
        IntentFilter f = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        registerReceiver(news, f);
        net = new ConnectivityManager.NetworkCallback() {                     // another Wi-Fi, or back in this one: call straight away
            @Override public void onAvailable(Network n) { main.postDelayed(() -> core.pool.execute(core::callOut), 1500); }
        };
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(net);
        getSystemService(ClipboardManager.class).addPrimaryClipChangedListener(this::copied);
        pics = new ContentObserver(main) { @Override public void onChange(boolean self) { main.removeCallbacks(sendPhotos); main.postDelayed(sendPhotos, 4000); } };
        getContentResolver().registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, pics);
        wake();
    }

    @Override public int onStartCommand(Intent i, int f, int id) {
        if (i != null && "wake".equals(i.getAction())) { core.pool.execute(() -> { core.start(); if (core.here() == null) core.callOut(); }); wake(); }
        return START_STICKY;
    }

    /** Every ten minutes or so, also while the phone sleeps: is the link still there? */
    private void wake() {
        PendingIntent p = PendingIntent.getForegroundService(this, 1, new Intent(this, LinkService.class).setAction("wake"), PendingIntent.FLAG_IMMUTABLE);
        getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, android.os.SystemClock.elapsedRealtime() + 600000, p);
    }

    @Override public void onDestroy() {
        unregisterReceiver(news);
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(net);
        getContentResolver().unregisterContentObserver(pics);
        if (mirror != null) mirror.stop();
        core.ears = null;
        core.pool.execute(core::stop);
        me = null;
    }

    void refresh() { main.post(() -> { if (me == this) foreground(mirror != null); }); changed(); }
    void foreground(boolean screen) {
        Core.Link x = core.here();
        Notification.Builder n = new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.small).setColor(0xFF403A1B).setOngoing(true).setShowWhen(false)
                .setContentTitle(x != null ? "Connected to " + x.name() : "Looking for your computer").setContentText(screen ? "Your screen shows on the computer" : null)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Main.class), PendingIntent.FLAG_IMMUTABLE));
        JSONObject o = now;
        if (x == null) now = null;
        else if (o != null && !screen) {                                       // what's open on the computer, one tap away
            n.setContentText("Open there: " + o.optString("title"));
            n.addAction(new Notification.Action.Builder(null, "Open here", PendingIntent.getActivity(this, 11, new Intent(this, Step.class).setAction("now").putExtra("now", o.toString()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
        }
        if (x != null && want("clipboard") && (Clips.me == null || Build.VERSION.SDK_INT < 33)) n.addAction(new Notification.Action.Builder(null, "Send clipboard", PendingIntent.getActivity(this, 10, new Intent(this, Step.class).setAction("clip").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)).build());
        startForeground(1, n.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | (screen ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION : 0));
    }

    void say(int id, String title, String text, PendingIntent tap) {
        Notification.Builder b = new Notification.Builder(this, NEWS).setSmallIcon(R.drawable.small).setColor(0xFF403A1B).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true);
        if (tap != null) b.setContentIntent(tap);
        getSystemService(NotificationManager.class).notify(id, b.build());
    }

    private final BroadcastReceiver news = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            if (Intent.ACTION_SCREEN_ON.equals(i.getAction())) { if (core.here() == null) core.pool.execute(core::callOut); return; }
            if (!Intent.ACTION_BATTERY_CHANGED.equals(i.getAction())) return;
            level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) * 100 / Math.max(1, i.getIntExtra(BatteryManager.EXTRA_SCALE, 100));
            plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0;
            if (level != battery || plugged != charging) { battery = level; charging = plugged; core.pool.execute(() -> { sendBattery(); sendInfo(); }); }
        }
    };

    // ------------------------------------------------------------ sending, to the computer that's there
    boolean send(String kind, JSONObject b) {
        Core.Link x = core.here();
        if (x == null) return false;
        try { x.send(kind, b); return true; } catch (IOException e) { x.close(); return false; }
    }
    boolean want(String k) { return core.prefs.getBoolean("do_" + k, true); }

    private void sendBattery() {
        try { if (level >= 0) send("battery", new JSONObject().put("currentCharge", level).put("isCharging", plugged).put("thresholdEvent", level <= 15 && !plugged ? 1 : 0)); } catch (Exception e) { Log.w(Core.TAG, e); }
    }

    void sendInfo() {
        try {
            StatFs f = new StatFs(Environment.getDataDirectory().getPath());
            AudioManager a = getSystemService(AudioManager.class);
            AlarmManager.AlarmClockInfo al = getSystemService(AlarmManager.class).getNextAlarmClock();
            NotificationManager n = getSystemService(NotificationManager.class);
            send("event", new JSONObject().put("what", "info").put("free", f.getAvailableBytes()).put("size", f.getTotalBytes()).put("network", core.network())
                    .put("volume", 100 * a.getStreamVolume(AudioManager.STREAM_MUSIC) / Math.max(1, a.getStreamMaxVolume(AudioManager.STREAM_MUSIC)))
                    .put("quiet", n.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL).put("torch", Doing.torch).put("alarm", al == null ? 0 : al.getTriggerTime() / 1000));
        } catch (Exception e) { Log.w(Core.TAG, e); }
    }

    // ------------------------------------------------------------ from the link
    @Override public void linked(Core.Link x) {
        main.post(() -> foreground(mirror != null));
        core.pool.execute(() -> { sendBattery(); sendInfo(); if (System.currentTimeMillis() - seen < 600000) give(); askState(x); sendPhotos.run(); });
    }
    @Override public void left(Core.Link x) { main.post(() -> { if (mirror != null) { mirror.stop(); mirror = null; } if (me == this) foreground(false); }); }
    @Override public void changed() { main.post(() -> onChange.run()); }

    private volatile JSONObject now;
    void askState(Core.Link x) { try { x.state = x.ask("info", new JSONObject(), 8).getJSONObject("data"); changed(); } catch (Exception e) { Log.i(Core.TAG, "info: " + e); } }

    @Override public void got(Core.Link x, String kind, JSONObject b, JSONObject p) throws Exception {
        switch (kind) {
            case "ask": core.pool.execute(() -> answer(x, b)); break;
            case "event":
                if (b.optString("what").equals("ai")) main.post(() -> onAi.piece(b.optString("n"), b.optString("t")));
                else if (b.optString("what").equals("arrived")) arrived(b.optString("n"));
                else if (b.optString("what").equals("now") && x == core.here()) { now = b.optJSONObject("item"); main.post(() -> { if (me == this) foreground(mirror != null); }); }
                break;
            case "notification.request": if (Notes.me != null && want("notifications")) { if (b.optBoolean("request")) Notes.me.all(); else if (b.has("cancel")) Notes.me.drop(b.getString("cancel")); } break;
            case "notification.reply": if (Notes.me != null) Notes.me.reply(b.getString("requestReplyId"), b.getString("message")); break;
            case "notification.action": if (Notes.me != null) Notes.me.press(b.getString("key"), b.getString("action")); break;
            case "clipboard": if (want("clipboard")) paste(x, b); break;
            case "findmyphone.request": main.post(this::ring); break;
            case "telephony.request_mute": hush(); break;
            case "ping": say(5, x.name(), b.optString("message", "Ping! The link works."), null); break;
            case "mpris": synchronized (media) { if (b.has("playerList")) media.put("list", b.getJSONArray("playerList")); else if (b.has("player")) media.put("now", b); } changed(); break;
            case "share.request": core.pool.execute(() -> receive(x, b, p)); break;
            default: break;
        }
    }

    private void answer(Core.Link x, JSONObject b) {
        JSONObject a = new JSONObject();
        try {
            a.put("n", b.optString("n")).put("ok", true);
            try { Object d = Doing.ask(this, x, b.getString("what"), b); if (d != null) a.put("data", d); }
            catch (SecurityException e) { Log.w(Core.TAG, e); a.put("ok", false).put("error", "The phone doesn’t allow that yet. Open Doodle Phone Connect on it and turn it on."); }
            catch (Exception e) { Log.w(Core.TAG, e); a.put("ok", false).put("error", e instanceof Doing.No ? e.getMessage() : "The phone couldn’t do that."); }
            x.send("answer", a);
        } catch (Exception e) { Log.w(Core.TAG, e); }
    }

    // ---- clipboard: copy on one, paste on the other. From the computer it always arrives. Android only lets an app read what was
    // copied here while a window of that app has the focus: Main, Step, or the invisible one of Clips, which notices that something was copied.
    private static final String THERE = "From the computer";
    private static final long PICTURE = 25 << 20;
    private long seen, sentAt;                                                // when the last copy we know of was made
    private Object held;                                                      // it, until a computer has it: a String or a File

    private void paste(Core.Link x, JSONObject b) {
        String t = b.optString("content", b.optString("text"));
        if (t.isEmpty() || older(b)) return;
        put(x, ClipData.newPlainText(THERE, t));
        relay(x, t);
    }
    private void put(Core.Link x, ClipData c) { held = null; sentAt = System.currentTimeMillis(); main.post(() -> getSystemService(ClipboardManager.class).setPrimaryClip(c)); }
    /** Copied before the last copy here? Then that one stays. */
    private boolean older(JSONObject b) { return System.currentTimeMillis() - 1000 * b.optLong("age") < Math.max(seen, b.has("age") ? sentAt : 0); }
    /** With two computers the phone passes it on, so they share one clipboard too. */
    private void relay(Core.Link from, Object o) { for (Core.Link y : core.links.values()) if (y != from && y.paired()) core.pool.execute(() -> give(y, o, 0)); }

    private void pastePicture(Core.Link x, JSONObject b, JSONObject p) throws Exception {
        long size = p.optLong("payloadSize", -1);
        String e = b.optString("filename").endsWith(".png") ? "png" : b.optString("filename").endsWith(".webp") ? "webp" : "jpg";
        if (size <= 0 || size > PICTURE || older(b)) return;
        File f = Pictures.clip(this, e);
        long got;
        try (OutputStream o = new java.io.FileOutputStream(f)) { got = x.fetch(p, o, size, null); }
        if (got != size) { f.delete(); return; }
        put(x, ClipData.newUri(getContentResolver(), THERE, Pictures.of(f)));
        relay(x, f);
    }

    /** Looks at the clipboard, when Android allows it. */
    void copied() {
        if (!want("clipboard")) return;
        try {
            ClipData c = getSystemService(ClipboardManager.class).getPrimaryClip();
            if (c == null || c.getItemCount() == 0) return;
            android.content.ClipDescription d = c.getDescription();
            long at = d.getTimestamp();
            if (at == seen || THERE.contentEquals(d.getLabel() == null ? "" : d.getLabel())) return;
            seen = at;
            if (d.getExtras() != null && d.getExtras().getBoolean("android.content.extra.IS_SENSITIVE")) return;      // passwords stay here
            Uri u = c.getItemAt(0).getUri();
            CharSequence t = c.getItemAt(0).getText();
            if (u != null && d.hasMimeType("image/*")) core.pool.execute(() -> {
                try {
                    String m = getContentResolver().getType(u);
                    File f = Pictures.clip(this, "image/png".equals(m) ? "png" : "image/webp".equals(m) ? "webp" : "jpg");
                    long n = 0;
                    try (InputStream in = getContentResolver().openInputStream(u); OutputStream o = new java.io.FileOutputStream(f)) { byte[] b = new byte[131072]; for (int k; (k = in.read(b)) > 0 && n <= PICTURE; n += k) o.write(b, 0, k); }
                    if (n > 0 && n <= PICTURE) hold(f);
                } catch (Exception e) { Log.w(Core.TAG, e); }
            });
            else { String s = (t == null ? c.getItemAt(0).coerceToText(this) : t).toString(); if (!s.isEmpty()) core.pool.execute(() -> hold(s)); }
        } catch (SecurityException e) { /* not now */ }
    }
    private void hold(Object o) { held = o; give(); }
    private void give() {
        Object o = held;
        boolean ok = false;
        if (o == null) return;
        for (Core.Link y : core.links.values()) if (y.paired()) ok |= give(y, o, (System.currentTimeMillis() - seen) / 1000);
        if (ok && held == o) held = null;
    }
    private boolean give(Core.Link x, Object o, long age) {
        try {
            if (o instanceof String) { String s = (String) o; x.send("clipboard", new JSONObject().put("content", s.substring(0, Math.min(s.length(), 1 << 20))).put("age", age)); }
            else sendUri(x, Uri.fromFile((File) o), new JSONObject().put("to", "clipboard").put("age", age));
            return true;
        } catch (Exception e) { Log.w(Core.TAG, e); return false; }
    }

    /** Stops the ringing of this call; the next one rings again. */
    private void hush() {
        AudioManager a = getSystemService(AudioManager.class);
        if (!getSystemService(NotificationManager.class).isNotificationPolicyAccessGranted() && a.getRingerMode() == AudioManager.RINGER_MODE_SILENT) return;
        a.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_MUTE, 0);
        main.postDelayed(() -> a.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_UNMUTE, 0), 40000);
    }

    // ---- "where's my phone?"
    void ring() {
        if (ringing != null) { quiet(); return; }
        AudioManager a = getSystemService(AudioManager.class);
        int was = a.getStreamVolume(AudioManager.STREAM_ALARM);
        a.setStreamVolume(AudioManager.STREAM_ALARM, a.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
        Uri u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        ringing = RingtoneManager.getRingtone(this, u != null ? u : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
        if (ringing == null) return;
        ringing.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        ringing.setLooping(true);
        ringing.play();
        say(6, "Here I am!", "Tap to stop the sound.", PendingIntent.getActivity(this, 6, new Intent(this, Main.class).setAction("quiet"), PendingIntent.FLAG_IMMUTABLE));
        main.postDelayed(() -> { quiet(); a.setStreamVolume(AudioManager.STREAM_ALARM, was, 0); }, 30000);
    }
    void quiet() { if (ringing != null) { ringing.stop(); ringing = null; getSystemService(NotificationManager.class).cancel(6); } }

    // ------------------------------------------------------------ files
    private void receive(Core.Link x, JSONObject b, JSONObject p) {
        try {
            if ("clipboard".equals(b.optString("to"))) { if (want("clipboard")) pastePicture(x, b, p); return; }
            if (b.has("text")) { paste(x, b); return; }
            if (b.has("url")) { String u = b.getString("url"); if (u.matches("https?://.*")) say(7, "A page from " + x.name(), u, PendingIntent.getActivity(this, 7, new Intent(Intent.ACTION_VIEW, Uri.parse(u)), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)); return; }
            String n = b.getString("filename").replaceAll("[\\x00-\\x1f/\\\\]", "_").replaceFirst("^\\.+", "");
            if (n.isEmpty()) n = "File";
            String e = n.contains(".") ? n.substring(n.lastIndexOf('.') + 1).toLowerCase() : "", mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(e);
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, n);
            v.put(MediaStore.Downloads.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) throw new IOException("no room");
            long size = p.optLong("payloadSize", -1), got;
            try (OutputStream o = getContentResolver().openOutputStream(u)) { got = x.fetch(p, o, size < 0 ? Long.MAX_VALUE : size, null); }
            catch (Exception bad) { getContentResolver().delete(u, null, null); throw bad; }
            if (size >= 0 && got != size) { getContentResolver().delete(u, null, null); throw new IOException("it stopped halfway"); }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(u, done, null, null);
            synchronized (received) { received.add(n); }
            Intent open = new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            int many; synchronized (received) { many = received.size(); }
            say(8, many == 1 ? n + " arrived" : many + " files arrived", "From " + x.name() + ", in Downloads.", PendingIntent.getActivity(this, 8, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            main.postDelayed(() -> { synchronized (received) { received.clear(); } }, 60000);
        } catch (Exception e) { Log.w(Core.TAG, e); say(8, "A file didn’t arrive", "Try again on the computer.", null); }
    }

    /** Sends what another app shared, or what the computer asked for. */
    void sendUri(Core.Link x, Uri u, JSONObject more) throws Exception {
        String n = "File"; long size = -1;
        if ("file".equals(u.getScheme())) { File f = new File(u.getPath()); n = f.getName(); size = f.length(); }
        else try (android.database.Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) { if (c != null && c.moveToFirst()) { if (c.getString(0) != null) n = c.getString(0); if (!c.isNull(1)) size = c.getLong(1); } }
        JSONObject b = more == null ? new JSONObject() : more;
        try (InputStream in = "file".equals(u.getScheme()) ? new FileInputStream(u.getPath()) : getContentResolver().openInputStream(u)) {
            if (in == null) throw new IOException("It can’t be read.");
            x.offer("share.request", b.put("filename", n), size, o -> { byte[] d = new byte[131072]; for (int k; (k = in.read(d)) > 0; ) o.write(d, 0, k); });
        }
    }

    // ------------------------------------------------------------ new photos go to the computer by themselves
    private final Object photosOnce = new Object();
    private final Set<String> onTheWay = new HashSet<>();
    final Runnable sendPhotos = () -> { if (core != null) core.pool.execute(this::photos); };

    private void photos() {
        Core.Link x = core.here();
        if (x == null || !core.prefs.getBoolean("do_photos", false) || !Doing.photosAllowed(this)) return;
        synchronized (photosOnce) {
            try {
                long since = core.prefs.getLong("photos_since", 0), newest = since;
                JSONArray l = new JSONArray();
                try (android.database.Cursor c = getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, new String[]{"_id", "_display_name", "_size", "date_added"}, "date_added > ? and is_pending = 0", new String[]{"" + since}, "date_added")) {
                    while (c != null && c.moveToNext() && l.length() < 500) l.put(new JSONObject().put("n", c.getString(0)).put("name", c.getString(1)).put("size", c.getLong(2)).put("at", c.getLong(3)));
                }
                if (l.length() == 0) return;
                JSONArray w = x.ask("photos.have", new JSONObject().put("photos", l), 30).getJSONObject("data").getJSONArray("want");
                Set<String> want = new HashSet<>();
                for (int i = 0; i < w.length(); i++) want.add(w.getString(i));
                for (int i = 0; i < l.length(); i++) {
                    JSONObject f = l.getJSONObject(i);
                    String n = f.getString("n");
                    if (want.contains(n)) {
                        synchronized (onTheWay) { onTheWay.add(n); }
                        sendUri(x, Uri.withAppendedPath(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, n), new JSONObject().put("to", "photos").put("n", n));
                        synchronized (onTheWay) { for (long end = System.currentTimeMillis() + 60000; onTheWay.contains(n) && System.currentTimeMillis() < end && !x.dead; ) onTheWay.wait(500); if (onTheWay.remove(n)) return; }   // it goes on from here the next time
                    }
                    newest = Math.max(newest, f.getLong("at"));
                    // photos of the same second are only done when the last of them is
                    if (i + 1 == l.length() || l.getJSONObject(i + 1).getLong("at") > f.getLong("at")) core.prefs.edit().putLong("photos_since", newest).apply();
                }
            } catch (Exception e) { Log.i(Core.TAG, "photos: " + e); }
        }
    }
    private void arrived(String n) { synchronized (onTheWay) { onTheWay.remove(n); onTheWay.notifyAll(); } }

    // ------------------------------------------------------------ the screen
    private Object screenAnswer;
    private final Object screenLock = new Object();
    private boolean screenAsked;

    /** Asks the person, every time: Android's own question, after a tap on a notification when no window of ours is open. */
    void askScreen() throws Exception {
        synchronized (screenLock) {
            if (screenAsked) throw new Doing.No("The phone is already asking. Look at its screen.");        // Android allows each yes to be used once
            screenAsked = true;
            screenAnswer = null;
        }
        Intent i = new Intent(this, Step.class).setAction("screen").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Main.showing) startActivity(i);
        else say(9, "Show your screen on the computer?", "Tap to choose. It asks each time.", PendingIntent.getActivity(this, 9, i, PendingIntent.FLAG_IMMUTABLE));
        synchronized (screenLock) {
            for (long end = System.currentTimeMillis() + 55000; screenAnswer == null && System.currentTimeMillis() < end; ) try { screenLock.wait(500); } catch (InterruptedException e) { break; }
            getSystemService(NotificationManager.class).cancel(9);
            screenAsked = false;
            if (!(screenAnswer instanceof Intent)) throw new Doing.No(screenAnswer == null ? "Nobody said yes on the phone." : "The phone said no.");
        }
        Intent ok = (Intent) screenAnswer;
        Core.Link x = core.here();
        if (x == null) return;
        Exception[] bad = {null};
        java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
        main.post(() -> { try { foreground(true); if (mirror != null) mirror.stop(); mirror = new Mirror(this, x, ok); } catch (Exception e) { bad[0] = e; } l.countDown(); });
        l.await();
        if (bad[0] != null) throw bad[0];
    }
    void screenSaid(Object a) { synchronized (screenLock) { screenAnswer = a; screenLock.notifyAll(); } }
    void stopScreen() { main.post(() -> { if (mirror != null) { mirror.stop(); mirror = null; foreground(false); } }); }
}
