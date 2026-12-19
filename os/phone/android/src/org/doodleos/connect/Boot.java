package org.doodleos.connect;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The link starts with the phone, and again after an update of the app. */
public final class Boot extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if ((Intent.ACTION_BOOT_COMPLETED.equals(i.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) && Core.get(c).known().length() > 0) LinkService.start(c);
    }
}
