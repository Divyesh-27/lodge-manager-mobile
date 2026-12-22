package com.hotelmauli.lodgemanager;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Opens Android's print dialog for a PDF the app wrote to its cache
 * (src/print/deliver.ts). Public PrintManager APIs only. The dialog lists
 * Wi-Fi printers and "Save as PDF"; nothing prints until the user taps Print.
 */
@CapacitorPlugin(name = "PdfPrint")
public class PdfPrintPlugin extends Plugin {

    @PluginMethod
    public void print(PluginCall call) {
        String path = call.getString("path");
        String jobName = call.getString("jobName", "Receipt");
        if (path == null || path.isEmpty()) {
            call.reject("No PDF path given.");
            return;
        }
        String filePath = path.startsWith("file://") ? Uri.parse(path).getPath() : path;
        File file = filePath == null ? null : new File(filePath);
        // Only files inside this app's cache: the plugin is not a way to read other files.
        File cacheDir = getContext().getCacheDir();
        try {
            if (file == null || !file.getCanonicalPath().startsWith(cacheDir.getCanonicalPath() + File.separator) || !file.isFile()) {
                call.reject("Receipt file not found.");
                return;
            }
        } catch (Exception e) {
            call.reject("Receipt file not found.", e);
            return;
        }

        final File pdf = file;
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .build();
                pm.print(jobName, new FileAdapter(pdf, jobName), attrs);
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not open the print dialog: " + e.getMessage(), e);
            }
        });
    }

    private static final String[] WHATSAPP_PACKAGES = {"com.whatsapp", "com.whatsapp.w4b"};

    private String installedWhatsApp() {
        PackageManager pm = getContext().getPackageManager();
        for (String pkg : WHATSAPP_PACKAGES) {
            try {
                pm.getPackageInfo(pkg, 0);
                return pkg;
            } catch (PackageManager.NameNotFoundException ignored) {
                // try the next one
            }
        }
        return null;
    }

    /** Whether WhatsApp (or WhatsApp Business) is installed. */
    @PluginMethod
    public void whatsAppStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("installed", installedWhatsApp() != null);
        call.resolve(ret);
    }

    /**
     * Opens WhatsApp on the guest's own chat: with a PDF from this app's cache
     * attached (receipt, bill), or with a message only (a form link). The user
     * still taps Send in WhatsApp; nothing is sent by the app.
     * phone: digits with country code, e.g. 919876543210.
     */
    @PluginMethod
    public void sendWhatsApp(PluginCall call) {
        String phone = call.getString("phone", "");
        String text = call.getString("text", "");
        String path = call.getString("path");
        // No number with a PDF: WhatsApp shows its own chat list (purchase bills).
        boolean pickChat = (phone == null || phone.isEmpty()) && path != null && !path.isEmpty();
        if (!pickChat && (phone == null || !phone.matches("\\d{11,15}"))) {
            call.reject("Invalid mobile number.", "BAD_NUMBER");
            return;
        }
        String pkg = installedWhatsApp();
        if (pkg == null) {
            call.reject("WhatsApp is not installed.", "NO_WHATSAPP");
            return;
        }
        try {
            Intent intent;
            if (path != null && !path.isEmpty()) {
                String filePath = path.startsWith("file://") ? Uri.parse(path).getPath() : path;
                File file = filePath == null ? null : new File(filePath);
                File cacheDir = getContext().getCacheDir();
                if (file == null || !file.isFile() || !file.getCanonicalPath().startsWith(cacheDir.getCanonicalPath() + File.separator)) {
                    call.reject("PDF not found.");
                    return;
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                intent = new Intent(Intent.ACTION_SEND);
                intent.setType("application/pdf");
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                if (!text.isEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text);
                // WhatsApp opens this contact's chat directly instead of its picker.
                if (!pickChat) intent.putExtra("jid", phone + "@s.whatsapp.net");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + phone + "?text=" + Uri.encode(text)));
            }
            intent.setPackage(pkg);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("WhatsApp is not installed.", "NO_WHATSAPP");
        } catch (Exception e) {
            call.reject("Could not open WhatsApp: " + e.getMessage(), e);
        }
    }

    /** Hands an existing PDF file to the print framework unchanged. */
    private static class FileAdapter extends PrintDocumentAdapter {
        private final File file;
        private final String name;

        FileAdapter(File file, String name) {
            this.file = file;
            this.name = name;
        }

        @Override
        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                             CancellationSignal cancellationSignal, LayoutResultCallback callback,
                             android.os.Bundle extras) {
            if (cancellationSignal.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name + ".pdf")
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                    .build();
            callback.onLayoutFinished(info, !newAttributes.equals(oldAttributes));
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                            CancellationSignal cancellationSignal, WriteResultCallback callback) {
            try (InputStream in = new FileInputStream(file);
                 OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                byte[] buf = new byte[16 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (cancellationSignal.isCanceled()) {
                        callback.onWriteCancelled();
                        return;
                    }
                    out.write(buf, 0, n);
                }
                callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
            } catch (Exception e) {
                callback.onWriteFailed(e.getMessage());
            }
        }
    }
}
