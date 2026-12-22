/* Облачная синхронизация BK Shift на Firebase (опционально).
   Пока конфигурация не вставлена, приложение работает в гостевом режиме. */

const CFG_KEY = "bk_cloud_cfg";
const SDK = "https://www.gstatic.com/firebasejs/10.14.1";

let cfg = null;
let app = null;
let auth = null;
let db = null;
let sdk = null;
let user = null;
let ready = null;
let onAuthCb = null;
let pushTimer = null;

function parseConfig(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) throw new Error("это не JSON");
    const body = text.slice(start, end + 1)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:\\])\/\/.*$/gm, "$1")
      .replace(/([{,]\s*)([a-zA-Z0-9_$]+)\s*:/g, '$1"$2":')
      .replace(/:\s*'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, val) => ': "' + val.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"')
      .replace(/,\s*([}\]])/g, "$1");
    try {
      json = JSON.parse(body);
    } catch {
      throw new Error("это не JSON");
    }
  }
  const merged = json && json.firebaseConfig && typeof json.firebaseConfig === "object"
    ? json.firebaseConfig
    : json;
  if (!merged || typeof merged !== "object") throw new Error("пустой объект");
  if (!merged.apiKey || !merged.projectId) throw new Error("нужны apiKey и projectId");
  return merged;
}

async function resetApp() {
  clearTimeout(pushTimer);
  pushTimer = null;
  const prevApp = app;
  ready = null;
  app = null;
  auth = null;
  db = null;
  user = null;
  if (prevApp && sdk && sdk.deleteApp) {
    try { await sdk.deleteApp(prevApp); } catch {}
  }
}

export function getConfig() {
  if (cfg) return cfg;
  try {
    cfg = parseConfig(localStorage.getItem(CFG_KEY));
  } catch {
    cfg = null;
  }
  return cfg;
}

export function setConfig(raw) {
  const parsed = parseConfig(raw);
  localStorage.setItem(CFG_KEY, JSON.stringify(parsed));
  cfg = parsed;
  resetApp().then(() => ensure().catch(() => {}));
}

export function clearConfig() {
  localStorage.removeItem(CFG_KEY);
  cfg = null;
  resetApp();
  if (onAuthCb) onAuthCb(null);
}

async function loadSdk() {
  if (sdk) return sdk;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(SDK + "/firebase-app.js"),
    import(SDK + "/firebase-auth.js"),
    import(SDK + "/firebase-firestore.js"),
  ]);
  sdk = { ...appMod, ...authMod, ...fsMod };
  return sdk;
}

async function ensure() {
  const config = getConfig();
  if (!config) throw new Error("Firebase не настроен");
  if (ready) return ready;
  ready = (async () => {
    const s = await loadSdk();
    const existing = s.getApps ? s.getApps() : [];
    if (existing.length) {
      const current = existing[0];
      const opts = current.options || {};
      if (opts.apiKey !== config.apiKey || opts.projectId !== config.projectId) {
        if (s.deleteApp) {
          for (const item of existing) {
            try { await s.deleteApp(item); } catch {}
          }
        }
        app = s.initializeApp(config);
      } else {
        app = current;
      }
    } else {
      app = s.initializeApp(config);
    }
    auth = s.getAuth(app);
    db = s.getFirestore(app);
    s.onAuthStateChanged(auth, (u) => {
      user = u;
      if (onAuthCb) onAuthCb(u);
    });
    return true;
  })().catch((err) => {
    ready = null;
    throw new Error("Firebase недоступен: " + (err && err.message ? err.message : "проверь сеть и конфигурацию"));
  });
  return ready;
}

export function init(options) {
  onAuthCb = options && options.onAuth ? options.onAuth : null;
  if (!getConfig()) return;
  ensure().catch(() => {});
}

export function currentUser() {
  return user;
}

export async function signIn() {
  await ensure();
  const s = await loadSdk();
  const provider = new s.GoogleAuthProvider();
  const result = await s.signInWithPopup(auth, provider);
  user = result.user;
  if (onAuthCb) onAuthCb(user);
  return user;
}

export async function signOut() {
  clearTimeout(pushTimer);
  pushTimer = null;
  if (!auth) {
    user = null;
    if (onAuthCb) onAuthCb(null);
    return;
  }
  const s = await loadSdk();
  await s.signOut(auth);
  user = null;
  if (onAuthCb) onAuthCb(null);
}

function docRef(s) {
  return s.doc(db, "bkShift", user.uid);
}

export async function pull() {
  await ensure();
  if (!user) throw new Error("Сначала войди через Google");
  const s = await loadSdk();
  const snap = await s.getDoc(docRef(s));
  if (!snap.exists()) return null;
  const value = snap.data();
  return value && value.payload ? value.payload : null;
}

export async function push(payload) {
  await ensure();
  if (!user) throw new Error("Сначала войди через Google");
  const s = await loadSdk();
  await s.setDoc(docRef(s), {
    payload,
    updatedAt: s.serverTimestamp(),
  });
  return true;
}

export function schedulePush(payload, onError) {
  if (!user || !auth) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    push(payload).catch((err) => onError?.(err));
  }, 1600);
}
