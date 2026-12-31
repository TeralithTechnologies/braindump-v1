// Temporary page: proves Face ID works on the phone before the app is built.
const KEY = 'braindump-passkey-v1';
const random = n => crypto.getRandomValues(new Uint8Array(n));
const toText = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const toBytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function log(text) {
  const li = document.createElement('li');
  li.textContent = text;
  document.getElementById('log').append(li);
}

async function setup() {
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: random(32),
      rp: { name: 'Notes V1' },
      user: { id: random(16), name: 'braindump-v1', displayName: 'braindump-v1' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      timeout: 60000,
    } });
    localStorage.setItem(KEY, toText(cred.rawId));
    log('Passkey set up: OK');
  } catch (e) {
    log('Set up failed: ' + e.name + ' - ' + e.message);
  }
}

async function unlock(how) {
  const id = localStorage.getItem(KEY);
  if (!id) return log('Do step 1 first.');
  try {
    const result = await navigator.credentials.get({ publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: toBytes(id), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    } });
    const verified = !!(new Uint8Array(result.response.authenticatorData)[32] & 4);
    log(how + ': OK, you were ' + (verified ? 'verified' : 'NOT verified'));
  } catch (e) {
    log(how + ' failed: ' + e.name + ' - ' + e.message);
  }
}

const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
document.getElementById('mode').textContent =
  'Opened from Home Screen: ' + (standalone ? 'yes' : 'NO - add it to the Home Screen first') +
  '. Online: ' + (navigator.onLine ? 'yes' : 'no') + '.';
document.getElementById('setup').onclick = setup;
document.getElementById('unlock').onclick = () => unlock('Unlock by tap');

if (!window.PublicKeyCredential) log('This browser has no passkey support.');
else if (localStorage.getItem(KEY)) unlock('Unlock on opening, no tap');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => log('Offline copy saved.'))
    .catch(e => log('Offline copy failed: ' + e.message));
}
