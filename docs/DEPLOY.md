# Deploying to Bluehost

The hub is plain static files: no build step and no server code. It lives at
`https://syzygywoodworks.com/apps/hub/`, beside gantt, rituals, tesserae and the other apps.

## Each release

1. `npm test` — the profit maths must pass.
2. `npm run release` — bumps the version (0.1.0 → 0.1.1), stamps it on the CSS/JS links and refreshes the service worker's offline file list. Use `npm run release -- 0.2.0` for a bigger step.
3. Commit and push.
4. FileZilla (FTPS) → remote `/public_html/apps/hub/` → upload **the contents of `app/`** (not the folder itself). Overwrite when asked.
   - Include the hidden `.htaccess` (FileZilla: Server → Force showing hidden files).
5. Open the hub. Installed copies show "A new version is ready · Reload" within a minute or on the next launch.

## Why the extra steps

- **Bluehost caches GET responses.** `.htaccess` tells browsers to re-check app files, and the `?v=` stamps change every release.
- **The service worker keeps an offline copy.** Each version gets its own cache and the old ones are deleted when the new worker activates.
- **The manifest uses absolute `/apps/hub/` paths** for `start_url`, `scope` and `id`, so installing from any page lands in the right place.

## Installing on each device

- **Windows laptop (Chrome or Edge):** open the hub → install icon at the right of the address bar → Install.
- **Pixel phone (Chrome):** open the hub → ⋮ menu → Add to Home screen → Install.
- **Tablet:** same as the phone.

## First upload checklist

- [ ] `app/js/config.js` has the real Firebase values (see FIREBASE-SETUP.md)
- [ ] `syzygywoodworks.com` is an authorised domain in Firebase Authentication
- [ ] Firestore rules published with your email
- [ ] `.htaccess` uploaded
