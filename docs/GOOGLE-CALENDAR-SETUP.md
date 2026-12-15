# Google Calendar sync: one-time setup

About 15 minutes. The same steps, with links, are in the hub under **Settings → Google Calendar → One-time setup**.

1. **Turn on the Calendar API.** [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=syzygy-hub) → Enable.
2. **Allow the hub's address.** [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients?project=syzygy-hub) → "Web client (auto created by Google Service)". Under *Authorized JavaScript origins* add `https://syzygywoodworks.com`, Save. Copy the **Client ID** and **Client secret**.
3. **Publish the app.** [Audience](https://console.cloud.google.com/auth/audience?project=syzygy-hub): if it says *Testing*, click *Publish app*. In Testing, Google drops the connection every 7 days.
4. **Deploy the Cloud Functions** from the repo folder in a terminal:
   ```
   npm install -g firebase-tools
   firebase login
   cd functions && npm install && cd ..
   firebase functions:secrets:set GOOGLE_CLIENT_SECRET
   firebase deploy --only functions
   ```
   Paste the Client secret when asked. The first deploy asks once for `OWNER_EMAIL` (your Google address) and `GOOGLE_CLIENT_ID`, and may ask to enable a few APIs (say yes). The answers are saved in `functions/.env.syzygy-hub`, which is not committed.
5. **Connect.** In the hub: Settings → Google Calendar → *Connect Google Calendar*. Google warns the app is unverified: *Advanced → Go to syzygy-hub* (it's yours). Then pick the calendar the hub writes to, and tick Gwen's calendar under *Also show* (read-only).

## How it works

- The functions (`googleStatus`, `googleConnect`, `googleToken`, `googleDisconnect`) only accept calls from the owner's signed-in account. They store the Google refresh token in Firestore `private/google`, which the app never loads, and hand out one-hour access tokens.
- The browser does the syncing: on load, every 5 minutes, when the tab regains focus, and a few seconds after a change. Hub blocks become events with a fixed id, so a retry never makes duplicates. Events made in Google (or on Gwen's phone) come into the hub as blocks. Events from 5 weeks back to 4 months ahead are synced.
- Disconnect in Settings revokes the token. Turning off the old Todoist ↔ Google Calendar sync is up to you once the hub calendar looks right.
