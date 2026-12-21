import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, addDoc, deleteDoc,
  doc, setDoc, updateDoc, query, orderBy, onSnapshot, getDoc, getDocs, arrayUnion, arrayRemove
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import {
  getStorage, ref, uploadBytes, getDownloadURL
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js';

const firebaseConfig = {
  apiKey:            "AIzaSyC9ewulrsZrSZaSETiHed9xQutw5LXq6TU",
  authDomain:        "thyme2cook-f049a.firebaseapp.com",
  projectId:         "thyme2cook-f049a",
  storageBucket:     "thyme2cook-f049a.firebasestorage.app",
  messagingSenderId: "664970437409",
  appId:             "1:664970437409:web:bf7a7ef3ea28d117bc1460",
};

const app     = initializeApp(firebaseConfig);
// keeps recipes readable with no signal
const db      = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const auth    = getAuth(app);
const storage = getStorage(app);
const provider = new GoogleAuthProvider();

window._db         = db;
window._collection = collection;
window._addDoc      = addDoc;
window._deleteDoc   = deleteDoc;
window._doc         = doc;
window._setDoc      = setDoc;
window._getDoc       = getDoc;
window._getDocs      = getDocs;
window._updateDoc   = updateDoc;
window._arrayUnion   = arrayUnion;
window._arrayRemove  = arrayRemove;
window._query        = query;
window._orderBy      = orderBy;
window._onSnapshot   = onSnapshot;

window._auth          = auth;
window._signIn        = () => signInWithPopup(auth, provider);
window._signOutUser   = () => signOut(auth);
window._storage       = storage;
window._storageRef    = ref;
window._uploadBytes   = uploadBytes;
window._getDownloadURL = getDownloadURL;

onAuthStateChanged(auth, user => {
  window.dispatchEvent(new CustomEvent('auth-changed', { detail: { user } }));
});
