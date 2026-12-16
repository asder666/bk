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
  } catch (err) {
    throw new Error("это не JSON");
  }
  const merged = json.firebaseConfig && typeof json.firebaseConfig === "object"
    ? json.firebaseConfig
    : json;
  if (!merged || typeof merged !== "object") throw new Error("пустой объект");
  if (!merged.apiKey || !merged.projectId) throw new Error("нужны apiKey и projectId");
  return merged;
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
  ready = null;
  app = null;
  auth = null;
  db = null;
  user = null;
  ensure().catch(() => {});
}

export function clearConfig() {
  localStorage.removeItem(CFG_KEY);
  cfg = null;
  ready = null;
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
    app = existing.length ? existing[0] : s.initializeApp(config);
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

export function schedulePush(payload) {
  if (!user || !auth) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    push(payload).catch(() => {});
  }, 1600);
}
