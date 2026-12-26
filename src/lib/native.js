// The Android app (Capacitor): its own lock-screen/notification player and saving to the Music folder.
// In a browser these are all null / false and the web versions are used instead.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // web | android | ios

/** update({ title, artist, album, artwork?, playing, position, duration, speed, canPrev, canNext }), stop(), sideways({ on }) */
export const MantifyMedia = isNative ? registerPlugin('MantifyMedia') : null;

/** saveStart / saveChunk / saveEnd / saveAbort, localAddresses, getVolume / setVolume, audioOutput / switchOutput */
export const MantifyDevice = isNative ? registerPlugin('MantifyDevice') : null;

/** Where the latest Android app can be downloaded. */
export const APK_URL = 'https://github.com/shofascompany/Mantify/releases/latest/download/Mantify.apk';
