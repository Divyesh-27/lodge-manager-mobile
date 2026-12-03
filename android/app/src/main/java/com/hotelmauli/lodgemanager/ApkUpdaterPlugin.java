package com.hotelmauli.lodgemanager;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Self-update from GitHub Releases (src/update/updater.ts).
 *
 * download: streams the release APK into this app's own Download folder
 *   (Android/data/<app>/files/Download/updates, no storage permission needed),
 *   hashing it on the way; a SHA-256 mismatch deletes the file.
 * install: checks the APK is this app, signed with the same key, then hands it
 *   to Android's package installer, which always asks the user to confirm.
 *
 * Only https URLs from github.com/<REPO>/releases/download/ are accepted.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final String REPO_PATH = "/divyesh-27/lodge-manager-mobile/releases/download/";
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_BYTES = 200L * 1024 * 1024;

    private File updatesDir() {
        File base = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        File dir = new File(base != null ? base : getContext().getFilesDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String fileName = call.getString("fileName", "update.apk");
        String expectedSha = call.getString("sha256");
        if (url == null || !isTrustedUrl(url)) {
            call.reject("Refusing to download from an unexpected address.");
            return;
        }
        final String safeName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!safeName.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            call.reject("Not an APK file.");
            return;
        }

        new Thread(() -> {
            File dir = updatesDir();
            // Keep only the update being downloaded: old APKs just take space.
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                f.delete();
            File out = new File(dir, safeName);
            HttpURLConnection conn = null;
            try {
                conn = open(url);
                long total = conn.getContentLengthLong();
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                long received = 0;
                long lastEmit = 0;
                try (InputStream in = conn.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        sha.update(buf, 0, n);
                        received += n;
                        if (received > MAX_BYTES) throw new Exception("The download is larger than expected.");
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 200) {
                            lastEmit = now;
                            JSObject p = new JSObject();
                            p.put("received", received);
                            p.put("total", total);
                            notifyListeners("downloadProgress", p);
                        }
                    }
                }
                if (total > 0 && received != total) throw new Exception("The download was cut off. Please try again.");
                String hex = toHex(sha.digest());
                if (expectedSha != null && !expectedSha.isEmpty() && !expectedSha.equalsIgnoreCase(hex)) {
                    throw new Exception("The downloaded file is damaged (checksum does not match). Please try again.");
                }
                JSObject res = new JSObject();
                res.put("path", out.getAbsolutePath());
                res.put("size", received);
                res.put("sha256", hex);
                call.resolve(res);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : "Download failed.", e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    /** Whether Android lets this app open the package installer ("Install unknown apps"). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject res = new JSObject();
        res.put("allowed", installAllowed());
        call.resolve(res);
    }

    /** Opens this app's "Install unknown apps" switch in Android settings. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        File file = path == null ? null : new File(path);
        try {
            if (file == null || !file.isFile()
                    || !file.getCanonicalPath().startsWith(updatesDir().getCanonicalPath() + File.separator)) {
                call.reject("The downloaded update was not found. Please download it again.");
                return;
            }
        } catch (Exception e) {
            call.reject("The downloaded update was not found.", e);
            return;
        }
        if (!installAllowed()) {
            call.reject("Allow \"Install unknown apps\" for this app, then tap Install again.", "INSTALL_NOT_ALLOWED");
            return;
        }
        String problem = checkSameApp(file);
        if (problem != null) {
            call.reject(problem, "WRONG_APK");
            return;
        }
        try {
            Context ctx = getContext();
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the installer: " + e.getMessage(), e);
        }
    }

    // ---------- helpers ----------

    private boolean installAllowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private static boolean isTrustedUrl(String url) {
        try {
            URL u = new URL(url);
            return "https".equalsIgnoreCase(u.getProtocol())
                    && "github.com".equalsIgnoreCase(u.getHost())
                    && u.getPath().toLowerCase(Locale.ROOT).startsWith(REPO_PATH)
                    && u.getPath().toLowerCase(Locale.ROOT).endsWith(".apk");
        } catch (Exception e) {
            return false;
        }
    }

    /** GitHub answers with a redirect to its file host; follow https redirects only. */
    private static HttpURLConnection open(String url) throws Exception {
        String current = url;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("Accept", "application/octet-stream");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String next = c.getHeaderField("Location");
                c.disconnect();
                if (next == null) throw new Exception("Download failed (redirect without address).");
                URL nu = new URL(new URL(current), next);
                if (!"https".equalsIgnoreCase(nu.getProtocol())) throw new Exception("Refusing a non-https download.");
                current = nu.toString();
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new Exception("Download failed (HTTP " + code + ").");
            }
            return c;
        }
        throw new Exception("Download failed (too many redirects).");
    }

    /** null when the APK is this app signed with the same key; otherwise a reason for the user. */
    @SuppressWarnings("deprecation")
    private String checkSameApp(File apk) {
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (archive == null) return "The downloaded file is not a valid app. Please try again.";
        if (!pkg.equals(archive.packageName)) return "This file is a different app (" + archive.packageName + "), not an update.";
        try {
            PackageInfo installed = pm.getPackageInfo(pkg, flags);
            Set<String> a = signerSet(archive);
            Set<String> b = signerSet(installed);
            if (!a.isEmpty() && !b.isEmpty() && !a.equals(b)) {
                return "This update was signed with a different key than the installed app, so Android cannot install it over this one. "
                        + "Uninstall the app and install the new APK, or publish an APK signed with the same key.";
            }
        } catch (Exception ignored) {
            // If the check itself fails, Android's installer still verifies the signature.
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> signerSet(PackageInfo info) throws Exception {
        Signature[] sigs;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            sigs = info.signingInfo == null ? null
                    : (info.signingInfo.hasMultipleSigners() ? info.signingInfo.getApkContentsSigners() : info.signingInfo.getSigningCertificateHistory());
            // Compare the current signer only (last in the rotation history).
            if (sigs != null && !info.signingInfo.hasMultipleSigners() && sigs.length > 0) sigs = new Signature[]{sigs[sigs.length - 1]};
        } else {
            sigs = info.signatures;
        }
        Set<String> out = new HashSet<>();
        if (sigs == null) return out;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        for (Signature s : sigs) out.add(toHex(md.digest(s.toByteArray())));
        return out;
    }

    private static String toHex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }
}
