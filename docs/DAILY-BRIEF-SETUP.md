# Daily Brief email: one-time setup

About 10 minutes, on the Windows laptop. When it's done, the hub emails you the Daily Brief at 4:00 am Eastern every day, weekends too, and **Send Daily Brief Now** works on Today and in Settings.

## 1. Turn on the Gmail API

Open [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=syzygy-hub), check that **syzygy-hub** is the project at the top, and click **Enable**. If it says *Manage* instead, it's already on.

## 2. Deploy the functions

In **PowerShell**:

```powershell
cd C:\Users\keith\develop\syzygy-hub
git checkout main
git pull origin main
cd functions
npm install
cd ..
firebase deploy --only functions
```

If it asks to enable **Cloud Scheduler**, say yes. It should finish with *Deploy complete!* and list `briefMorning`, `briefSend`, `briefStatus`, `briefConnect` and `briefDisconnect`.

## 3. Upload the app

Upload the **contents** of the `app` folder to `/public_html/apps/hub` with FileZilla as usual (overwrite). Reload the hub. Settings should show version 0.22.0.

## 4. Connect Gmail and send a test

1. In the hub: **Settings → Daily Brief email → Connect Gmail**. Choose the Google account you sign in to the hub with.
2. Google warns that the app isn't verified. It's yours: click **Advanced**, then **Go to syzygy-hub**. Allow it to send email on your behalf.
3. Click **Send Daily Brief Now**. The email arrives within a minute.

This doesn't connect or change Google Calendar sync.

## If something goes wrong

Settings → Daily Brief email shows when the last one went, and why the last try failed if it did.

- **"The Gmail API is not turned on yet"**: do step 1, wait a few minutes, send again.
- **"isn't deployed yet"**: step 2 didn't finish.
- **"Google needs you to connect again"**: press Connect again. This happens after you change your Google password.

## How it works

- `briefMorning` runs at 4:00 in the America/New_York time zone, so it follows daylight saving time. A failed try is repeated a few times within minutes. The morning email never goes twice.
- It reads the hub's data on the server, so the hub doesn't have to be open anywhere. Changes made on a device that is still offline aren't in it.
- The permission can only send mail, not read it. It's kept in Firestore `private/brief`. The email only ever goes to `OWNER_EMAIL`.
- "Completed" covers the time since the previous morning's email. One you send by hand later in the day covers what that morning's did, and everything since.
- The subject is always `Syzygy Hub — Daily Brief — YYYY-MM-DD`. If there are two for one date, the later one replaces the earlier.
- Cost: Google's scheduler gives an account three free jobs, then charges $0.10 a month for each.
