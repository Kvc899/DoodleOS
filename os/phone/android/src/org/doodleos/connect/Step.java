package org.doodleos.connect;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Toast;

import java.io.File;

/** A step that needs the person, or a window: Android's question before the screen is shown, the camera, or a look at the clipboard. */
public final class Step extends Activity {
    private File photo;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null) { if (b.getString("photo") != null) photo = new File(b.getString("photo")); return; }
        if (LinkService.me == null) { finish(); return; }
        if ("clip".equals(getIntent().getAction())) return;                    // goes on as soon as this has the focus
        if ("now".equals(getIntent().getAction())) { here(getIntent().getStringExtra("now")); finish(); return; }
        if ("screen".equals(getIntent().getAction())) startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(), 1);
        else {
            photo = new File(getCacheDir(), "photo/Photo " + new java.text.SimpleDateFormat("yyyy-MM-dd HH.mm.ss", java.util.Locale.ROOT).format(new java.util.Date()) + ".jpg");
            photo.getParentFile().mkdirs();
            Uri u = Pictures.of(photo);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", u));
            try { startActivityForResult(i, 2); } catch (RuntimeException e) { Toast.makeText(this, "There’s no camera app.", Toast.LENGTH_LONG).show(); finish(); }
        }
    }
    /** "Open here": the page in this phone's browser, or the file into Downloads. */
    private void here(String s) {
        try {
            org.json.JSONObject o = new org.json.JSONObject(s == null ? "{}" : s);
            Core.Link x = LinkService.me.core.here();
            if (o.optString("kind").equals("web")) {
                Uri u = Uri.parse(o.optString("url"));
                if ("http".equals(u.getScheme()) || "https".equals(u.getScheme())) startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else if (x != null) {
                LinkService.me.core.pool.execute(() -> { String say = "It’s on its way to Downloads."; try { x.ask("now.get", new org.json.JSONObject().put("id", o.optString("id")), 30); } catch (Exception e) { say = e.getMessage(); }
                    String t = say; runOnUiThread(() -> Toast.makeText(getApplicationContext(), t, Toast.LENGTH_LONG).show()); });
            }
        } catch (org.json.JSONException | RuntimeException e) { Toast.makeText(this, "That didn’t work.", Toast.LENGTH_LONG).show(); }
    }
    @Override public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (!f || !"clip".equals(getIntent().getAction())) return;
        if (LinkService.me != null) LinkService.me.copied();
        finish();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (photo != null) b.putString("photo", photo.getPath()); }
    @Override protected void onActivityResult(int what, int ok, Intent d) {
        LinkService s = LinkService.me;
        if (what == 1 && s != null) s.screenSaid(ok == RESULT_OK && d != null ? d : "no");
        if (what == 2 && s != null && ok == RESULT_OK && photo != null && photo.length() > 0) {
            Core.Link x = s.core.here();
            File f = photo;
            if (x != null) s.core.pool.execute(() -> { try { s.sendUri(x, Uri.fromFile(f), null); Thread.sleep(2000); } catch (Exception e) { android.util.Log.w(Core.TAG, e); } f.delete(); });
        }
        finish();
    }
}
