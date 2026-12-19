package org.doodleos.connect;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The window: the pages in assets/, which never load anything from the internet. They talk to the phone through Bridge. */
public final class Main extends Activity {
    static boolean showing;
    private WebView web;
    private Core core;
    private boolean slides;
    private final ExecutorService inOrder = Executors.newSingleThreadExecutor();        // letters have to arrive in the order they were typed

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        core = Core.get(this);
        web = new WebView(this);
        web.setBackgroundColor(0);
        web.setFitsSystemWindows(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowContentAccess(false);
        s.setBlockNetworkLoads(true);
        s.setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
        // Without this, Android answers "no" to every question the page asks.
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v, String url, String text, android.webkit.JsResult r) {
                new android.app.AlertDialog.Builder(Main.this).setMessage(text)
                    .setPositiveButton(android.R.string.ok, (d, w) -> r.confirm())
                    .setNegativeButton(android.R.string.cancel, (d, w) -> r.cancel())
                    .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() { @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; } });
        web.addJavascriptInterface(new Bridge(), "Phone");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        core.prefs.edit().putBoolean("on", core.prefs.getBoolean("on", true)).apply();
        LinkService.start(this);
        if (Build.VERSION.SDK_INT >= 33 && !Doing.can(this, Manifest.permission.POST_NOTIFICATIONS)) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        open(getIntent());
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); open(i); }
    private void open(Intent i) {
        if ("quiet".equals(i.getAction()) && LinkService.me != null) LinkService.me.quiet();
        Uri u = i.getData();
        if (u != null && "doodleconnect".equals(u.getScheme())) {              // "Open the app" on the computer's page. The letters still have to be compared.
            String h = u.getQueryParameter("host"), p = u.getQueryParameter("port");
            core.pool.execute(() -> { try { core.start(); core.connectTo(h == null ? "" : h, p != null && p.matches("\\d{4,5}") ? Integer.parseInt(p) : Core.PORT); } catch (Exception e) { core.error = e.getMessage(); } core.tell(); });
        }
    }
    @Override protected void onResume() {
        super.onResume();
        showing = true;
        LinkService.onChange = () -> js("changed", "");
        LinkService.onAi = (n, t) -> { try { js("ai", new JSONObject().put("n", n).put("t", t).toString()); } catch (JSONException e) { /* nothing */ } };
        core.pool.execute(() -> { core.start(); Core.Link x = core.here(); if (x == null) core.callOut(); else if (LinkService.me != null) LinkService.me.askState(x); });
        js("changed", "");
    }
    @Override protected void onDestroy() { super.onDestroy(); inOrder.shutdown(); web.destroy(); }
    @Override protected void onPause() { super.onPause(); showing = false; LinkService.onChange = () -> { }; LinkService.onAi = (n, t) -> { }; }
    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f && LinkService.me != null) LinkService.me.copied(); }       // only now Android lets us see the clipboard
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { if (LinkService.me != null) { LinkService.me.sendPhotos.run(); } js("changed", ""); }
    @Override public void onBackPressed() { web.evaluateJavascript("window.back&&back()", v -> { if (!"true".equals(v)) moveTaskToBack(true); }); }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {                     // slides: the volume buttons go back and forth
        int k = e.getKeyCode();
        if (slides && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) inOrder.execute(() -> { try { if (LinkService.me != null) LinkService.me.send("mousepad.request", new JSONObject().put("specialKey", k == KeyEvent.KEYCODE_VOLUME_DOWN ? 9 : 8)); } catch (JSONException x) { /* nothing */ } });
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void js(String fn, String arg) { runOnUiThread(() -> web.evaluateJavascript("window." + fn + "&&" + fn + "(" + JSONObject.quote(arg) + ")", null)); }

    private boolean listens() { String l = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners"); return l != null && l.contains(getPackageName() + "/"); }

    /** Is the permission behind a switch there? */
    private boolean has(String k) {
        switch (k) {
            case "notifications": return listens();
            case "messages": return Doing.can(this, "android.permission.READ_SMS") && Doing.can(this, "android.permission.SEND_SMS");
            case "calls": return Doing.can(this, "android.permission.READ_PHONE_STATE");
            case "photos": case "pictures": return Doing.photosAllowed(this);
            case "files": return Build.VERSION.SDK_INT < 30 ? Doing.can(this, "android.permission.READ_EXTERNAL_STORAGE") : Environment.isExternalStorageManager();
            case "clipboard": return Clips.me != null;
            case "quiet": return getSystemService(NotificationManager.class).isNotificationPolicyAccessGranted();
            case "battery": return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
            default: return true;
        }
    }
    private void allow(String k) {
        Uri me = Uri.parse("package:" + getPackageName());
        switch (k) {
            case "notifications": startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); break;
            case "messages": requestPermissions(new String[]{"android.permission.READ_SMS", "android.permission.SEND_SMS", "android.permission.RECEIVE_SMS", "android.permission.READ_CONTACTS"}, 2); break;
            case "calls": requestPermissions(new String[]{"android.permission.READ_PHONE_STATE", "android.permission.READ_CALL_LOG", "android.permission.CALL_PHONE", "android.permission.ANSWER_PHONE_CALLS", "android.permission.READ_CONTACTS"}, 3); break;
            case "photos": case "pictures": requestPermissions(Build.VERSION.SDK_INT >= 33 ? new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO"} : new String[]{"android.permission.READ_EXTERNAL_STORAGE"}, 4); break;
            case "files": if (Build.VERSION.SDK_INT >= 30) startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, me)); else requestPermissions(new String[]{"android.permission.READ_EXTERNAL_STORAGE"}, 5); break;
            case "clipboard": startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); android.widget.Toast.makeText(this, "Choose “Shared clipboard” and turn it on.", android.widget.Toast.LENGTH_LONG).show(); break;
            case "quiet": startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)); break;
            case "battery": startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, me)); break;
            case "app": startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me)); break;
            default: break;
        }
    }

    static final String[] SWITCHES = {"notifications", "messages", "calls", "clipboard", "pictures", "photos", "files"};

    final class Bridge {
        @JavascriptInterface public String state() throws JSONException {
            Core.Link x = core.here();
            JSONObject o = new JSONObject().put("me", core.name()).put("on", core.prefs.getBoolean("on", true)).put("searching", core.searching()).put("error", core.error).put("network", core.network());
            if (x != null) o.put("link", new JSONObject().put("id", x.id).put("name", x.name()).put("ip", x.ip).put("state", x.state));
            JSONArray known = new JSONArray(), found = new JSONArray();
            JSONObject k = core.known();
            for (Iterator<String> it = k.keys(); it.hasNext(); ) { String i = it.next(); known.put(new JSONObject().put("id", i).put("name", k.getJSONObject(i).optString("name")).put("here", core.links.containsKey(i))); }
            for (Core.Link l : core.links.values()) if (!l.paired()) found.put(new JSONObject().put("id", l.id).put("name", l.name()).put("ask", core.asking.get(l.id)));
            JSONObject can = new JSONObject(), does = new JSONObject();
            for (String s : SWITCHES) { can.put(s, has(s)); does.put(s, core.prefs.getBoolean("do_" + s, !s.equals("photos"))); }
            can.put("quiet", has("quiet")).put("battery", has("battery"));
            LinkService s = LinkService.me;
            return o.put("known", known).put("found", found).put("can", can).put("does", does).put("media", s == null ? new JSONObject() : new JSONObject(s.media.toString())).toString();
        }
        /** Things that are done straight away. */
        @JavascriptInterface public void act(String what, String json) throws JSONException {
            JSONObject b = new JSONObject(json);
            (what.equals("send") ? inOrder : core.pool).execute(() -> {
                try {
                    if (!what.equals("send")) core.error = "";
                    Core.Link x = core.links.get(b.optString("id"));
                    LinkService s = LinkService.me;
                    switch (what) {
                        case "search": core.start(); core.search(b.optBoolean("on")); break;
                        case "again": core.start(); core.search(false); core.callOut(); break;
                        case "address": core.start(); core.connectTo(b.getString("host").trim(), Core.PORT); break;
                        case "pair": if (x != null) x.pair(); break;
                        case "answer": if (x != null) x.answer(b.getBoolean("yes")); break;
                        case "forget": if (x != null) x.forget(); else core.remember(b.getString("id"), null); break;
                        case "use": core.prefs.edit().putString("last", b.getString("id")).apply(); break;
                        case "on": core.prefs.edit().putBoolean("on", b.getBoolean("on")).apply(); runOnUiThread(() -> { if (b.optBoolean("on")) LinkService.start(Main.this); else stopService(new Intent(Main.this, LinkService.class)); }); break;
                        case "switch":
                            android.content.SharedPreferences.Editor e = core.prefs.edit().putBoolean("do_" + b.getString("key"), b.getBoolean("on"));
                            if (b.getString("key").equals("photos") && b.getBoolean("on") && !core.prefs.contains("photos_since")) e.putLong("photos_since", System.currentTimeMillis() / 1000);      // from now on, not years of photos
                            e.apply();
                            if (b.getBoolean("on") && !has(b.getString("key")) && !b.getString("key").equals("clipboard")) runOnUiThread(() -> allow(b.optString("key")));
                            else if (s != null) s.sendPhotos.run();
                            break;
                        case "allow": runOnUiThread(() -> allow(b.optString("key"))); break;
                        case "open": { Uri u = Uri.parse(b.getString("url")); if ("http".equals(u.getScheme()) || "https".equals(u.getScheme())) runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (RuntimeException z) { js("toast", "There’s no browser."); } }); return; }
                        case "slides": slides = b.getBoolean("on"); break;
                        case "name": core.prefs.edit().putString("name", b.getString("name")).apply(); break;
                        case "send": if (s != null) s.send(b.getString("kind"), b.getJSONObject("body")); return;           // trackpad, keys, music: nothing on the screen changes
                        case "files": runOnUiThread(() -> { try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), 7); } catch (RuntimeException z) { core.error = "There’s no app to pick files with."; } }); break;
                        default: break;
                    }
                } catch (Exception e) { core.error = e.getMessage() == null ? "That didn’t work." : e.getMessage(); }
                core.tell();
            });
        }
        /** A question for the computer; the answer comes back in answer(n, …). */
        @JavascriptInterface public void ask(String n, String what, String json) {
            core.pool.execute(() -> {
                JSONObject r = new JSONObject();
                try {
                    try {
                        Core.Link x = core.here();
                        if (x == null) throw new java.io.IOException("The computer isn’t connected.");
                        JSONObject a = x.ask(what, new JSONObject(json).put("n", n), what.equals("ai") ? 600 : 30);
                        r.put("ok", true).put("data", a.opt("data"));
                    } catch (Exception e) { r.put("ok", false).put("error", e.getMessage()); }
                    js("answered", r.put("n", n).toString());
                } catch (JSONException e) { /* can't happen */ }
            });
        }
    }

    @Override protected void onActivityResult(int what, int ok, Intent d) {
        LinkService s = LinkService.me;
        Core.Link x = s == null ? null : s.core.here();
        if (what != 7 || ok != RESULT_OK || d == null || x == null) return;
        List<Uri> l = new ArrayList<>();
        if (d.getClipData() != null) for (int i = 0; i < d.getClipData().getItemCount(); i++) l.add(d.getClipData().getItemAt(i).getUri()); else if (d.getData() != null) l.add(d.getData());
        core.pool.execute(() -> { int n = 0; try { for (Uri u : l) { s.sendUri(x, u, new JSONObject().put("numberOfFiles", l.size())); n++; } js("toast", n == 1 ? "It’s on the computer." : n + " files are on the computer."); } catch (Exception e) { js("toast", "It didn’t arrive. Try again."); } });
    }
}
