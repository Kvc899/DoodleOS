package org.doodleos.connect;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/** Where the camera app puts the one photo it was asked for, and the picture that was copied on the computer. */
public final class Pictures extends ContentProvider {
    static Uri of(File f) { return new Uri.Builder().scheme("content").authority("org.doodleos.connect.pictures").appendPath(f.getName()).build(); }
    /** A new file for a copied picture; only the last two are kept. */
    static synchronized File clip(android.content.Context c, String ext) {
        File d = new File(c.getCacheDir(), "clip");
        d.mkdirs();
        File[] l = d.listFiles();
        if (l != null) { java.util.Arrays.sort(l); for (int i = 0; i < l.length - 1; i++) l[i].delete(); }
        return new File(d, "Clip " + System.currentTimeMillis() + "." + ext);
    }
    @Override public boolean onCreate() { return true; }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        String n = u.getLastPathSegment();
        if (n != null && n.matches("Clip [0-9]+\\.(png|jpg|webp)")) return ParcelFileDescriptor.open(new File(getContext().getCacheDir(), "clip/" + n), ParcelFileDescriptor.MODE_READ_ONLY);
        if (n == null || !n.matches("Photo [0-9 .-]+\\.jpg")) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(new File(getContext().getCacheDir(), "photo/" + n), ParcelFileDescriptor.parseMode(mode));
    }
    @Override public String getType(Uri u) { String n = "" + u.getLastPathSegment(); return n.endsWith(".png") ? "image/png" : n.endsWith(".webp") ? "image/webp" : "image/jpeg"; }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
        android.database.MatrixCursor c = new android.database.MatrixCursor(new String[]{"_display_name", "_size"});
        String n = "" + u.getLastPathSegment();
        if (n.matches("Clip [0-9]+\\.(png|jpg|webp)")) c.addRow(new Object[]{n, new File(getContext().getCacheDir(), "clip/" + n).length()});
        return c;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
