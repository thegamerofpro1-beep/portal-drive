import { initializeApp } from '/vendor/firebase-app.js';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged } from '/vendor/firebase-auth.js';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
];

let appInstance = null;
let authInstance = null;
let providerInstance = null;
let initPromise = null;

// Strictly in-memory OAuth token cache (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken = null;
let connectedUser = null;
let driveFolderId = null;
let driveFolderName = 'Pusat Sumber Sains Sosial';
let serverConfigured = false;
let authReady = false;

function emitChange() {
  window.dispatchEvent(new Event('drive:changed'));
}

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

export async function initDriveAuth() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const statusRes = await fetch('/api/drive/status', { cache: 'no-store' });
      if (statusRes.ok) {
        const status = await statusRes.json();
        serverConfigured = Boolean(status.serverConfigured);
      }
    } catch {}

    if (serverConfigured) {
      authReady = true;
      emitChange();
      return;
    }

    try {
      const cfgRes = await fetch('/api/firebase-config', { cache: 'no-store' });
      if (!cfgRes.ok) return;
      const firebaseConfig = await cfgRes.json();
      if (!firebaseConfig?.apiKey) return;

      appInstance = initializeApp(firebaseConfig);
      authInstance = getAuth(appInstance);
      providerInstance = new GoogleAuthProvider();
      providerInstance.setCustomParameters({ prompt: 'select_account' });
      for (const scope of SCOPES) {
        providerInstance.addScope(scope);
      }

      onAuthStateChanged(authInstance, user => {
        if (user) {
          connectedUser = user;
          if (!cachedAccessToken && !isSigningIn) {
            cachedAccessToken = null;
            driveFolderId = null;
          }
        } else {
          connectedUser = null;
          cachedAccessToken = null;
          driveFolderId = null;
        }
        authReady = true;
        emitChange();
      });
    } catch (error) {
      console.error('Firebase init failed:', error);
    }
  })();
  return initPromise;
}

export function getDriveAccessToken() {
  return cachedAccessToken;
}

export function driveAuthHeaders() {
  return cachedAccessToken ? { Authorization: 'Bearer ' + cachedAccessToken } : {};
}

export function isDriveReady() {
  return serverConfigured || Boolean(cachedAccessToken);
}

export function getDriveState() {
  return {
    ready: authReady,
    serverConfigured,
    connected: serverConfigured || Boolean(cachedAccessToken),
    needsAuth: !serverConfigured && !cachedAccessToken,
    email: connectedUser?.email || '',
    displayName: connectedUser?.displayName || '',
    folderId: driveFolderId,
    folderName: driveFolderName,
  };
}

export function clearDriveToken() {
  cachedAccessToken = null;
  driveFolderId = null;
  emitChange();
}

export async function signInGoogleDrive() {
  await initDriveAuth();
  if (serverConfigured) {
    return { serverConfigured: true, folderName: 'Google Drive Sekolah' };
  }
  if (!authInstance || !providerInstance) {
    throw new Error('Konfigurasi Google Drive tidak tersedia. Cuba muat semula halaman.');
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(authInstance, providerInstance);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses Google Drive.');
    }

    cachedAccessToken = credential.accessToken;
    connectedUser = result.user;

    const verifyRes = await fetch('/api/drive/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cachedAccessToken,
      },
      body: '{}',
      cache: 'no-store',
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok) {
      cachedAccessToken = null;
      driveFolderId = null;
      throw new Error(verifyData.error || 'Gagal mengesahkan akses Google Drive.');
    }

    driveFolderId = verifyData.folderId || null;
    driveFolderName = verifyData.folderName || 'Pusat Sumber Sains Sosial';
    emitChange();
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      folderId: driveFolderId,
      folderName: driveFolderName,
    };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive() {
  cachedAccessToken = null;
  connectedUser = null;
  driveFolderId = null;
  if (authInstance) {
    await authInstance.signOut().catch(() => {});
  }
  emitChange();
}

export function googleSignInButtonHtml(label = 'Sign in with Google') {
  return `<button type="button" class="gsi-material-button" data-google-signin>
  <div class="gsi-material-button-state"></div>
  <div class="gsi-material-button-content-wrapper">
    <div class="gsi-material-button-icon">
      <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display:block;">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
        <path fill="none" d="M0 0h48v48H0z"></path>
      </svg>
    </div>
    <span class="gsi-material-button-contents">${escHtml(label)}</span>
    <span style="display:none;">${escHtml(label)}</span>
  </div>
</button>`;
}

export function driveStorageCardHtml(compact = false) {
  const s = getDriveState();
  if (s.serverConfigured) {
    return `<div class="drive-card connected${compact ? ' compact' : ''}">
      <div class="drive-card-info">
        <b>Storan Google Drive</b>
        <small>Disambungkan ke folder Google Drive sekolah.</small>
      </div>
    </div>`;
  }
  if (s.connected) {
    return `<div class="drive-card connected${compact ? ' compact' : ''}">
      <div class="drive-card-info">
        <b>Google Drive disambungkan</b>
        <small>${escHtml(s.email || s.displayName)} · Folder: ${escHtml(s.folderName)}</small>
      </div>
      <div class="drive-card-actions">
        <button type="button" class="secondary drive-signout" data-google-signout>Putuskan</button>
      </div>
    </div>`;
  }
  return `<div class="drive-card${compact ? ' compact' : ''}">
    <div class="drive-card-info">
      <b>Sambungkan Google Drive</b>
      <small>Menyokong akaun Google DELIMa (<em>@moe-dl.edu.my</em>) dan e-mel Gmail biasa untuk menyimpan serta memaparkan fail dalam folder <em>Pusat Sumber Sains Sosial</em>.</small>
    </div>
    <div class="drive-card-actions">
      ${googleSignInButtonHtml('Sign in with Google')}
    </div>
  </div>`;
}
