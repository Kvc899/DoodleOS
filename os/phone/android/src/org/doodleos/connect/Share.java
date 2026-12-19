package org.doodleos.connect;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;

/** "Send to computer" in other apps' Share menu. */
public final class Share extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent i = getIntent();
        LinkService s = LinkService.me;
        Core.Link x = s == null ? null : s.core.here();
        ArrayList<Uri> l = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> m = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (m != null) l.addAll(m); }
        else { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) l.add(u); }
        String text = i.getStringExtra(Intent.EXTRA_TEXT);
        if (x == null) { Toast.makeText(this, "The computer isn’t connected.", Toast.LENGTH_LONG).show(); LinkService.start(this); finish(); return; }
        for (Uri u : l) if (!"content".equals(u.getScheme())) { finish(); return; }        // only what the other app really gave us
        Toast.makeText(this, "Sending to " + x.name(), Toast.LENGTH_SHORT).show();
        moveTaskToBack(true);                                                  // it stays until everything is sent: only then the files may be closed
        s.core.pool.execute(() -> {
            String bad = null;
            try {
                if (l.isEmpty() && text != null) x.send("share.request", text.trim().matches("https?://\\S+") ? new JSONObject().put("url", text.trim()).put("title", i.getStringExtra(Intent.EXTRA_SUBJECT)) : new JSONObject().put("text", text));
                for (Uri u : l) s.sendUri(x, u, new JSONObject().put("numberOfFiles", l.size()));
            } catch (Exception e) { bad = "It didn’t arrive. Try again."; }
            String say = bad;
            runOnUiThread(() -> { if (say != null) Toast.makeText(this, say, Toast.LENGTH_LONG).show(); finish(); });
        });
    }
}
