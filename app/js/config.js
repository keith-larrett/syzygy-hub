// Firebase web config for the syzygy-hub project.
// These values are not secrets: they identify the project to Google. Access is controlled by
// Firestore security rules (see firestore.rules), which only let Keith's Google account in.
// Get them from Firebase console > Project settings > General > Your apps > Web app > Config.
// Add ?demo to the address to run on sample data kept in this browser instead.
// Analytics is left out on purpose: the hub is private and has no use for it.
export const firebaseConfig = {
  apiKey: 'AIzaSyCyZa7NLyPzDdhDcrox3M9tNLC8jLqiK_0',
  authDomain: 'syzygy-hub.firebaseapp.com',
  projectId: 'syzygy-hub',
  storageBucket: 'syzygy-hub.firebasestorage.app',
  messagingSenderId: '458905230037',
  appId: '1:458905230037:web:6edfed0dd920a96309205c',
};
