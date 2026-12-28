// The Android app (Capacitor): its own lock-screen/notification player and saving to the Music folder.
// In a browser these are all null / false and the web versions are used instead.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // web | android | ios

/** update({ title, artist, album, artwork?, playing, position, duration, speed, canPrev, canNext }), stop(), sideways({ on }) */
export const MantifyMedia = isNative ? registerPlugin('MantifyMedia') : null;

/** saveStart / saveChunk / saveEnd / saveAbort, localAddresses, getVolume / setVolume, audioOutput / switchOutput */
export const MantifyDevice = isNative ? registerPlugin('MantifyDevice') : null;

/** check, install({ version }): newer versions of the app (store/update.js) */
export const MantifyUpdate = isNative ? registerPlugin('MantifyUpdate') : null;

/** The Windows app (desktop/): the web app in a window of its own. Null everywhere else. */
export const desktop = globalThis.mantifyDesktop || null;

// The apps log in through your own browser, which then opens the app again with a link.
export const returnsToApp = isNative || Boolean(desktop);
export const openBrowser = (url) => (desktop ? desktop.openBrowser(url) : MantifyDevice.openBrowser({ url }));
/** fn(link) for every link the app is opened with. */
export function onReturn(fn) {
  if (desktop) desktop.onReturn(fn);
  else if (isNative) NativeApp.addListener('appUrlOpen', ({ url }) => fn(url));
  launchLink?.then((url) => url && fn(url)).catch(() => {});
}
// (asked once: both kinds of login look at it)
const launchLink = desktop ? desktop.launchUrl() : isNative ? NativeApp.getLaunchUrl().then((r) => r?.url) : null;

/** Where the latest Windows app can be downloaded. */
export const WINDOWS_URL = 'https://github.com/shofascompany/Mantify/releases/download/desktop/Mantify-Setup.exe';

/** Where the latest Android app can be downloaded. */
export const APK_URL = 'https://github.com/shofascompany/Mantify/releases/latest/download/Mantify.apk';
