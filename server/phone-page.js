// The one-time phone setup page: http://<PC-IP>:5000/phone
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function phonePage({ secure, urls, httpsEnabled, httpsPort, apkUrl = '', appAddresses = [] }) {
  const links = urls.https.map((u) => `<a class="addr" href="${esc(u)}">${esc(u)}</a>`).join('');
  const android = apkUrl
    ? `<div class="card app">
         <h2>Android: install the Mantify app</h2>
         <p>Plays with the screen off, with controls on the lock screen and headphones. It uses this computer's server, so keep the phone on the same Wi-Fi.</p>
         <a class="btn" href="${esc(apkUrl)}">Download the app (APK)</a>
         <p class="small">Open the downloaded file and allow <b>Install unknown apps</b> for your browser when Android asks. On first start, tap <b>Search my Wi-Fi</b>${appAddresses.length ? `, or type <b>${appAddresses.map(esc).join('</b> or <b>')}</b>` : ''}.</p>
       </div>
       <p class="or">Or use Mantify in the phone's browser:</p>`
    : '';
  const body = !httpsEnabled
    ? `<p class="card">HTTPS is turned off on this server (HTTPS=0), so offline mode on phones isn't available.</p>`
    : secure
      ? `<div class="card ok">
           <h2>✓ Secure mode works on this phone</h2>
           <p>Mantify will now open and play your music even with no internet.</p>
           <a class="btn" href="/">Open Mantify</a>
           <p class="small">Tip: in the browser menu tap <b>Add to Home screen</b> (Android) or <b>Share → Add to Home Screen</b> (iPhone) to get the Mantify app icon.</p>
         </div>`
      : `<ol class="steps">
           <li>
             <h2>Download the Mantify certificate</h2>
             <p>This lets your phone talk to Mantify securely. It only works for home-network addresses, never for real websites.</p>
             <a class="btn" href="/mantify-ca.crt" download>Download certificate</a>
           </li>
           <li>
             <h2>Install it</h2>
             <details open><summary>Android</summary>
               <p>Open <b>Settings</b> → search for <b>"CA certificate"</b> (usually <i>Security → More security settings → Encryption &amp; credentials → Install a certificate → CA certificate</i>) → tap <b>Install anyway</b> → pick <b>mantify-ca.crt</b> from Downloads.</p>
             </details>
             <details><summary>iPhone / iPad</summary>
               <p>Open the file in <b>Safari</b>, tap <b>Allow</b>. Then go to <b>Settings → Profile Downloaded → Install</b>. Finally <b>Settings → General → About → Certificate Trust Settings</b> and switch on <b>Mantify Local CA</b>.</p>
             </details>
           </li>
           <li>
             <h2>Open Mantify in secure mode</h2>
             <p>Use this address from now on (bookmark it):</p>
             ${links || '<p class="small">No home-network address found on the computer.</p>'}
           </li>
           <li>
             <h2>Add it to your home screen</h2>
             <p>Browser menu → <b>Add to Home screen</b>. Mantify then opens like an app and plays your songs offline.</p>
           </li>
         </ol>
         <p class="small">Always open the same address. Songs are saved per address, so if the computer's IP changes, ask your router to give it a fixed (reserved) IP. If the IP does change, the app you added to your home screen keeps your music and can be pointed at the new address in Settings → Server address.</p>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000"><title>Mantify on your phone</title><link rel="icon" href="/icon.svg">
<style>
  body{margin:0;background:#000;color:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5}
  main{max-width:560px;margin:0 auto;padding:28px 20px 60px}
  header{display:flex;align-items:center;gap:12px;margin-bottom:8px} header img{width:40px}
  h1{font-size:24px;margin:0} h2{font-size:17px;margin:0 0 6px}
  p{color:#b3b3b3;margin:6px 0}
  .lead{margin-bottom:22px}
  .steps{list-style:none;counter-reset:s;padding:0;margin:0}
  .steps li{counter-increment:s;position:relative;background:#121212;border-radius:14px;padding:18px 18px 18px 62px;margin-bottom:12px}
  .steps li::before{content:counter(s);position:absolute;left:18px;top:18px;width:30px;height:30px;border-radius:50%;background:#1ed760;color:#000;font-weight:800;display:grid;place-items:center}
  .btn{display:inline-block;margin-top:10px;background:#1ed760;color:#000;font-weight:800;padding:12px 22px;border-radius:999px;text-decoration:none}
  .addr{display:block;margin-top:8px;padding:12px 14px;border-radius:10px;background:#1f1f1f;color:#1ed760;font-weight:700;text-decoration:none;word-break:break-all}
  details{background:#1a1a1a;border-radius:10px;padding:10px 12px;margin-top:8px} summary{font-weight:700;cursor:pointer}
  .card{background:#121212;border-radius:14px;padding:20px} .ok h2{color:#1ed760}
  .app{margin-bottom:12px;border:1px solid #1ed76055} .or{margin:22px 0 12px;font-weight:700;color:#fff}
  .small{font-size:13px;color:#8a8a8a}
  b{color:#fff}
</style></head>
<body><main>
  <header><img src="/icon.svg" alt=""><h1>Mantify on your phone</h1></header>
  ${android}
  <p class="lead">A one-time setup so Mantify opens and plays your music even when you're offline. Port ${esc(httpsPort)} is the secure one.</p>
  ${body}
</main></body></html>`;
}
