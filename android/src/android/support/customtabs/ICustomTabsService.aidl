package android.support.customtabs;
import android.support.customtabs.ICustomTabsCallback;
/** The two calls we use from the public Custom Tabs interface, with its published transaction ids. */
interface ICustomTabsService { boolean warmup(long flags) = 1; boolean newSession(in ICustomTabsCallback callback) = 2; }
