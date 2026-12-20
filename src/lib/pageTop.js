// Lets a page put its title, colour and play button in the bar at the top of the page.
import { watchEffect, onActivated, onDeactivated, onBeforeUnmount } from 'vue';
import { ui } from '../store/ui.js';

export function usePageTop(getter) {
  let active = true;
  const apply = () => {
    const v = getter() || {};
    if (!active) return;
    ui.topTitle = v.title || '';
    ui.topColor = v.color || null;
    ui.topPlay = v.play || null;
    ui.topPlaying = Boolean(v.playing);
  };
  const stop = watchEffect(apply);
  onActivated(() => {
    active = true;
    apply();
  });
  onDeactivated(() => (active = false));
  onBeforeUnmount(() => {
    active = false;
    stop();
  });
}
