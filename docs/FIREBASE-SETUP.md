# Firebase setup (one time, about 10 minutes)

The hub uses the Firebase project **syzygy-hub**. It stays on the free Spark plan until Google Calendar sync (Phase 4) needs Cloud Functions; then link it to the existing Blaze billing account.

## 1. Register the web app and copy its config

1. Firebase console → **syzygy-hub** → Project settings (gear) → General → **Your apps** → Add app → Web (`</>`).
2. Nickname: `Syzygy Hub`. Leave "Firebase Hosting" unticked (the hub is hosted on Bluehost).
3. Copy the `firebaseConfig` values into `app/js/config.js`: `apiKey`, `messagingSenderId` and `appId` (the other three are already filled in; check they match).

These values are not secrets. Google identifies the project with them; the security rules decide who gets in.

## 2. Turn on Google sign-in

1. Build → **Authentication** → Get started → Sign-in method → **Google** → Enable → choose a support email → Save.
2. Authentication → Settings → **Authorized domains** → Add domain → `syzygywoodworks.com`. (`localhost` is there already for testing.)

## 3. Create the database and lock it down

1. Build → **Firestore Database** → Create database → Production mode → location `nam5 (United States)` (cannot be changed later).
2. Rules tab → paste the contents of `firestore.rules` from this repo, replace `OWNER_EMAIL` with your Google address, → **Publish**.

Anyone else who signs in sees "This account is not allowed in" and can read nothing.

## 4. Check it

Run the hub (locally with `npm start`, or after uploading). It should show **Sign in with Google**. After signing in, the sidebar foot reads "Synced" and the hub is empty, ready for the Airtable import (Settings → Import).

To try the demo data again at any time, add `?demo` to the address: `…/apps/hub/?demo#/jobs`.
