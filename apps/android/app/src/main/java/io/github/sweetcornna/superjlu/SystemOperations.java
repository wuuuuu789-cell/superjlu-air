package io.github.sweetcornna.superjlu;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.Signature;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.webkit.MimeTypeMap;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

final class SystemOperations {
    private static final int FILE_PICK = 41, FILE_SAVE = 42;
    private static final String CLIP_TOKEN = "io.github.sweetcornna.superjlu.clip";
    private final MainActivity activity;
    private final ClipboardManager clipboard;
    private String clipToken;
    private long clipExpiry;
    private final Runnable clipExpiration = this::expireClipboard;
    private FileAction file;
    private RecoveredPick recoveredPick;
    private final AtomicBoolean updating = new AtomicBoolean();
    private static final String UPDATE_PATH_PREFIX = "/wuuuuu789-cell/superjlu-air/releases/download/";
    private static final String APK_MIME = "application/vnd.android.package-archive";
    private static final int MAX_UPDATE_BYTES = 32 * 1024 * 1024;
    private static final int MAX_UPDATE_REDIRECTS = 5;

    private record FileAction(int code, HostProtocol.Reply reply, File payload, String selection, int limit) {}
    private record RecoveredPick(Uri uri, String selection, String name) {}

    void saveState(Bundle state) {
        if (file != null) {
            state.putInt("documentCode", file.code());
            if (file.payload() != null) state.putString("documentPayload", file.payload().getName());
            state.putString("documentSelection", file.selection());
            state.putInt("documentLimit", file.limit());
        }
        if (recoveredPick != null) {
            state.putString("pickedUri", recoveredPick.uri().toString());
            state.putString("pickedSelection", recoveredPick.selection());
            state.putString("pickedName", recoveredPick.name());
        }
    }

    void restore(Bundle state) {
        if (state == null) return;
        if (state.containsKey("documentCode")) {
            String payload = state.getString("documentPayload");
            file = new FileAction(state.getInt("documentCode"), null,
                    payload == null ? null : new File(activity.getCacheDir(), payload),
                    state.getString("documentSelection"), state.getInt("documentLimit"));
        }
        String picked = state.getString("pickedUri");
        if (picked != null) recoveredPick = new RecoveredPick(Uri.parse(picked),
                state.getString("pickedSelection"), state.getString("pickedName"));
    }

    SystemOperations(MainActivity activity) {
        this.activity = activity;
        clipboard = activity.getSystemService(ClipboardManager.class);
    }

    static JSONObject decodeGray(String encoded, JSONObject options) throws HostFailure {
        byte[] bytes = WireJson.bytes(encoded);
        boolean mask = options != null && options.optString("mask").equals("rgb-lt-50");
        var decoding = new BitmapFactory.Options();
        decoding.inPremultiplied = false;
        var bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decoding);
        if (bitmap == null) throw new HostFailure("io", "无法解码图片");
        try {
            int width = bitmap.getWidth(), height = bitmap.getHeight();
            int[] row = new int[width];
            byte[] gray = new byte[Math.multiplyExact(width, height)];
            for (int y = 0; y < height; y++) {
                bitmap.getPixels(row, 0, width, 0, y, width, 1);
                for (int x = 0; x < width; x++) {
                    int color = row[x];
                    int r = (color >>> 16) & 255, g = (color >>> 8) & 255, b = color & 255;
                    gray[y * width + x] = (byte) (mask ? (r < 50 && g < 50 && b < 50 ? 0 : 255)
                            : (299 * r + 587 * g + 114 * b + 500) / 1000);
                }
            }
            return WireJson.object("width", width, "height", height, "pixels", WireJson.base64(gray));
        } finally {
            bitmap.recycle();
        }
    }

    void open(String url) throws HostFailure, java.net.URISyntaxException {
        URI target = new URI(url);
        String scheme = target.getScheme();
        if (scheme == null || target.getHost() == null || target.getRawUserInfo() != null
                || !(scheme.equalsIgnoreCase("https") || scheme.equalsIgnoreCase("http"))) {
            throw new HostFailure("denied", "外链必须是 HTTP 或 HTTPS");
        }
        var intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
        var generic = new Intent(Intent.ACTION_VIEW, Uri.parse(scheme.toLowerCase(Locale.ROOT) + "://browser.invalid/"))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        var packages = activity.getPackageManager();
        var browsers = new java.util.LinkedHashMap<ComponentName, ResolveInfo>();
        for (ResolveInfo candidate : packages.queryIntentActivities(generic,
                PackageManager.MATCH_DEFAULT_ONLY | PackageManager.GET_RESOLVED_FILTER)) {
            if (candidate.filter != null && candidate.filter.countDataAuthorities() == 0) {
                browsers.put(component(candidate), candidate);
            }
        }
        if (browsers.isEmpty()) throw new ActivityNotFoundException();
        ResolveInfo preferred = packages.resolveActivity(generic, PackageManager.MATCH_DEFAULT_ONLY);
        ComponentName defaultBrowser = preferred == null ? null : component(preferred);
        if (browsers.containsKey(defaultBrowser)) {
            activity.startActivity(intent.setComponent(defaultBrowser));
        } else if (browsers.size() == 1) {
            activity.startActivity(intent.setComponent(browsers.keySet().iterator().next()));
        } else {
            var targets = browsers.keySet().toArray(new ComponentName[0]);
            var names = browsers.values().stream().map(item -> item.loadLabel(packages)).toArray(CharSequence[]::new);
            new AlertDialog.Builder(activity).setTitle("打开浏览器")
                    .setItems(names, (dialog, index) -> activity.startActivity(intent.setComponent(targets[index]))).show();
        }
    }

    private static ComponentName component(ResolveInfo item) {
        return new ComponentName(item.activityInfo.packageName, item.activityInfo.name);
    }

    static URL validatedUpdateUrl(String rawUrl, int loopbackPort, boolean initial) throws HostFailure {
        URL url = HostAllowlist.requestUrl(rawUrl, loopbackPort);
        boolean localDebug = BuildConfig.DEBUG && loopbackPort != 0;
        if (!localDebug) {
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new HostFailure("denied", "安装包下载地址必须使用 HTTPS");
            }
            if (initial) {
                String host = url.getHost().toLowerCase(Locale.ROOT);
                String path = url.getPath();
                if (!"github.com".equals(host) || path == null
                        || !path.startsWith(UPDATE_PATH_PREFIX)
                        || !path.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                    throw new HostFailure("denied", "安装包地址不在允许的发布仓库内");
                }
            }
        }
        return url;
    }

    void installUpdate(String rawUrl, HostProtocol.Reply reply) throws HostFailure {
        int loopback = activity.loopbackPort();
        URL initial = validatedUpdateUrl(rawUrl, loopback, true);
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            var permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName()));
            activity.startActivity(permIntent);
            reply.success("permission");
            return;
        }
        if (!updating.compareAndSet(false, true)) {
            throw new HostFailure("denied", "正在下载更新，请稍候");
        }
        activity.app.network.execute(() -> {
            File staged = null;
            boolean handedOff = false;
            try {
                String id = UUID.randomUUID().toString();
                staged = ExportProvider.stage(activity, id);
                downloadApk(initial, loopback, staged);
                verifyDownloadedApk(staged);
                Uri uri = ExportProvider.uriFor(activity, id, "SuperJLU-Air-Update.apk", APK_MIME);
                handedOff = true;
                activity.main.post(() -> {
                    try {
                        var install = new Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, APK_MIME)
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(install);
                        reply.success("started");
                    } catch (Exception error) {
                        reply.error(error);
                    }
                });
            } catch (Exception error) {
                if (staged != null && !handedOff) staged.delete();
                reply.error(error instanceof HostFailure ? error : new HostFailure("network", "下载安装包失败，请检查网络或改用浏览器下载"));
            } finally {
                updating.set(false);
            }
        });
    }

    private static void downloadApk(URL initial, int loopbackPort, File target) throws Exception {
        URL current = initial;
        long deadline = SystemClock.elapsedRealtime() + 60_000L;
        for (int hops = 0; hops <= MAX_UPDATE_REDIRECTS; hops++) {
            long left = deadline - SystemClock.elapsedRealtime();
            if (left <= 0) throw new HostFailure("timeout", "下载超时，请重试或改用浏览器下载");
            var conn = (HttpURLConnection) (BuildConfig.DEBUG && loopbackPort != 0
                    ? current.openConnection(java.net.Proxy.NO_PROXY) : current.openConnection());
            try {
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setConnectTimeout((int) Math.min(15_000L, left));
                conn.setReadTimeout((int) Math.min(30_000L, left));
                conn.setRequestProperty("User-Agent", "SuperJLU-Air/" + BuildConfig.VERSION_NAME);
                conn.setRequestProperty("Accept", "application/octet-stream, */*");
                int status = conn.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = conn.getHeaderField("Location");
                    if (location == null || location.isEmpty()) throw new HostFailure("network", "下载跳转地址缺失");
                    current = validatedUpdateUrl(new URL(current, location).toString(), loopbackPort, false);
                    continue;
                }
                if (status != 200) throw new HostFailure("network", "下载返回状态码 " + status);
                long total = 0;
                byte[] header = new byte[4];
                int headerRead = 0;
                try (InputStream in = conn.getInputStream(); var out = new FileOutputStream(target)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (SystemClock.elapsedRealtime() >= deadline) throw new HostFailure("timeout", "下载超时，请重试或改用浏览器下载");
                        if (headerRead < 4) {
                            int copy = Math.min(4 - headerRead, n);
                            System.arraycopy(buf, 0, header, headerRead, copy);
                            headerRead += copy;
                        }
                        total += n;
                        if (total > MAX_UPDATE_BYTES) throw new HostFailure("io", "安装包体积异常");
                        out.write(buf, 0, n);
                    }
                }
                if (headerRead < 4 || header[0] != 0x50 || header[1] != 0x4B || header[2] != 0x03 || header[3] != 0x04) {
                    throw new HostFailure("io", "下载到的文件不是有效 APK 安装包");
                }
                return;
            } finally {
                conn.disconnect();
            }
        }
        throw new HostFailure("network", "下载重定向次数过多");
    }

    @SuppressWarnings("deprecation")
    private void verifyDownloadedApk(File apk) throws HostFailure {
        PackageManager pm = activity.getPackageManager();
        String self = activity.getPackageName();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : 0;
        PackageInfo archive, current;
        try {
            archive = Build.VERSION.SDK_INT >= 33
                    ? pm.getPackageArchiveInfo(apk.getPath(), PackageManager.PackageInfoFlags.of(flags))
                    : pm.getPackageArchiveInfo(apk.getPath(), flags);
            current = Build.VERSION.SDK_INT >= 33
                    ? pm.getPackageInfo(self, PackageManager.PackageInfoFlags.of(flags))
                    : pm.getPackageInfo(self, flags);
        } catch (PackageManager.NameNotFoundException e) {
            throw new HostFailure("io", "无法读取当前应用信息，请改用浏览器下载");
        }
        if (archive == null) throw new HostFailure("io", "安装包已损坏，请重试或改用浏览器下载");
        if (!self.equals(archive.packageName)) throw new HostFailure("denied", "安装包与当前应用不匹配");
        long next = Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
        long now = Build.VERSION.SDK_INT >= 28 ? current.getLongVersionCode() : current.versionCode;
        if (next < now) throw new HostFailure("denied", "安装包版本低于当前已安装版本");
        if (Build.VERSION.SDK_INT >= 28 && !sameSigners(archive, current)) {
            throw new HostFailure("denied", "安装包签名与当前应用不一致，请到发布页手动下载");
        }
    }

    @android.annotation.TargetApi(28)
    private static boolean sameSigners(PackageInfo a, PackageInfo b) {
        if (a.signingInfo == null || b.signingInfo == null) return false;
        Signature[] x = a.signingInfo.getApkContentsSigners(), y = b.signingInfo.getApkContentsSigners();
        return x != null && y != null && x.length > 0
                && new HashSet<>(Arrays.asList(x)).equals(new HashSet<>(Arrays.asList(y)));
    }

    void writeClipboard(String text, JSONObject opts) {
        var value = ClipData.newPlainText("SuperJLU", text);
        var extras = new PersistableBundle();
        if (Build.VERSION.SDK_INT >= 33 && opts != null && opts.optBoolean("sensitive")) {
            extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
        }
        activity.main.removeCallbacks(clipExpiration);
        clipToken = null;
        double expiry = opts == null ? 0 : opts.optDouble("expireSeconds", 0);
        if (expiry > 0) {
            clipToken = UUID.randomUUID().toString();
            clipExpiry = SystemClock.elapsedRealtime() + (long) (expiry * 1000);
            extras.putString(CLIP_TOKEN, clipToken);
            activity.main.postDelayed(clipExpiration, (long) (expiry * 1000));
        }
        value.getDescription().setExtras(extras);
        clipboard.setPrimaryClip(value);
    }

    String readClipboard() {
        expireClipboard();
        ClipData data = clipboard.getPrimaryClip();
        if (data == null || data.getItemCount() == 0) return "";
        CharSequence text = data.getItemAt(0).getText();
        return text == null ? "" : text.toString();
    }

    void clearClipboard() {
        activity.main.removeCallbacks(clipExpiration);
        clipToken = null;
        if (Build.VERSION.SDK_INT >= 28) clipboard.clearPrimaryClip();
        else clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
    }

    void expireClipboard() {
        if (clipToken == null || SystemClock.elapsedRealtime() < clipExpiry) return;
        if (Build.VERSION.SDK_INT >= 29 && !activity.hasWindowFocus()) return;
        ClipDescription description = clipboard.getPrimaryClipDescription();
        PersistableBundle extras = description == null ? null : description.getExtras();
        if (extras != null && clipToken.equals(extras.getString(CLIP_TOKEN))) clearClipboard();
        else clipToken = null;
    }

    void haptic(String kind) {
        int constant = switch (kind) {
            case "light", "selection" -> Build.VERSION.SDK_INT >= 34
                    ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
            case "medium" -> HapticFeedbackConstants.LONG_PRESS;
            case "success" -> Build.VERSION.SDK_INT >= 30
                    ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "warning", "error" -> Build.VERSION.SDK_INT >= 30
                    ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
            default -> throw new IllegalArgumentException("触感类型无效");
        };
        activity.web.performHapticFeedback(constant);
    }

    @SuppressWarnings("deprecation")
    void save(JSONObject request, byte[] payload, HostProtocol.Reply reply) throws Exception {
        String name = request.getString("name"), mime = request.getString("mime");
        if (name.isEmpty() || name.equals(".") || name.equals("..")
                || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf(0) >= 0) {
            throw new HostFailure("denied", "文件名无效");
        }
        ensureNoFile();
        var intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, name);
        try {
            File staged = File.createTempFile("document-", ".pending", activity.getCacheDir());
            try {
                try (var output = new FileOutputStream(staged)) { output.write(payload); }
                activity.startActivityForResult(intent, FILE_SAVE);
                file = new FileAction(FILE_SAVE, reply, staged, null, 0);
            } catch (Exception error) {
                staged.delete();
                throw error;
            }
        } catch (ActivityNotFoundException absent) {
            activity.app.files.execute(() -> {
                try {
                    Uri uri = ExportProvider.prepare(activity, name, mime, payload);
                    activity.main.post(() -> {
                        try {
                            var send = new Intent(Intent.ACTION_SEND).setType(mime)
                                    .putExtra(Intent.EXTRA_STREAM, uri)
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            send.setClipData(ClipData.newRawUri(name, uri));
                            activity.startActivity(Intent.createChooser(send, name));
                            reply.success("shared");
                        } catch (ActivityNotFoundException unavailable) {
                            reply.error(unavailable);
                        }
                    });
                } catch (Exception error) {
                    reply.error(error);
                }
            });
        }
    }

    @SuppressWarnings("deprecation")
    void pick(JSONObject request, HostProtocol.Reply reply) throws Exception {
        ensureNoFile();
        int max = request.getInt("maxBytes");
        if (max < 0) throw new IllegalArgumentException("文件长度无效");
        JSONArray accept = request.getJSONArray("accept");
        String selection = max + ":" + accept;
        var types = new java.util.LinkedHashSet<String>();
        boolean unknownType = false;
        for (int i = 0; i < accept.length(); i++) {
            String type = accept.getString(i).toLowerCase(Locale.ROOT);
            if (type.startsWith(".")) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
            if (type != null && type.contains("/")) types.add(type);
            else unknownType = true;
        }
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        if (unknownType || types.isEmpty() || types.contains("*/*")) intent.setType("*/*");
        else if (types.size() == 1) intent.setType(types.iterator().next());
        else intent.setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        var action = new FileAction(FILE_PICK, reply, null, selection, max);
        RecoveredPick recovered = recoveredPick;
        if (recovered == null || !selection.equals(recovered.selection())) {
            startPick(intent, action);
        } else {
            new AlertDialog.Builder(activity).setTitle("继续使用已选文件？")
                    .setMessage(recovered.name())
                    .setPositiveButton("继续", (dialog, which) -> {
                        recoveredPick = null;
                        completeFile(action, recovered.uri());
                    })
                    .setNegativeButton("重选", (dialog, which) -> {
                        recoveredPick = null;
                        try { startPick(intent, action); }
                        catch (ActivityNotFoundException absent) { reply.error(absent); }
                    })
                    .setOnCancelListener(dialog -> reply.success(null))
                    .show();
        }
    }

    @SuppressWarnings("deprecation")
    private void startPick(Intent intent, FileAction action) {
        activity.startActivityForResult(intent, FILE_PICK);
        file = action;
    }

    private void ensureNoFile() throws HostFailure {
        if (file != null) throw new HostFailure("denied", "已有文件操作正在进行");
    }

    void fileResult(int code, int result, Intent data) {
        if (file == null || code != file.code()) return;
        FileAction action = file;
        file = null;
        if (result != Activity.RESULT_OK || data == null || data.getData() == null) {
            if (action.payload() != null) action.payload().delete();
            finishFile(action, null, action.code() == FILE_SAVE ? "cancelled" : JSONObject.NULL, null);
        } else {
            completeFile(action, data.getData());
        }
    }

    private void completeFile(FileAction action, Uri uri) {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            if (action.payload() != null) action.payload().delete();
            finishFile(action, uri, null, new HostFailure("denied", "文件地址无效"));
            return;
        }
        activity.app.files.execute(() -> {
            Object result;
            Exception failure = null;
            var resolver = activity.getContentResolver();
            try {
                if (action.code() == FILE_SAVE) {
                    try (var input = new FileInputStream(action.payload()); var output = resolver.openOutputStream(uri, "wt")) {
                        if (output == null) throw new IOException("无法写入文件");
                        byte[] buffer = new byte[8192];
                        int count;
                        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    }
                    result = "saved";
                } else {
                    result = readFile(resolver, uri, action.limit());
                }
            } catch (Exception error) {
                result = null;
                failure = error;
            } finally {
                if (action.payload() != null) action.payload().delete();
            }
            Object outcome = result;
            Exception error = failure;
            activity.main.post(() -> finishFile(action, uri, outcome, error));
        });
    }

    private void finishFile(FileAction action, Uri uri, Object result, Exception error) {
        if (action.reply() != null && action.reply().isOpen()) {
            if (error != null) action.reply().error(error);
            else action.reply().success(result);
            return;
        }
        String message;
        if (error != null) {
            message = action.code() == FILE_SAVE ? "保存文件失败" : "读取文件失败";
        } else if (result instanceof JSONObject picked && result != JSONObject.NULL) {
            String name = picked.optString("name");
            recoveredPick = new RecoveredPick(uri, action.selection(), name);
            message = "已选择 " + name + "，再次导入可继续使用";
        } else if ("saved".equals(result)) {
            message = "文件已保存";
        } else {
            message = "文件操作已取消";
        }
        Toast.makeText(activity.getApplicationContext(), message, Toast.LENGTH_LONG).show();
    }

    private static JSONObject readFile(ContentResolver resolver, Uri uri, int limit) throws Exception {
        String name = uri.getLastPathSegment();
        try (var cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
        }
        try (var input = resolver.openInputStream(uri)) {
            if (input == null) throw new IOException("无法读取文件");
            var output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (count > limit - output.size()) throw new HostFailure("denied", "文件超过所选长度限制");
                output.write(buffer, 0, count);
            }
            return WireJson.object("name", name, "data", WireJson.base64(output.toByteArray()));
        }
    }
}
