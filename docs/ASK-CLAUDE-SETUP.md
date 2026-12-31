# Ask Claude: one-time setup

About 15 minutes. You need a paid Anthropic API key (separate from your Claude subscription), the hub's Cloud Functions deployed once more, and the new app files uploaded.

## 1. Create an Anthropic Console account and an API key

1. Go to [platform.claude.com](https://platform.claude.com) and sign in (or sign up) with your Google account. This is the **Claude Console**, Anthropic's account for the API. It is separate from your claude.ai subscription and billed separately.
2. If it asks you to create an organization, call it *Syzygy Woodworks* and pick *Individual* use.
3. Open **Settings → API keys** ([direct link](https://platform.claude.com/settings/keys)) → **Create key**. Name it `syzygy-hub`. Copy the key (it starts with `sk-ant-`) and keep the window open: the Console shows it only once. Don't paste it in an email or chat.

## 2. Add credit

**Settings → Billing** ([direct link](https://platform.claude.com/settings/billing)) → **Buy credits**. $10 is plenty to start (the minimum is $5). Leave auto-reload **off**, so you never spend more than you put in.

## 3. Set a monthly spend limit

**Settings → Limits** ([direct link](https://platform.claude.com/settings/spend-limits)) → set a monthly spend limit, for example **$20**. If the hub ever hits it, Ask Claude stops with a clear message until the next month or until you raise it. Nothing else in the hub is affected.

What to expect: Ask Claude uses **Claude Sonnet 5.5**, Anthropic's mid-priced model, which is plenty for questions about your numbers and reading receipts. A question usually costs **2 to 8 cents**; a receipt photo about **1 to 4 cents**; a job template or estimate that reads many past jobs **8 to 25 cents**. A few questions a day comes to roughly **$2 to $8 a month**. Follow-up questions in the same chat cost less because Anthropic caches the conversation for a few minutes. The panel shows what this month has cost so far, next to the Claude name.

**Upgrading later:** to switch to the top model (Claude Opus 5.5, about twice the price), change the `MODEL` line near the top of `functions/claude.js` to `'claude-opus-5-5'` and run `firebase deploy --only functions`. No app upload needed.

## 4. Store the key as a secret and deploy

In **PowerShell**, in your repo folder:

```powershell
cd C:\Users\keith\develop\syzygy-hub
git checkout main
git pull origin main
cd functions
npm install
cd ..
firebase functions:secrets:set ANTHROPIC_API_KEY
```

When it says *Enter a value for ANTHROPIC_API_KEY*, paste the key (right-click pastes in PowerShell; nothing shows as you paste, that's normal) and press Enter. Then:

```powershell
firebase deploy --only functions
```

If it asks whether to allow the new function `claudeAsk`, say yes. It takes two or three minutes. The key now lives in Google Secret Manager; it is never in the repo or the browser.

## 5. Upload the app

Upload the **contents** of the `app` folder to `/public_html/apps/hub` with FileZilla as usual (overwrite). Reload the hub; Settings should show version 0.6.0.

## 6. Try it

Click **Ask Claude** (top right), then one of the suggested questions. On Purchasing, **Snap receipt** opens the panel with the photo picker.

If you see *"Claude's helper isn't deployed yet"*, step 4 didn't finish. If you see *"Anthropic turned the API key down"*, set the secret again (step 4) with a fresh key and redeploy.

## How it works

- The panel and Claude's tools run in the browser, against the hub data already on your device. The Cloud Function `claudeAsk` adds the API key and forwards each turn to Anthropic. It only answers your Google account, and it fixes the model (the `MODEL` line), effort and length so the cost can't drift.
- Claude can only **read** hub data and **propose** changes. Every change comes as a card with Approve and Reject; Approve saves it like any other edit (with Undo), Reject does nothing.
- What Claude can propose: recording a receipt (it fills a purchase order and opens the receive screen, where you press Mark received), an outside job cost, a job template for a job type (Settings → Job type templates), an estimate (a new Lead job, or new figures on an unstarted job), a new shop rate, and (from version 0.26.0) deliveries, tasks and time blocks.
- For deliveries you can paste tracking links. Claude takes the numbers from them but can't open them, so say which day to expect the packages.
- Claude adds deliveries, tasks and time blocks but doesn't change, finish or delete ones that exist. It can look all of them up.
- The tools and instructions are part of the app, not the Cloud Function: a change to them needs an upload, not a deploy.
- Receipt photos you send are kept with the purchase order in Firebase Storage (under `receipts/`).
- The conversation lasts until you press New chat or reload the page. By default Anthropic doesn't train its models on API data.
- To switch it off: delete the key in the Console. To rotate the key: create a new one, run step 4 again, delete the old one.
