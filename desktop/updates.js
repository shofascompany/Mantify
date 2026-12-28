// New versions of the Windows app: fetched by themselves, then the page tells you (src/store/update.js).
// "Update" there closes Mantify, puts the new version in place and opens it again. Without it, the new
// version is put in place when you close Mantify.
const FIRST = 15e3;
const EVERY = 3600e3;

/** tell(state) hears every change. state: { status: none | downloading | ready, version, progress: 0..1 } */
export function keepUpToDate(autoUpdater, tell) {
  let state = { status: 'none', version: '', progress: 0 };
  let busy = null;
  const set = (s) => tell((state = { ...state, ...s }));

  autoUpdater.on('error', () => state.status === 'downloading' && set({ status: 'none' })); // no connection: next time
  autoUpdater.on('update-available', ({ version }) => {
    if (state.status !== 'ready' || state.version !== version) set({ status: 'downloading', version, progress: 0 });
  });
  autoUpdater.on('download-progress', ({ percent }) => state.status === 'downloading' && set({ progress: percent / 100 }));
  autoUpdater.on('update-downloaded', ({ version }) => set({ status: 'ready', version, progress: 1 }));

  /** Looks for a new version now. -> the state; rejects when GitHub can't be reached. */
  const look = () => {
    // (a look during a download would start it a second time)
    if (state.status === 'downloading') return Promise.resolve(state);
    busy ||= autoUpdater
      .checkForUpdates()
      .then((r) => {
        r?.downloadPromise?.catch(() => {}); // ('error' above heard it)
        return state;
      })
      .finally(() => (busy = null));
    return busy;
  };
  const quietly = () => look().catch(() => {});
  setTimeout(quietly, FIRST);
  setInterval(quietly, EVERY);

  return {
    state: () => state,
    look,
    /** Closes Mantify, installs without questions, and opens it again. */
    install: () => state.status === 'ready' && autoUpdater.quitAndInstall(true, true),
  };
}
