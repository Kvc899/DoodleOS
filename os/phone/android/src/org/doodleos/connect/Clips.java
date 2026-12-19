package org.doodleos.connect;

import android.accessibilityservice.AccessibilityService;
import android.app.KeyguardManager;
import android.content.res.Resources;
import android.graphics.PixelFormat;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;

/** Notices that something was copied, so it can be pasted on the computer. Android doesn't tell apps in the background, and only
 *  lets an app that has the focus read the clipboard. So: somebody taps "Copy" (or Android shows its own "copied" bubble), an
 *  invisible window gets the focus for a moment, and LinkService.copied() looks. It can't see what's on the screen: see res/xml/clips.xml. */
public final class Clips extends AccessibilityService {
    static Clips me;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable look = this::look;
    private String[] words = {};
    private View eye;

    @Override protected void onServiceConnected() {
        me = this;
        Resources r = Resources.getSystem();                                   // in the phone's own language
        words = new String[]{r.getString(android.R.string.copy).toLowerCase(), r.getString(android.R.string.cut).toLowerCase(), "copied", "clipboard"};
        if (LinkService.me != null) LinkService.me.refresh(); else LinkService.start(this);
    }
    @Override public void onDestroy() { me = null; main.removeCallbacksAndMessages(null); shut(); if (LinkService.me != null) LinkService.me.refresh(); super.onDestroy(); }
    @Override public void onInterrupt() { }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        boolean system = "com.android.systemui".contentEquals(e.getPackageName() == null ? "" : e.getPackageName());
        if (e.getEventType() != AccessibilityEvent.TYPE_VIEW_CLICKED && !system && !"android.widget.Toast".contentEquals(e.getClassName() == null ? "" : e.getClassName())) return;
        // Android 13 and later show a small panel after something was copied (from any app, also where "Copy" isn't announced)
        boolean hit = system && e.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && "android.widget.FrameLayout".contentEquals(e.getClassName() == null ? "" : e.getClassName()) && e.getText().isEmpty();
        hit |= says(e.getContentDescription());
        for (CharSequence t : e.getText()) hit |= says(t);
        if (hit) { main.removeCallbacks(look); main.postDelayed(look, 250); }    // the app needs a moment to put it there
    }
    private boolean says(CharSequence t) {
        if (t == null || t.length() > 60) return false;
        String s = t.toString().toLowerCase();
        for (String w : words) if (s.contains(w)) return true;
        return false;
    }

    private void look() {
        LinkService s = LinkService.me;
        if (s == null || !s.want("clipboard") || eye != null || getSystemService(KeyguardManager.class).isKeyguardLocked()) return;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(1, 1, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM, PixelFormat.TRANSLUCENT);      // the keyboard stays where it is
        eye = new View(this) {
            @Override public void onWindowFocusChanged(boolean f) { if (f) { if (LinkService.me != null) LinkService.me.copied(); main.post(Clips.this::shut); } }
        };
        try { getSystemService(WindowManager.class).addView(eye, p); } catch (RuntimeException e) { eye = null; return; }
        main.postDelayed(this::shut, 800);
    }
    private void shut() { if (eye == null) return; try { getSystemService(WindowManager.class).removeView(eye); } catch (RuntimeException e) { /* gone */ } eye = null; }
}
