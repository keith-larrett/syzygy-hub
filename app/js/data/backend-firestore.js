// Firestore backend: offline-first. Every write lands in the on-device cache at once
// (so the UI updates and the change survives a reload with no signal) and syncs when online.
import { initializeApp } from '../../vendor/firebase/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect,
  getRedirectResult, signOut as fbSignOut, browserLocalPersistence, setPersistence,
} from '../../vendor/firebase/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch,
} from '../../vendor/firebase/firebase-firestore.js';

export function createFirestoreBackend(config) {
  const app = initializeApp(config);
  let storageP = null;
  const storage = () => (storageP ||= import('../../vendor/firebase/firebase-storage.js').then((m) => ({ ...m, bucket: m.getStorage(app) })));
  const auth = getAuth(app);
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });

  return {
    kind: 'firestore',

    // ---- Auth ----
    onUser(cb) {
      getRedirectResult(auth).catch(() => {});
      return onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email, name: u.displayName, photo: u.photoURL } : null));
    },
    async signIn() {
      await setPersistence(auth, browserLocalPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await signInWithPopup(auth, provider);
      } catch (err) {
        // Popups can be blocked, notably in an installed PWA on some phones; fall back to a redirect.
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(err.code)) {
          await signInWithRedirect(auth, provider);
        } else throw err;
      }
    },
    signOut() { return fbSignOut(auth); },
    /** Firebase ID token, for calling the hub's Cloud Functions (Google Calendar). */
    idToken() { return auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null); },
    projectId: config.projectId,

    // ---- Files (Firebase Storage: equipment photos and receipts) ----
    // Loaded on first use so the app starts without it.
    files: {
      async put(path, blob, contentType) {
        const st = await storage();
        await st.uploadBytes(st.ref(st.bucket, path), blob, { contentType: contentType || blob.type || 'application/octet-stream', cacheControl: 'private, max-age=31536000' });
      },
      async url(path) { const st = await storage(); return st.getDownloadURL(st.ref(st.bucket, path)); },
      async remove(path) {
        const st = await storage();
        try { await st.deleteObject(st.ref(st.bucket, path)); } catch (err) { if (err?.code !== 'storage/object-not-found') throw err; }
      },
    },

    // ---- Data ----
    subscribe(coll, cb, onError) {
      return onSnapshot(collection(db, coll), { includeMetadataChanges: true }, (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        cb(docs, { fromCache: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites });
      }, onError);
    },
    /** ops: [{ type: 'set' | 'merge' | 'delete', coll, id, data }]. Resolves when the server has the write. */
    commit(ops) {
      if (ops.length === 1) {
        const [op] = ops;
        const ref = doc(db, op.coll, op.id);
        if (op.type === 'delete') return deleteDoc(ref);
        return setDoc(ref, op.data, { merge: op.type === 'merge' });
      }
      // Firestore batches hold up to 500 writes.
      const chunks = [];
      for (let i = 0; i < ops.length; i += 450) chunks.push(ops.slice(i, i + 450));
      return Promise.all(chunks.map((chunk) => {
        const b = writeBatch(db);
        for (const op of chunk) {
          const ref = doc(db, op.coll, op.id);
          if (op.type === 'delete') b.delete(ref);
          else b.set(ref, op.data, { merge: op.type === 'merge' });
        }
        return b.commit();
      }));
    },
  };
}
