package org.doodleos.connect;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/** A text message came in: the Phone window on the computer looks again. The message itself arrives as a notification. */
public final class Texts extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        LinkService s = LinkService.me;
        if (s == null || !s.want("messages")) return;
        s.main.postDelayed(() -> s.core.pool.execute(() -> { try { s.send("event", new JSONObject().put("what", "sms")); } catch (Exception e) { /* later */ } }), 1500);
    }
}
