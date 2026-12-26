// Where the sound is coming out right now (phone speaker, Bluetooth headphones, wired headphones...),
// shown in the player like Spotify. On the Android app this comes from the system (MantifyDevice):
// it tells us the current output and whenever it changes (headphones plugged in, Bluetooth connected).
// In a browser the route can't be read, so the indicator stays hidden there.
import { reactive } from 'vue';
import { isNative, MantifyDevice } from '../lib/native.js';
import { toast } from './ui.js';

// type: speaker | bluetooth | headphones | usb | hdmi | car | other ; name: what to show next to the icon.
export const audioOutput = reactive({ type: 'speaker', name: '', known: false });

const ICONS = { bluetooth: 'bluetooth', headphones: 'headphones', usb: 'audio-usb', hdmi: 'speaker', car: 'bluetooth', speaker: 'speaker', other: 'speaker' };
export const outputIcon = () => ICONS[audioOutput.type] || 'speaker';
// Green (like Spotify) when the sound is somewhere other than the phone's own speaker.
export const outputExternal = () => audioOutput.known && audioOutput.type !== 'speaker';

/** True where this device can show its own list of speakers and headphones (the Android app). */
export const canSwitchOutput = isNative;
/** Opens Android's own list: phone speaker, headphones, Bluetooth speakers... */
export function openOutputSwitcher() {
  if (canSwitchOutput) MantifyDevice.switchOutput().catch(() => toast("This phone can't switch the sound from here. Use its Bluetooth settings."));
}

function apply(o) {
  if (!o || !o.type) return;
  audioOutput.type = String(o.type);
  audioOutput.name = String(o.name || '');
  audioOutput.known = true;
}

function refresh() {
  MantifyDevice.audioOutput().then(apply).catch(() => {});
}

export function initAudioOutput() {
  if (!isNative || !MantifyDevice?.audioOutput) return;
  refresh();
  MantifyDevice.addListener?.('audioOutput', apply);
  // Re-check when coming back to the app, in case it changed while we were away.
  document.addEventListener('visibilitychange', () => !document.hidden && refresh());
}
