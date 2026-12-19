package org.doodleos.connect;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Telephony;
import android.telecom.TelecomManager;
import android.telephony.SmsManager;
import android.util.Size;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/** What the computer can ask the phone (phoneplus.py on the other side). Each needs its permission here, which the person gives in the app. */
final class Doing {
    static volatile boolean torch;

    /** "No", in words for the person at the computer. */
    static final class No extends Exception { No(String m) { super(m); } }

    static boolean can(Context c, String p) { return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    static boolean photosAllowed(Context c) { return can(c, Build.VERSION.SDK_INT >= 33 ? "android.permission.READ_MEDIA_IMAGES" : "android.permission.READ_EXTERNAL_STORAGE"); }
    private static void need(Context c, String perm, String key, String what) throws No {
        if (!Core.get(c).prefs.getBoolean("do_" + key, true) || !can(c, perm)) throw new No("Turn on “" + what + "” in Doodle Phone Connect on the phone.");
    }

    static Object ask(LinkService s, Core.Link x, String what, JSONObject b) throws Exception {
        switch (what) {
            case "sms.threads": need(s, "android.permission.READ_SMS", "messages", "Text messages"); return threads(s);
            case "sms.messages": need(s, "android.permission.READ_SMS", "messages", "Text messages"); return messages(s, b.getString("thread"));
            case "sms.send": need(s, "android.permission.SEND_SMS", "messages", "Text messages"); text(s, b.getString("to"), b.getString("text")); return null;
            case "contacts": need(s, "android.permission.READ_CONTACTS", "messages", "Text messages"); return contacts(s, b.optString("q"));
            case "call.dial":
                need(s, "android.permission.CALL_PHONE", "calls", "Calls");
                s.getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel", b.getString("to"), null), null);
                return null;
            case "call.answer": need(s, "android.permission.ANSWER_PHONE_CALLS", "calls", "Calls"); s.getSystemService(TelecomManager.class).acceptRingingCall(); return null;
            case "call.end": need(s, "android.permission.ANSWER_PHONE_CALLS", "calls", "Calls"); s.getSystemService(TelecomManager.class).endCall(); return null;
            case "photos": if (!photosAllowed(s)) throw new No("Turn on “Photos” in Doodle Phone Connect on the phone."); return photos(s, b.optLong("before"));
            case "files.list": return list(s, b.optString("path"));
            case "files.get": get(s, x, b); return null;
            case "photo.take":
                s.say(10, "Take a photo for " + x.name(), "Tap to open the camera.", PendingIntent.getActivity(s, 10, new Intent(s, Step.class).setAction("photo").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE));
                if (Main.showing) s.startActivity(new Intent(s, Step.class).setAction("photo").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return null;
            case "screen.start": s.askScreen(); return null;
            case "screen.stop": s.stopScreen(); return null;
            case "volume": {
                AudioManager a = s.getSystemService(AudioManager.class);
                a.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(b.getInt("level") * a.getStreamMaxVolume(AudioManager.STREAM_MUSIC) / 100f), 0);
                s.sendInfo();
                return null;
            }
            case "quiet": {
                NotificationManager n = s.getSystemService(NotificationManager.class);
                if (!n.isNotificationPolicyAccessGranted()) throw new No("Allow “Do not disturb” in Doodle Phone Connect on the phone.");
                n.setInterruptionFilter(b.getBoolean("on") ? NotificationManager.INTERRUPTION_FILTER_PRIORITY : NotificationManager.INTERRUPTION_FILTER_ALL);
                Thread.sleep(300);
                s.sendInfo();
                return null;
            }
            case "torch": light(s, b.getBoolean("on")); s.sendInfo(); return null;
            default: throw new No("This phone doesn’t know that yet. Update Doodle Phone Connect.");
        }
    }

    // ---- text messages
    private static Map<String, String> names = new HashMap<>();
    static String who(Context c, String number) {
        if (number == null || number.isEmpty() || !can(c, "android.permission.READ_CONTACTS")) return "";
        String n = names.get(number);
        if (n != null) return n;
        n = "";
        try (Cursor q = c.getContentResolver().query(Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number)), new String[]{"display_name"}, null, null, null)) { if (q != null && q.moveToFirst()) n = q.getString(0); }
        if (names.size() > 500) names = new HashMap<>();
        names.put(number, n);
        return n;
    }
    private static JSONArray threads(Context c) throws Exception {
        Map<String, JSONObject> l = new LinkedHashMap<>();
        try (Cursor q = c.getContentResolver().query(Telephony.Sms.CONTENT_URI, new String[]{"thread_id", "address", "body", "date", "read", "type"}, null, null, "date desc")) {
            for (int n = 0; q != null && q.moveToNext() && n < 4000 && l.size() <= 150; n++) {
                String t = q.getString(0), a = q.getString(1);
                JSONObject o = l.get(t);
                if (o == null) l.put(t, o = new JSONObject().put("id", t).put("number", a == null ? "" : a).put("name", who(c, a)).put("text", q.getString(2)).put("at", q.getLong(3) / 1000).put("unread", 0));
                if (q.getInt(4) == 0 && q.getInt(5) == 1) o.put("unread", o.getInt("unread") + 1);
            }
        }
        return new JSONArray(l.values());
    }
    private static JSONArray messages(Context c, String thread) throws Exception {
        ArrayList<JSONObject> l = new ArrayList<>();
        try (Cursor q = c.getContentResolver().query(Telephony.Sms.CONTENT_URI, new String[]{"body", "date", "type"}, "thread_id = ?", new String[]{thread}, "date desc")) {
            while (q != null && q.moveToNext() && l.size() < 200) l.add(0, new JSONObject().put("text", q.getString(0)).put("at", q.getLong(1) / 1000).put("me", q.getInt(2) != 1));
        }
        return new JSONArray(l);
    }
    private static void text(Context c, String to, String t) throws Exception {
        SmsManager m = Build.VERSION.SDK_INT >= 31 ? c.getSystemService(SmsManager.class) : SmsManager.getDefault();
        ArrayList<String> parts = m.divideMessage(t);
        java.util.concurrent.LinkedBlockingQueue<Integer> said = new java.util.concurrent.LinkedBlockingQueue<>();
        String act = "org.doodleos.connect.SENT." + System.nanoTime();
        android.content.BroadcastReceiver r = new android.content.BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) { said.offer(getResultCode()); } };
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, new android.content.IntentFilter(act), Context.RECEIVER_NOT_EXPORTED); else c.registerReceiver(r, new android.content.IntentFilter(act));
        try {
            ArrayList<PendingIntent> back = new ArrayList<>();
            for (int i = 0; i < parts.size(); i++) back.add(PendingIntent.getBroadcast(c, i, new Intent(act).setPackage(c.getPackageName()), PendingIntent.FLAG_IMMUTABLE));
            m.sendMultipartTextMessage(to, null, parts, back, null);
            for (int i = 0; i < parts.size(); i++) {
                Integer ok = said.poll(25, java.util.concurrent.TimeUnit.SECONDS);
                if (ok == null || ok != android.app.Activity.RESULT_OK) throw new No("The phone couldn’t send it. Does it have reception?");
            }
        } finally { c.unregisterReceiver(r); }
    }
    private static JSONArray contacts(Context c, String q) throws Exception {
        JSONArray l = new JSONArray();
        Uri u = Uri.withAppendedPath(ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI, Uri.encode(q));
        try (Cursor k = c.getContentResolver().query(u, new String[]{"display_name", "data1"}, null, null, "display_name")) { while (k != null && k.moveToNext() && l.length() < 20) l.put(new JSONObject().put("name", k.getString(0)).put("number", k.getString(1))); }
        return l;
    }

    // ---- photos and files
    private static JSONArray photos(Context c, long before) throws Exception {
        ContentResolver r = c.getContentResolver();
        Uri all = MediaStore.Files.getContentUri("external");
        JSONArray l = new JSONArray();
        String which = "media_type in (1" + (can(c, Build.VERSION.SDK_INT >= 33 ? "android.permission.READ_MEDIA_VIDEO" : "android.permission.READ_EXTERNAL_STORAGE") ? ",3" : "") + ") and is_pending = 0" + (before > 0 ? " and date_added <= " + before : "");
        try (Cursor q = r.query(all, new String[]{"_id", "_display_name", "date_added", "_size", "media_type"}, which, null, "date_added desc, _id desc")) {
            while (q != null && q.moveToNext() && l.length() < 40) {
                boolean video = q.getInt(4) == 3;
                String t = "";
                try {
                    Bitmap b = r.loadThumbnail(ContentUris.withAppendedId(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, q.getLong(0)), new Size(220, 220), null);
                    ByteArrayOutputStream o = new ByteArrayOutputStream();
                    b.compress(Bitmap.CompressFormat.JPEG, 70, o);
                    t = Core.b64(o.toByteArray());
                } catch (java.io.IOException e) { /* without a picture */ }
                l.put(new JSONObject().put("id", (video ? "v" : "i") + q.getString(0)).put("name", q.getString(1)).put("at", q.getLong(2)).put("size", q.getLong(3)).put("video", video).put("thumb", t));
            }
        }
        return l;
    }
    private static File inside(Context c, String path) throws Exception {
        if (!Core.get(c).prefs.getBoolean("do_files", true) || Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) throw new No("Turn on “All files” in Doodle Phone Connect on the phone.");
        File root = Environment.getExternalStorageDirectory().getCanonicalFile(), f = new File(root, path).getCanonicalFile();
        if (!f.equals(root) && !f.getPath().startsWith(root.getPath() + "/")) throw new No("That folder isn’t shared.");
        return f;
    }
    private static JSONObject list(Context c, String path) throws Exception {
        File d = inside(c, path), root = Environment.getExternalStorageDirectory().getCanonicalFile();
        File[] l = d.listFiles(f -> !f.isHidden());
        if (l == null) throw new No("That folder can’t be opened.");
        Arrays.sort(l, (a, b) -> a.isDirectory() != b.isDirectory() ? (a.isDirectory() ? -1 : 1) : a.getName().compareToIgnoreCase(b.getName()));
        int cut = root.getPath().length() + 1;
        JSONArray items = new JSONArray();
        for (File f : l) if (items.length() < 2000) items.put(new JSONObject().put("name", f.getName()).put("path", f.getPath().substring(cut)).put("folder", f.isDirectory()).put("size", f.isDirectory() ? 0 : f.length()).put("at", f.lastModified() / 1000));
        JSONObject o = new JSONObject().put("path", d.equals(root) ? "" : d.getPath().substring(cut)).put("items", items);
        if (!d.equals(root)) o.put("up", d.getParentFile().equals(root) ? "" : d.getParentFile().getPath().substring(cut));
        return o;
    }
    private static void get(LinkService s, Core.Link x, JSONObject b) throws Exception {
        String p = b.optString("photo");
        Uri u;
        if (p.matches("[iv]\\d+")) {
            if (!photosAllowed(s)) throw new No("Turn on “Photos” in Doodle Phone Connect on the phone.");
            u = ContentUris.withAppendedId(p.charAt(0) == 'v' ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, Long.parseLong(p.substring(1)));
        } else {
            File f = inside(s, b.optString("path"));
            if (!f.isFile()) throw new No("That file isn’t there any more.");
            u = Uri.fromFile(f);
        }
        s.core.pool.execute(() -> { try { s.sendUri(x, u, null); } catch (Exception e) { android.util.Log.w(Core.TAG, e); } });
    }

    static void light(Context c, boolean on) throws Exception {
        CameraManager m = c.getSystemService(CameraManager.class);
        for (String i : m.getCameraIdList()) if (Boolean.TRUE.equals(m.getCameraCharacteristics(i).get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) { m.setTorchMode(i, on); torch = on; return; }
        throw new No("This phone has no torch.");
    }
}
