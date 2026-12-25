package kr.dawith.one;

import android.app.Activity;
import android.content.*;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.*;
import android.support.customtabs.*;
import android.widget.Toast;
import java.util.ArrayList;

/**
 * Opens the web app full screen as a Trusted Web Activity: a tab without browser bars, which the browser allows
 * because the site names this app in /.well-known/assetlinks.json. Without such a browser it opens a normal tab.
 */
public class Main extends Activity {
  static final String TABS = "android.support.customtabs.action.CustomTabsService", TWA = "androidx.browser.trusted.category.TrustedWebActivities";
  static final String X = "android.support.customtabs.extra.", T = "androidx.browser.trusted.", S = T + "sharing.KEY_";
  private final ICustomTabsCallback.Stub session = new ICustomTabsCallback.Stub() { };
  private ServiceConnection conn;
  private boolean opened, left;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    if (saved != null) { finish(); return; }
    final String browser = browser();
    if (browser == null) { plain(); return; }
    conn = new ServiceConnection() {
      @Override public void onServiceConnected(ComponentName n, IBinder b) {
        if (opened) return;
        try { ICustomTabsService s = ICustomTabsService.Stub.asInterface(b); s.warmup(0); if (s.newSession(session)) { full(browser); return; } } catch (RemoteException | RuntimeException e) { /* fall through to a normal tab */ }
        plain();
      }
      @Override public void onServiceDisconnected(ComponentName n) { }
    };
    if (!bindService(new Intent(TABS).setPackage(browser), conn, BIND_AUTO_CREATE | BIND_WAIVE_PRIORITY)) plain();
  }
  @Override protected void onStop() { super.onStop(); left = opened; }
  // Coming back to this empty screen means the person closed the web app.
  @Override protected void onRestart() { super.onRestart(); if (left) finish(); }
  @Override protected void onDestroy() { if (conn != null) try { unbindService(conn); } catch (IllegalArgumentException e) { /* was never bound */ } super.onDestroy(); }

  /** The default browser when it supports trusted activities, otherwise the first one that does. */
  private String browser() {
    ResolveInfo d = getPackageManager().resolveActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")), 0);
    String def = d == null ? "" : d.activityInfo.packageName, first = null;
    for (ResolveInfo r : getPackageManager().queryIntentServices(new Intent(TABS).addCategory(TWA), 0)) { if (r.serviceInfo.packageName.equals(def)) return def; if (first == null) first = r.serviceInfo.packageName; }
    return first;
  }
  /** Only addresses on our own site are opened, whatever another app sends. */
  private Uri page() {
    String host = getString(R.string.host); Uri u = getIntent().getData();
    return u != null && "https".equals(u.getScheme()) && host.equals(u.getAuthority()) ? u : Uri.parse("https://" + host + "/");
  }
  private void plain() {
    opened = true;
    // The selector picks a browser; without it our own link filter would open this screen again.
    Intent i = new Intent(Intent.ACTION_VIEW, page()); i.setSelector(new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).addCategory(Intent.CATEGORY_BROWSABLE));
    try { startActivity(i); }
    catch (ActivityNotFoundException e) { Toast.makeText(this, R.string.nobrowser, Toast.LENGTH_LONG).show(); }
    finish();
  }
  private void full(String browser) {
    Bundle x = new Bundle(); x.putBinder(X + "SESSION", session.asBinder()); x.putBoolean(X + "LAUNCH_AS_TRUSTED_WEB_ACTIVITY", true); x.putInt(X + "TOOLBAR_COLOR", getColor(R.color.brand));
    Bundle data = shared(browser); if (data != null) { x.putBundle(T + "extra.SHARE_DATA", data); x.putBundle(T + "extra.SHARE_TARGET", target()); }
    Uri u = data == null ? page() : Uri.parse("https://" + getString(R.string.host) + "/share-target");
    opened = true;
    try { startActivity(new Intent(Intent.ACTION_VIEW, u).setPackage(browser).putExtras(x)); } catch (ActivityNotFoundException e) { plain(); }
  }
  /** What another app shared, with read access passed on to the browser. */
  private Bundle shared(String browser) {
    Intent i = getIntent(); ArrayList<Uri> L = new ArrayList<>();
    if (Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) L.add(u); }
    else if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> m = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (m != null) L.addAll(m); }
    else return null;
    ArrayList<Uri> ok = new ArrayList<>();
    for (Uri u : L) if (u != null && "content".equals(u.getScheme())) try { grantUriPermission(browser, u, Intent.FLAG_GRANT_READ_URI_PERMISSION); ok.add(u); } catch (SecurityException e) { /* the sender did not allow passing it on */ }
    Bundle b = new Bundle(); b.putString(S + "TITLE", i.getStringExtra(Intent.EXTRA_SUBJECT)); CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT); b.putString(S + "TEXT", t == null ? null : t.toString()); if (!ok.isEmpty()) b.putParcelableArrayList(S + "URIS", ok); return b;
  }
  /** The same share target as in app.webmanifest. */
  private Bundle target() {
    Bundle f = new Bundle(); f.putString(S + "FILE_NAME", "media"); ArrayList<String> any = new ArrayList<>(); any.add("*/*"); f.putStringArrayList(S + "ACCEPTED_TYPES", any); ArrayList<Bundle> files = new ArrayList<>(); files.add(f);
    Bundle p = new Bundle(); p.putString(S + "TITLE", "title"); p.putString(S + "TEXT", "text"); p.putParcelableArrayList(S + "FILES", files);
    Bundle b = new Bundle(); b.putString(S + "ACTION", "https://" + getString(R.string.host) + "/share-target"); b.putString(S + "METHOD", "POST"); b.putString(S + "ENCTYPE", "multipart/form-data"); b.putBundle(S + "PARAMS", p); return b;
  }
}
