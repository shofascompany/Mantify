// Local HTTPS for phones. Browsers only allow offline mode (service workers) on https://,
// so Mantify makes its own small certificate authority (CA) the phone can trust once.
// The CA is restricted ("name constraints") to home-network addresses, so even if its key
// leaked it could not be used to impersonate real websites.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import forge from 'node-forge';

const { pki, asn1 } = forge;

// Private ranges the CA may sign for: 10/8, 172.16/12, 192.168/16, 127/8, 100.64/10 (CGNAT, Tailscale)
const PERMITTED_NETS = [
  [[10, 0, 0, 0], [255, 0, 0, 0]],
  [[172, 16, 0, 0], [255, 240, 0, 0]],
  [[192, 168, 0, 0], [255, 255, 0, 0]],
  [[127, 0, 0, 0], [255, 0, 0, 0]],
  [[100, 64, 0, 0], [255, 192, 0, 0]],
];
const PERMITTED_DNS = ['localhost', 'local'];

export function isPrivateIPv4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return false;
  return PERMITTED_NETS.some(([net, mask]) => p.every((b, i) => (b & mask[i]) === net[i]));
}

export function lanAddresses() {
  const out = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal && isPrivateIPv4(a.address)) out.push(a.address);
    }
  }
  return [...new Set(out)];
}

function nameConstraintsExtension() {
  const bytes = (arr) => String.fromCharCode(...arr);
  const subtree = (generalName) => asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [generalName]);
  const subtrees = [
    ...PERMITTED_NETS.map(([net, mask]) => subtree(asn1.create(asn1.Class.CONTEXT_SPECIFIC, 7, false, bytes([...net, ...mask])))),
    ...PERMITTED_DNS.map((d) => subtree(asn1.create(asn1.Class.CONTEXT_SPECIFIC, 2, false, d))),
  ];
  const value = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, subtrees)]);
  return { id: '2.5.29.30', critical: true, value };
}

function newKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    privateKey: pki.privateKeyFromPem(privateKey.export({ type: 'pkcs1', format: 'pem' })),
    publicKey: pki.publicKeyFromPem(publicKey.export({ type: 'spki', format: 'pem' })),
  };
}

const serial = () => '01' + crypto.randomBytes(15).toString('hex');

function makeCA() {
  const keys = newKeys();
  const cert = pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600e3);
  cert.validity.notAfter = new Date(Date.now() + 10 * 365 * 24 * 3600e3);
  const attrs = [
    { name: 'commonName', value: `Mantify Local CA (${os.hostname()})` },
    { name: 'organizationName', value: 'Mantify (home network only)' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
    nameConstraintsExtension(),
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { keyPem: keys.privateKeyPem, certPem: pki.certificateToPem(cert) };
}

export function makeServerCert(ca, { ips, dns }) {
  const caCert = pki.certificateFromPem(ca.certPem);
  const caKey = pki.privateKeyFromPem(ca.keyPem);
  const keys = newKeys();
  const cert = pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  cert.validity.notBefore = new Date(Date.now() - 24 * 3600e3);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600e3); // phones reject server certs valid > ~1 year
  cert.setSubject([{ name: 'commonName', value: 'localhost' }]);
  cert.setIssuer(caCert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false, critical: true },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [...dns.map((value) => ({ type: 2, value })), ...ips.map((ip) => ({ type: 7, ip }))] },
    { name: 'subjectKeyIdentifier' },
    { name: 'authorityKeyIdentifier', keyIdentifier: caCert.generateSubjectKeyIdentifier().getBytes() },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { keyPem: keys.privateKeyPem, certPem: pki.certificateToPem(cert) };
}

/**
 * Loads (or creates) the CA and a server certificate for this computer's current addresses.
 * The server certificate is renewed automatically when the IP address changes.
 */
export function ensureCerts(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  let ca;
  if (fs.existsSync(file('ca.key')) && fs.existsSync(file('ca.crt'))) {
    ca = { keyPem: fs.readFileSync(file('ca.key'), 'utf8'), certPem: fs.readFileSync(file('ca.crt'), 'utf8') };
  } else {
    ca = makeCA();
    fs.writeFileSync(file('ca.key'), ca.keyPem, { mode: 0o600 });
    fs.writeFileSync(file('ca.crt'), ca.certPem);
  }

  const host = os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '');
  const want = { ips: ['127.0.0.1', ...lanAddresses()].sort(), dns: ['localhost', ...(host ? [`${host}.local`] : [])] };
  let info = null;
  try {
    info = JSON.parse(fs.readFileSync(file('server.json'), 'utf8'));
  } catch {}
  const fresh =
    info &&
    fs.existsSync(file('server.key')) &&
    fs.existsSync(file('server.crt')) &&
    JSON.stringify(info.ips) === JSON.stringify(want.ips) &&
    JSON.stringify(info.dns) === JSON.stringify(want.dns) &&
    info.expires - Date.now() > 30 * 24 * 3600e3;
  if (!fresh) {
    const s = makeServerCert(ca, want);
    fs.writeFileSync(file('server.key'), s.keyPem, { mode: 0o600 });
    fs.writeFileSync(file('server.crt'), s.certPem);
    fs.writeFileSync(file('server.json'), JSON.stringify({ ...want, expires: Date.now() + 365 * 24 * 3600e3 }));
  }
  const caDer = Buffer.from(asn1.toDer(pki.certificateToAsn1(pki.certificateFromPem(ca.certPem))).getBytes(), 'binary');
  return {
    key: fs.readFileSync(file('server.key'), 'utf8'),
    cert: fs.readFileSync(file('server.crt'), 'utf8'),
    caPem: ca.certPem,
    caDer,
    ips: want.ips.filter((ip) => ip !== '127.0.0.1'),
  };
}
