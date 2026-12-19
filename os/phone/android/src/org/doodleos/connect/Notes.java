package org.doodleos.connect;

import android.app.Notification;
import android.app.RemoteInput;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;

/** The phone's notifications: passed on, answered and dismissed from the computer. */
public final class Notes extends NotificationListenerService {
    static Notes me;
    private final Map<String, Notification.Action> answers = new HashMap<>();
    private final Map<String, byte[]> icons = new HashMap<>();

    @Override public void onListenerConnected() { me = this; LinkService.start(this); all(); }
    @Override public void onListenerDisconnected() { me = null; }

    private boolean skip(StatusBarNotification n) {
        Notification x = n.getNotification();
        return n.getPackageName().equals(getPackageName()) || (x.flags & (Notification.FLAG_ONGOING_EVENT | Notification.FLAG_FOREGROUND_SERVICE | Notification.FLAG_GROUP_SUMMARY)) != 0 || Core.get(this).prefs.getStringSet("mute", java.util.Collections.emptySet()).contains(n.getPackageName());
    }
    @Override public void onNotificationPosted(StatusBarNotification n) { if (!skip(n)) Core.get(this).pool.execute(() -> pass(n, false)); }
    @Override public void onNotificationRemoved(StatusBarNotification n) {
        LinkService s = LinkService.me;
        if (s != null && !skip(n)) Core.get(this).pool.execute(() -> { try { s.send("notification", new JSONObject().put("id", n.getKey()).put("isCancel", true)); } catch (Exception e) { Log.w(Core.TAG, e); } });
    }
    void all() { Core.get(this).pool.execute(() -> { try { for (StatusBarNotification n : getActiveNotifications()) if (!skip(n)) pass(n, true); } catch (RuntimeException e) { Log.w(Core.TAG, e); } }); }

    private void pass(StatusBarNotification n, boolean silent) {
        LinkService s = LinkService.me;
        Core.Link x = s == null ? null : s.core.here();
        if (x == null || !s.want("notifications")) return;
        try {
            Notification k = n.getNotification();
            Bundle e = k.extras;
            CharSequence title = e.getCharSequence(Notification.EXTRA_TITLE), big = e.getCharSequence(Notification.EXTRA_BIG_TEXT), text = big != null && big.length() > 0 ? big : e.getCharSequence(Notification.EXTRA_TEXT);
            if ((title == null || title.length() == 0) && (text == null || text.length() == 0)) return;
            JSONObject b = new JSONObject().put("id", n.getKey()).put("appName", app(n.getPackageName())).put("title", title == null ? "" : title.toString()).put("text", text == null ? "" : text.toString())
                    .put("time", "" + n.getPostTime()).put("isClearable", n.isClearable()).put("silent", silent);
            JSONArray acts = new JSONArray();
            if (k.actions != null) for (Notification.Action a : k.actions) {
                RemoteInput[] r = a.getRemoteInputs();
                if (r != null && r.length > 0 && !b.has("requestReplyId")) { String i = n.getKey() + "#r"; synchronized (answers) { if (answers.size() > 300) answers.clear(); answers.put(i, a); } b.put("requestReplyId", i); }
                else if (r == null && a.title != null) acts.put(a.title.toString());
            }
            b.put("actions", acts);
            byte[] icon = icon(n.getPackageName());
            if (icon == null) { x.send("notification", b); return; }
            StringBuilder h = new StringBuilder();
            for (byte c : MessageDigest.getInstance("MD5").digest(icon)) h.append(String.format("%02x", c));
            b.put("payloadHash", h.toString());
            x.offer("notification", b, icon.length, o -> o.write(icon));
        } catch (Exception e) { Log.i(Core.TAG, "notification: " + e); }
    }
    private String app(String p) { try { return getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(p, 0)).toString(); } catch (Exception e) { return p; } }
    private synchronized byte[] icon(String p) {
        if (icons.containsKey(p)) return icons.get(p);
        byte[] r = null;
        try {
            Drawable d = getPackageManager().getApplicationIcon(p);
            Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
            d.setBounds(0, 0, 96, 96);
            d.draw(new Canvas(b));
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, o);
            r = o.toByteArray();
        } catch (Exception e) { Log.i(Core.TAG, "icon: " + e); }
        icons.put(p, r);
        return r;
    }

    void drop(String key) { try { cancelNotification(key); } catch (RuntimeException e) { Log.w(Core.TAG, e); } }
    void reply(String id, String text) throws Exception {
        Notification.Action a;
        synchronized (answers) { a = answers.get(id); }
        if (a == null) return;
        Intent i = new Intent();
        Bundle v = new Bundle();
        for (RemoteInput r : a.getRemoteInputs()) v.putCharSequence(r.getResultKey(), text);
        RemoteInput.addResultsToIntent(a.getRemoteInputs(), i, v);
        a.actionIntent.send(this, 0, i);
    }
    void press(String key, String name) throws Exception {
        for (StatusBarNotification n : getActiveNotifications(new String[]{key})) if (n.getNotification().actions != null)
            for (Notification.Action a : n.getNotification().actions) if (a.title != null && a.title.toString().startsWith(name) && a.getRemoteInputs() == null) { a.actionIntent.send(); return; }
    }
}
