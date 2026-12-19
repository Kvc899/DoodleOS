package org.doodleos.connect;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import javax.security.auth.x500.X500Principal;

/**
 * The link with the computer. The other side is services/doodled/phone.py; what's on the line is described there.
 *
 * The computer calls out with a small broadcast, the phone opens the connection (and is the TLS server in it). There are no
 * certificate authorities: pairing means that both people saw the same eight letters, and from then on only that certificate counts.
 */
final class Core {
    static final String TAG = "doodle", KIND = "doodle.";
    static final int PORT = 1816, VERSION = 1, MOST = 4 << 20;
    static final String[] IN = {"ask", "answer", "event", "notification.request", "notification.reply", "notification.action", "clipboard", "clipboard.image", "share.request",
            "share.request.update", "findmyphone.request", "telephony.request_mute", "ping", "mpris", "mousepad.keyboardstate"};
    static final String[] OUT = {"ask", "answer", "event", "stream", "battery", "notification", "clipboard", "share.request", "telephony", "ping",
            "findmyphone.request", "mousepad.request", "mpris.request"};

    /** What the rest of the app hears about. */
    interface Ears { void got(Link x, String kind, JSONObject body, JSONObject packet) throws Exception; void linked(Link x); void left(Link x); void changed(); }

    private static Core one;
    static synchronized Core get(Context c) { if (one == null) one = new Core(c.getApplicationContext()); return one; }

    final Context app;
    final SharedPreferences prefs;
    final ExecutorService pool = Executors.newCachedThreadPool();
    final Map<String, Link> links = new ConcurrentHashMap<>();
    final Map<String, JSONObject> asking = new ConcurrentHashMap<>();         // pairing: id -> {key, stamp, them}
    final Map<String, BlockingQueue<JSONObject>> waiting = new ConcurrentHashMap<>();
    private final Map<String, Long> tried = new ConcurrentHashMap<>();
    volatile Ears ears;
    volatile String error = "";
    private volatile DatagramSocket udp;
    private WifiManager.MulticastLock lock;
    private String id;
    private X509Certificate cert;
    private SSLContext tls;

    private Core(Context c) { app = c; prefs = c.getSharedPreferences("link", Context.MODE_PRIVATE); }

    // ------------------------------------------------------------ who we are
    synchronized void identity() throws Exception {
        if (tls != null) return;
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        id = prefs.getString("id", null);
        if (id == null || !ks.containsAlias("link")) {                        // the key never leaves the phone's safe place
            id = UUID.randomUUID().toString().replace("-", "");
            long now = System.currentTimeMillis(), day = 86400000L;
            KeyPairGenerator g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
            g.initialize(new KeyGenParameterSpec.Builder("link", KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                    .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
                    .setCertificateSubject(new X500Principal("CN=" + id)).setCertificateSerialNumber(BigInteger.TEN)
                    .setCertificateNotBefore(new Date(now - 365 * day)).setCertificateNotAfter(new Date(now + 7300 * day)).build());
            g.generateKeyPair();
            prefs.edit().putString("id", id).remove("computers").apply();
        }
        cert = (X509Certificate) ks.getCertificate("link");
        KeyManagerFactory k = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        k.init(ks, null);
        SSLContext t = SSLContext.getInstance("TLS");
        // Any certificate gets through the handshake; right after it, it's compared with the one that was paired (see Link and fetch).
        t.init(k.getKeyManagers(), new TrustManager[]{new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] c, String a) { }
            public void checkServerTrusted(X509Certificate[] c, String a) { }
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }}, null);
        tls = t;
    }

    String name() {
        String n = prefs.getString("name", null);
        if (n == null) n = Settings.Global.getString(app.getContentResolver(), "device_name");
        if (n == null || n.trim().isEmpty()) n = Build.MODEL;
        n = n.replaceAll("[\"',;:.!?()\\[\\]<>]", "").trim();
        return n.isEmpty() ? "Phone" : n.substring(0, Math.min(32, n.length()));
    }

    static byte[] packet(String kind, JSONObject body, JSONObject more) throws JSONException {
        JSONObject p = more == null ? new JSONObject() : more;
        p.put("id", System.currentTimeMillis()).put("type", KIND + kind).put("body", body);
        return (p + "\n").getBytes(StandardCharsets.UTF_8);
    }

    byte[] hello() throws JSONException {
        boolean big = app.getResources().getConfiguration().smallestScreenWidthDp >= 600;
        return packet("identity", new JSONObject().put("deviceId", id).put("deviceName", name()).put("protocolVersion", VERSION).put("deviceType", big ? "tablet" : "phone").put("tcpPort", PORT)
                .put("incomingCapabilities", new JSONArray(Arrays.asList(IN))).put("outgoingCapabilities", new JSONArray(Arrays.asList(OUT))), null);
    }

    static JSONObject readHello(String line) throws JSONException {
        JSONObject p = new JSONObject(line), b = p.getJSONObject("body");
        if (!p.optString("type").equals(KIND + "identity") || !b.optString("deviceId").matches("[A-Za-z0-9_-]{32,38}") || b.optInt("protocolVersion") < 1) throw new JSONException("not an identity");
        return b;
    }

    static String clean(String s, int most) { s = s.replaceAll("[\\x00-\\x1f<>]", ""); return s.substring(0, Math.min(most, s.length())); }

    // ------------------------------------------------------------ the computers we know
    synchronized JSONObject known() { try { return new JSONObject(prefs.getString("computers", "{}")); } catch (JSONException e) { return new JSONObject(); } }
    JSONObject known(String i) { return known().optJSONObject(i); }
    synchronized void remember(String i, JSONObject v) throws JSONException { JSONObject k = known(); if (v == null) k.remove(i); else k.put(i, v); prefs.edit().putString("computers", k.toString()).apply(); }

    /** The computer that's meant when nothing else is said. */
    Link here() { String p = prefs.getString("last", ""); Link x = links.get(p); if (x != null && x.paired()) return x; for (Link y : links.values()) if (y.paired()) return y; return null; }

    // ------------------------------------------------------------ finding each other
    boolean on() { return udp != null; }

    synchronized void start() {
        if (udp != null) return;
        try {
            identity();
            WifiManager w = (WifiManager) app.getSystemService(Context.WIFI_SERVICE);
            lock = w.createMulticastLock("doodle-connect");                   // without it a sleeping phone doesn't hear the computer's call
            lock.setReferenceCounted(false);
            lock.acquire();
            DatagramSocket u = new DatagramSocket(null);
            u.setReuseAddress(true);
            u.setBroadcast(true);
            u.bind(new InetSocketAddress(PORT));
            udp = u;
            pool.execute(() -> listen(u));
            callOut();
        } catch (Exception e) { error = "The link couldn’t start: " + e.getMessage(); Log.w(TAG, e); }
    }

    synchronized void stop() {
        DatagramSocket u = udp; udp = null;
        if (u != null) u.close();
        if (lock != null && lock.isHeld()) lock.release();
        for (Link x : links.values()) x.close();
    }

    private void listen(DatagramSocket u) {
        byte[] b = new byte[65535];
        while (udp == u) {
            try {
                DatagramPacket p = new DatagramPacket(b, b.length);
                u.receive(p);
                JSONObject h = readHello(new String(b, 0, p.getLength(), StandardCharsets.UTF_8));
                String i = h.getString("deviceId");
                if (i.equals(id) || links.containsKey(i) || !near(p.getAddress()) || !(known(i) != null || searching())) continue;
                connect(p.getAddress(), h.optInt("tcpPort", PORT), i);
            } catch (JSONException e) { /* somebody else's message */
            } catch (IOException e) { if (udp != u) return; }
        }
    }

    private long until;
    boolean searching() { return System.currentTimeMillis() < until; }
    void search(boolean on) { until = on ? System.currentTimeMillis() + 600000 : 0; if (on) pool.execute(this::callOut); else for (Link x : links.values()) if (!x.paired()) x.close(); }

    static boolean near(InetAddress a) { return a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress(); }

    /** "I'm here": the computers that know this phone answer. Also tries the last address, for networks that drop broadcasts. */
    void callOut() {
        DatagramSocket u = udp;
        if (u == null) return;
        try {
            byte[] m = hello();
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null && near(a.getAddress())) try { u.send(new DatagramPacket(m, m.length, a.getBroadcast(), PORT)); } catch (IOException e) { /* next */ }
            }
            JSONObject k = known();
            for (java.util.Iterator<String> it = k.keys(); it.hasNext(); ) {
                String i = it.next(), ip = k.getJSONObject(i).optString("ip");
                if (!links.containsKey(i) && !ip.isEmpty()) connect(InetAddress.getByName(ip), k.getJSONObject(i).optInt("port", PORT), i);
            }
        } catch (Exception e) { Log.w(TAG, "call: " + e); }
    }

    /** From the QR code or typed in. */
    void connectTo(String host, int port) throws IOException {
        if (!host.matches("\\d{1,3}(\\.\\d{1,3}){3}") || port < 1024 || port > 65535) throw new IOException("That isn’t an address in your network.");
        InetAddress a = InetAddress.getByName(host);
        if (!near(a)) throw new IOException("That isn’t an address in your network.");
        search(true);
        connect(a, port, null);
    }

    private void connect(InetAddress a, int port, String who) {
        long now = System.currentTimeMillis();
        String k = a.getHostAddress() + ":" + port;
        Long last = tried.put(k, now);
        if (last != null && now - last < 1500) return;
        pool.execute(() -> { try { new Link(a, port, who).run(); } catch (Exception e) { Log.i(TAG, "connect " + k + ": " + e); } });
    }

    // ------------------------------------------------------------ one computer that's connected
    final class Link {
        final String ip, id;
        final int port;
        final X509Certificate other;
        JSONObject info;
        private final SSLSocket s;
        private final OutputStream out;
        private final InputStream in;
        volatile boolean dead;
        final long since = System.currentTimeMillis();
        JSONObject state = new JSONObject();                                  // what the computer said about itself

        Link(InetAddress a, int port, String who) throws Exception {
            Socket raw = new Socket();
            raw.connect(new InetSocketAddress(a, port), 6000);
            raw.setTcpNoDelay(true);
            raw.setKeepAlive(true);
            raw.setSoTimeout(12000);
            raw.getOutputStream().write(hello());
            raw.getOutputStream().flush();
            s = (SSLSocket) tls.getSocketFactory().createSocket(raw, a.getHostAddress(), port, true);
            s.setUseClientMode(false);
            s.setNeedClientAuth(true);
            s.startHandshake();
            other = (X509Certificate) s.getSession().getPeerCertificates()[0];
            out = s.getOutputStream();
            out.write(hello());                                               // again, now that nobody can change it on the way
            out.flush();
            in = new BufferedInputStream(s.getInputStream());
            info = readHello(line(in));
            id = info.getString("deviceId");
            ip = a.getHostAddress();
            this.port = port;
            JSONObject k = known(id);
            boolean right = Arrays.asList(other.getSubjectX500Principal().getName().split(",")).contains("CN=" + id);
            if (!right || who != null && !who.equals(id) || k != null && !k.optString("cert").equals(b64(other.getEncoded())) || k == null && !searching()) { s.close(); throw new IOException("another certificate"); }
            s.setSoTimeout(0);
        }

        boolean paired() { return known(id) != null; }
        String name() { return clean(info.optString("deviceName", "Computer"), 40); }

        void run() throws Exception {
            Link old = links.put(id, this);
            if (old != null) old.close();
            if (paired()) welcome();
            tell();
            try {
                for (String l; !dead && (l = line(in)) != null; ) {
                    try {
                        JSONObject p = new JSONObject(l), b = p.optJSONObject("body");
                        String t = p.optString("type");
                        if (t.startsWith(KIND)) got(t.substring(KIND.length()), b == null ? new JSONObject() : b, p);
                    } catch (Exception e) { Log.w(TAG, "skipped a message: " + e); }
                }
            } catch (IOException e) { /* gone */
            } finally {
                close();
                if (links.remove(id, this)) { asking.remove(id); if (ears != null) ears.left(this); tell(); }
            }
        }

        private void welcome() throws JSONException {
            remember(id, known(id).put("ip", ip).put("port", port).put("name", name()));
            prefs.edit().putString("last", id).apply();
            if (ears != null) ears.linked(this);
        }

        private void got(String kind, JSONObject b, JSONObject p) throws Exception {
            if (kind.equals("pair")) { pairing(b); return; }
            if (!paired()) return;
            if (kind.equals("answer")) { BlockingQueue<JSONObject> q = waiting.get(id + b.optString("n")); if (q != null) q.offer(b); return; }
            if (ears != null) ears.got(this, kind, b, p);
        }

        // ---- pairing
        void pair() throws Exception {
            JSONObject a = asking.get(id);
            if (a != null && a.optBoolean("them")) { answer(true); return; }
            long stamp = System.currentTimeMillis() / 1000;
            asking.put(id, new JSONObject().put("key", key(stamp)).put("stamp", stamp).put("them", false));
            send("pair", new JSONObject().put("pair", true).put("timestamp", stamp));
            late(stamp);
        }
        void answer(boolean yes) throws Exception {
            JSONObject a = asking.remove(id);
            if (a == null) return;
            send("pair", new JSONObject().put("pair", yes));
            if (yes && a.optBoolean("them")) trust();
            tell();
        }
        private void late(long stamp) {
            pool.execute(() -> { try { Thread.sleep(30000); } catch (InterruptedException e) { return; } JSONObject a = asking.get(id); if (a != null && a.optLong("stamp") == stamp) { asking.remove(id); error = "The computer didn’t answer in time. Try again."; tell(); } });
            tell();
        }
        private void trust() throws Exception { remember(id, new JSONObject().put("name", name()).put("cert", b64(other.getEncoded())).put("ip", ip).put("port", port)); asking.remove(id); until = 0; error = ""; welcome(); tell(); }
        private void pairing(JSONObject b) throws Exception {
            JSONObject a = asking.get(id);
            if (!b.optBoolean("pair")) { asking.remove(id); if (paired()) remember(id, null); tell(); return; }
            if (a != null && !a.optBoolean("them")) { trust(); return; }
            long stamp = b.optLong("timestamp");
            if (Math.abs(stamp - System.currentTimeMillis() / 1000) > 1800) { error = "The clocks of the phone and the computer don’t match. Set both to automatic time."; send("pair", new JSONObject().put("pair", false)); tell(); return; }
            if (paired()) remember(id, null);                                 // it forgot us: start over, with a new question
            asking.put(id, new JSONObject().put("key", key(stamp)).put("stamp", stamp).put("them", true));
            late(stamp);
        }
        /** The same on both sides only if nobody sits in between. */
        private String key(long stamp) throws Exception {
            byte[] a = cert.getPublicKey().getEncoded(), b = other.getPublicKey().getEncoded();
            boolean first = compare(a, b) > 0;
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            d.update(first ? a : b); d.update(first ? b : a); d.update(Long.toString(stamp).getBytes(StandardCharsets.UTF_8));
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(String.format("%02X", x));
            return s.substring(0, 8);
        }
        void forget() throws JSONException { try { send("pair", new JSONObject().put("pair", false)); } catch (IOException e) { /* gone already */ } remember(id, null); close(); }

        // ---- sending
        void send(String kind, JSONObject body) throws IOException { send(kind, body, null); }
        void send(String kind, JSONObject body, JSONObject more) throws IOException {
            byte[] b;
            try { b = packet(kind, body, more); } catch (JSONException e) { throw new IOException(e); }
            synchronized (out) { out.write(b); out.flush(); }
        }
        JSONObject ask(String what, JSONObject body, int secs) throws Exception {
            String n = body.has("n") ? body.getString("n") : UUID.randomUUID().toString().substring(0, 12);
            BlockingQueue<JSONObject> q = new LinkedBlockingQueue<>(1);
            waiting.put(id + n, q);
            try {
                send("ask", body.put("n", n).put("what", what));
                JSONObject a = null;
                for (long end = System.currentTimeMillis() + secs * 1000L; a == null && !dead && System.currentTimeMillis() < end; ) a = q.poll(500, TimeUnit.MILLISECONDS);
                if (a == null) throw new IOException(dead ? "The computer went away." : "The computer didn’t answer.");
                if (!a.optBoolean("ok")) throw new IOException(a.optString("error", "That didn’t work."));
                return a;
            } finally { waiting.remove(id + n); }
        }

        /** Opens a port for one payload and says so in a message; the computer fetches it. */
        void offer(String kind, JSONObject body, long size, Writer w) throws Exception {
            try (ServerSocket srv = new ServerSocket(0, 1)) {
                srv.setSoTimeout(20000);
                send(kind, body, new JSONObject().put("payloadSize", size).put("payloadTransferInfo", new JSONObject().put("port", srv.getLocalPort())));
                Socket raw;
                do raw = srv.accept(); while (!raw.getInetAddress().getHostAddress().equals(ip) && closed(raw));
                raw.setSoTimeout(30000);
                try (SSLSocket t = (SSLSocket) tls.getSocketFactory().createSocket(raw, ip, raw.getPort(), true)) {
                    t.setUseClientMode(false);
                    t.setNeedClientAuth(true);
                    t.startHandshake();
                    if (!Arrays.equals(t.getSession().getPeerCertificates()[0].getEncoded(), other.getEncoded())) throw new IOException("another computer asked for it");
                    OutputStream o = t.getOutputStream();
                    w.write(o);
                    o.flush();
                }
            }
        }
        private boolean closed(Socket r) throws IOException { r.close(); return true; }

        /** Fetches what the computer offers. */
        long fetch(JSONObject p, OutputStream o, long most, Step step) throws Exception {
            int at = p.getJSONObject("payloadTransferInfo").getInt("port");
            if (at < 1024 || at > 65535) throw new IOException("bad port");
            Socket raw = new Socket();
            raw.connect(new InetSocketAddress(ip, at), 10000);
            raw.setSoTimeout(30000);
            try (SSLSocket t = (SSLSocket) tls.getSocketFactory().createSocket(raw, ip, at, true)) {
                t.startHandshake();
                if (!Arrays.equals(t.getSession().getPeerCertificates()[0].getEncoded(), other.getEncoded())) throw new IOException("another computer answered");
                InputStream in = t.getInputStream();
                byte[] b = new byte[131072];
                long n = 0;
                for (int k; n < most && (k = in.read(b, 0, (int) Math.min(b.length, most - n))) > 0; ) { o.write(b, 0, k); n += k; if (step != null) step.at(n); }
                return n;
            }
        }

        void close() { dead = true; try { s.close(); } catch (IOException e) { /* closed */ } }
    }
    interface Writer { void write(OutputStream o) throws Exception; }
    interface Step { void at(long n); }

    void tell() { Ears e = ears; if (e != null) e.changed(); }

    static String b64(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
    private static int compare(byte[] a, byte[] b) { for (int i = 0; i < Math.min(a.length, b.length); i++) if (a[i] != b[i]) return (a[i] & 255) - (b[i] & 255); return a.length - b.length; }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(512);
        for (int c; (c = in.read()) >= 0; ) { if (c == '\n') return b.toString("UTF-8"); b.write(c); if (b.size() > MOST) throw new IOException("too long"); }
        return null;
    }

    /** The network's name isn't readable without location access, so only what kind it is. */
    String network() {
        ConnectivityManager c = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network n = c.getActiveNetwork();
        LinkProperties l = n == null ? null : c.getLinkProperties(n);
        String i = l == null ? null : l.getInterfaceName();
        return i == null ? "Offline" : i.startsWith("wlan") ? "Wi-Fi" : i.startsWith("eth") ? "Cable" : "Mobile data";
    }
}
