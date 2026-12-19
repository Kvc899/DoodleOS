package org.doodleos.connect;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Display;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;

/** The phone's screen as a row of pictures: only when something changed, at most twelve a second (and now and then the same one, so the line stays open). */
final class Mirror {
    private final MediaProjection projection;
    private final HandlerThread thread = new HandlerThread("mirror");
    private final LinkService service;
    private ImageReader reader;
    private VirtualDisplay display;
    private volatile boolean off;
    private byte[] next;
    private long last;

    Mirror(LinkService s, Core.Link x, Intent allowed) {
        service = s;
        projection = s.getSystemService(MediaProjectionManager.class).getMediaProjection(-1, allowed);
        thread.start();
        Handler h = new Handler(thread.getLooper());
        projection.registerCallback(new MediaProjection.Callback() { @Override public void onStop() { service.stopScreen(); } }, h);
        DisplayMetrics m = new DisplayMetrics();
        s.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(m);
        // a square that fits both ways up, so turning the phone needs nothing new
        int side = Math.min(1280, Math.max(m.widthPixels, m.heightPixels));
        float k = (float) side / Math.max(m.widthPixels, m.heightPixels);
        int w = Math.round(m.widthPixels * k) & ~1, t = Math.round(m.heightPixels * k) & ~1;
        reader = ImageReader.newInstance(w, t, PixelFormat.RGBA_8888, 3);
        reader.setOnImageAvailableListener(this::picture, h);
        display = projection.createVirtualDisplay("Doodle Phone Connect", w, t, Math.round(m.densityDpi * k), DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, h);
        s.core.pool.execute(() -> {
            try { x.offer("stream", new JSONObject().put("what", "screen"), -1, o -> { DataOutputStream d = new DataOutputStream(o); byte[] old = null; for (int still = 0; !off; ) { byte[] b = take(); if (b == null) { if (old == null || ++still < 8) continue; b = old; } still = 0; old = b; d.writeInt(b.length); d.write(b); d.flush(); } }); }
            catch (Exception e) { Log.i(Core.TAG, "screen: " + e); }
            service.stopScreen();
        });
    }

    private void picture(ImageReader r) {
        try (Image i = r.acquireLatestImage()) {
            long now = android.os.SystemClock.uptimeMillis();
            if (i == null || off) return;
            if (now - last < 80) { Thread.sleep(80 - (now - last)); }
            last = android.os.SystemClock.uptimeMillis();
            Image.Plane p = i.getPlanes()[0];
            int w = i.getWidth(), h = i.getHeight(), wide = p.getRowStride() / p.getPixelStride();
            Bitmap b = Bitmap.createBitmap(wide, h, Bitmap.Config.ARGB_8888);
            b.copyPixelsFromBuffer(p.getBuffer());
            Bitmap c = wide == w ? b : Bitmap.createBitmap(b, 0, 0, w, h);
            ByteArrayOutputStream o = new ByteArrayOutputStream(120000);
            c.compress(Bitmap.CompressFormat.JPEG, 72, o);
            if (c != b) c.recycle();
            b.recycle();
            synchronized (this) { next = o.toByteArray(); notifyAll(); }
        } catch (InterruptedException | IllegalStateException e) { /* stopping */ }
    }
    private synchronized byte[] take() throws IOException { try { if (next == null && !off) wait(1000); } catch (InterruptedException e) { throw new IOException(e); } byte[] b = next; next = null; return b; }

    void stop() {
        if (off) return;
        off = true;
        synchronized (this) { notifyAll(); }
        if (display != null) display.release();
        projection.stop();
        reader.close();
        thread.quitSafely();
    }
}
