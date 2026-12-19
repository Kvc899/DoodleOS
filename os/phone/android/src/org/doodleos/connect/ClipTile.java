package org.doodleos.connect;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** A button in the phone's quick settings: sends what was copied last to the computer. It works on every Android, also where
 *  the shared clipboard can't notice "Copy" by itself: tapping it gives the app the focus for a moment (Step "clip"). */
public final class ClipTile extends TileService {
    @Override public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        LinkService s = LinkService.me;
        t.setState(s != null && s.core.here() != null && s.want("clipboard") ? Tile.STATE_INACTIVE : Tile.STATE_UNAVAILABLE);
        t.updateTile();
    }
    @SuppressWarnings("deprecation")
    @Override public void onClick() {
        Intent i = new Intent(this, Step.class).setAction("clip").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 12, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        else startActivityAndCollapse(i);
    }
}
