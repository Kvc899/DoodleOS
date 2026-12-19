import com.android.apksig.ApkSigner;

import java.io.File;
import java.io.FileInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.List;

/** Signs the app: Sign KEYSTORE KEYPASS-FILE IN.apk OUT.apk */
class Sign {
    public static void main(String[] a) throws Exception {
        char[] pass = Files.readString(Path.of(a[1])).trim().toCharArray();
        KeyStore k = KeyStore.getInstance("PKCS12");
        try (FileInputStream f = new FileInputStream(a[0])) { k.load(f, pass); }
        String n = k.aliases().nextElement();
        ApkSigner.SignerConfig s = new ApkSigner.SignerConfig.Builder("DOODLE", (PrivateKey) k.getKey(n, pass), List.of((X509Certificate) k.getCertificate(n))).build();
        new ApkSigner.Builder(List.of(s)).setInputApk(new File(a[2])).setOutputApk(new File(a[3])).setMinSdkVersion(29).setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(true).setAlignmentPreserved(false).build().sign();
    }
}
