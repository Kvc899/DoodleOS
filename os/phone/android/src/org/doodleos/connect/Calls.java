package org.doodleos.connect;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.telephony.TelephonyManager;

import org.json.JSONObject;

/** Somebody calls: the computer says who, and pauses the music meanwhile. */
public final class Calls extends BroadcastReceiver {
    private static String last = TelephonyManager.EXTRA_STATE_IDLE, number = "";

    @Override public void onReceive(Context c, Intent i) {
        String st = i.getStringExtra(TelephonyManager.EXTRA_STATE), n = i.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
        LinkService s = LinkService.me;
        if (st == null || s == null || !s.want("calls")) return;
        if (n != null && !n.isEmpty()) number = n;
        else if (st.equals(TelephonyManager.EXTRA_STATE_RINGING) && Doing.can(c, "android.permission.READ_CALL_LOG")) return;      // it comes twice; the second time with the number
        String was = last, who = number;
        if (st.equals(was)) return;
        last = st;
        s.core.pool.execute(() -> {
            try {
                JSONObject b = new JSONObject().put("phoneNumber", who).put("contactName", Doing.who(c, who).isEmpty() ? null : Doing.who(c, who));
                if (st.equals(TelephonyManager.EXTRA_STATE_RINGING)) s.send("telephony", b.put("event", "ringing"));
                else if (st.equals(TelephonyManager.EXTRA_STATE_OFFHOOK)) s.send("telephony", b.put("event", "talking"));
                else { s.send("telephony", b.put("event", was.equals(TelephonyManager.EXTRA_STATE_RINGING) ? "missedCall" : "talking").put("isCancel", !was.equals(TelephonyManager.EXTRA_STATE_RINGING))); number = ""; }
            } catch (Exception e) { android.util.Log.w(Core.TAG, e); }
        });
    }
}
