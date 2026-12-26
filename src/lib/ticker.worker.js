// A clock that keeps going at the same pace when the page is in the background (the page's own timers don't).
setInterval(() => self.postMessage(0), 50);
