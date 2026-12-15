# Turn on file storage (equipment photos and receipts)

The hub keeps equipment photos and receipt PDFs in Firebase Storage, in the same `syzygy-hub`
project. Only your Google account can see them. This is a one-time setup, about 5 minutes.
Storage needs the Blaze plan, which the project is already on. At your size (about 200 MB) it costs
nothing: the first 5 GB are free.

## 1. Create the storage bucket

1. Open https://console.firebase.google.com and click the **syzygy-hub** project.
2. In the left menu, click **Build**, then **Storage**.
3. Click **Get started**.
4. Choose **Start in production mode** and click **Next**.
5. For the location, pick **us-central1** (or the one it suggests that starts with `us-`) and click **Done**.
   Wait until the empty Files tab appears.

## 2. Set the rules (only you can see the files)

1. Still in Storage, click the **Rules** tab.
2. Delete everything in the editor.
3. Open `storage.rules` from the repo (in your clone: `C:\Users\keith\develop\syzygy-hub\storage.rules`)
   in Notepad, copy all of it and paste it into the editor.
4. In the pasted text, replace `OWNER_EMAIL` with the Google address you sign in to the hub with
   (keep the quote marks).
5. Click **Publish**.

## 3. Import the Airtable list

1. Download `workshop-contents.hub.zip` from the project files (about 200 MB).
2. In the hub, go to **Settings**, then **Import**, click **Choose import file** and pick the zip.
3. Check what it found, choose what happens to any starter-list machines, then click **Import**.
   Keep the window open while it uploads (a few minutes). If it stops, import the same file again:
   it carries on where it left off and never duplicates.

If the import says "File storage isn't set up yet" or uploads fail with "unauthorized", recheck
step 2: the address in the rules must match the account you're signed in with.
