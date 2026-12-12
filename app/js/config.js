// Firebase web config for the syzygy-hub project.
// These values are not secrets: they identify the project to Google. Access is controlled by
// Firestore security rules (see firestore.rules), which only let Keith's Google account in.
// Get them from Firebase console > Project settings > General > Your apps > Web app > Config.
// While apiKey is empty the hub runs in demo mode with sample data kept in this browser.
export const firebaseConfig = {
  apiKey: '',
  authDomain: 'syzygy-hub.firebaseapp.com',
  projectId: 'syzygy-hub',
  storageBucket: 'syzygy-hub.firebasestorage.app',
  messagingSenderId: '',
  appId: '',
};
