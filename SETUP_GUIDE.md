# ProfileIQ — Razorpay Subscription Fix: Setup Guide

## What was broken
Both `index.html` and `app.py` linked to a **static Razorpay Payment Link**
(`rzp.io/rzp/FmC2uaMo`). Nothing in the code ever updated a user's `plan` or
`pro_expires_at` in Supabase after payment — it relied on users typing their
email correctly into a note, with someone presumably updating the database
by hand. There was no webhook, no automation.

## What's fixed
- Each "Upgrade to Pro" click now creates a **real Razorpay Subscription**
  tied to the logged-in user's ID (via `notes.user_id`), and opens Razorpay
  Checkout embedded in the app.
- A new **Supabase Edge Function** (`razorpay-webhook`) receives Razorpay's
  webhook events, verifies the signature, and automatically sets
  `plan='pro'` + `pro_expires_at` on the correct profile — no manual work,
  no email-matching required.
- Renewals (`subscription.charged`) extend `pro_expires_at` automatically
  every month. Failed renewals or cancellations don't yank access
  immediately — the user keeps Pro until the period they already paid for
  actually ends.

---

## Step 1 — Run the database migration
In Supabase Dashboard → SQL Editor, run `01_supabase_migration.sql`
(included). It adds `razorpay_customer_id`, `razorpay_subscription_id`, and
`subscription_status` columns to `profiles`.

## Step 2 — Create a Razorpay Plan
Subscriptions need a Plan ID. Run once (replace with your live/test keys):

```bash
curl -u <RAZORPAY_KEY_ID>:<RAZORPAY_KEY_SECRET> \
  -X POST https://api.razorpay.com/v1/plans \
  -H "Content-Type: application/json" \
  -d '{
    "period": "monthly",
    "interval": 1,
    "item": {
      "name": "ProfileIQ Pro",
      "amount": 19900,
      "currency": "INR",
      "description": "Unlimited scans, AI rewrite, PDF/DOCX downloads"
    }
  }'
```

Save the returned `id` (looks like `plan_xxxxxxxxxxxxx`) — this is your
`RAZORPAY_PLAN_ID`.

> Note: Subscriptions require your Razorpay account to have Subscriptions
> enabled (usually needs KYC/activation completed — check Dashboard →
> Subscriptions if the API call above fails with a permissions error).

## Step 3 — Deploy the webhook (Supabase Edge Function)
Requires the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
supabase login
supabase link --project-ref <your-project-ref>

# Set the secrets the function needs:
supabase secrets set RAZORPAY_WEBHOOK_SECRET=<choose-a-strong-random-string>
supabase secrets set SB_URL=https://<your-project-ref>.supabase.co
supabase secrets set SB_SERVICE_ROLE_KEY=<your-service-role-key>

# Deploy (--no-verify-jwt because Razorpay calls this, not a logged-in user)
supabase functions deploy razorpay-webhook --no-verify-jwt
```

Your webhook URL will be:
`https://<your-project-ref>.functions.supabase.co/razorpay-webhook`

## Step 4 — Register the webhook in Razorpay
Dashboard → Settings → Webhooks → Add New Webhook:
- **URL:** the function URL from Step 3
- **Secret:** the exact same string you set as `RAZORPAY_WEBHOOK_SECRET`
- **Active events:** `subscription.activated`, `subscription.charged`,
  `subscription.pending`, `subscription.halted`, `subscription.cancelled`,
  `subscription.completed`

## Step 5 — Add secrets to your app
In Railway (or wherever `app.py` reads `st.secrets` / env vars from),
add:
```
RAZORPAY_KEY_ID=<your key id>
RAZORPAY_KEY_SECRET=<your key secret>
RAZORPAY_PLAN_ID=<plan_xxxxxxxxxxxxx from Step 2>
```

## Step 6 — Deploy the updated files
Replace `app.py`, `requirements.txt`, and `index.html` with the versions in
this folder, then redeploy on Railway as usual (`git push`, or however your
pipeline works).

## Step 7 — Test end-to-end (use Razorpay Test Mode keys first!)
1. Log into the app, click **Upgrade to Pro**.
2. Complete checkout with a [Razorpay test card](https://razorpay.com/docs/payments/payments/test-card-upi-details/).
3. Click **Refresh my Pro status** — the badge should flip to PRO.
4. In Razorpay Dashboard → Test Mode → Subscriptions, use **Charge this
   now** to simulate a renewal and confirm `pro_expires_at` extends via
   the webhook logs (Supabase Dashboard → Edge Functions → Logs).
5. Switch to live keys/plan only after this all checks out.

---

## Files in this delivery
| File | Purpose |
|---|---|
| `01_supabase_migration.sql` | Adds subscription-tracking columns |
| `supabase/functions/razorpay-webhook/index.ts` | Webhook receiver, verifies signature, updates profile |
| `app.py` | Updated: creates subscriptions, embeds Razorpay Checkout, refresh-status button |
| `requirements.txt` | Added `razorpay` SDK |
| `index.html` | "Get Pro" now routes into the logged-in app instead of an anonymous payment link |

---

# GST invoices from Lekkasari (Nabhadika Labs Private Limited)

From now on the invoice a ProfileIQ Pro customer gets is a **GST tax invoice issued by Nabhadika Labs Private
Limited in Lekkasari**, not a receipt made by ProfileIQ. Lekkasari receives Razorpay's `subscription.charged`
webhook itself, issues the invoice (paid, numbered `INV/26-27/0001`…, SAC code and GST from the item set up in
Lekkasari), records the payment and emails the PDF to the customer. ProfileIQ's **Invoices** panel shows the same
invoices with **PDF** and **Email me** buttons; receipts ProfileIQ issued earlier stay listed under *Earlier receipts*.

The customer is matched by the `notes.user_id` ProfileIQ already puts on each subscription (`create_pro_subscription`),
and the name, email and mobile in the same notes go on the invoice.

## Steps
0. Lekkasari console: tick **Subscriptions** for Nabhadika Labs Private Limited (only businesses ticked there have this).
1. In Lekkasari, follow **docs/RAZORPAY-INVOICING.md** (gst-billing-platform repo): company details and GSTIN,
   a service item for ProfileIQ Pro, then Company settings → Razorpay auto-invoicing → + Connect.
2. Razorpay Dashboard → Settings → Webhooks: add Lekkasari's webhook URL and secret, with the events `subscription.charged`,
   `subscription.cancelled`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.completed`
   (the last five feed Lekkasari's Subscriptions report).
   Keep ProfileIQ's own `razorpay-webhook` as it is: it still switches Pro on and off.
3. **Stop ProfileIQ's own invoice email** in the `razorpay-webhook` Supabase Edge Function (the part that inserts into
   `invoices` and sends the "INVOICE / RECEIPT" email), otherwise customers get two invoices with different numbers.
   That function's code is not in this repository, so this one change is made in Supabase.
4. Railway variables for this app:
   ```
   LEKKASARI_API_URL=https://www.lekkasari.com/api/integrations/v1
   LEKKASARI_API_KEY=lks_...   (shown once in Lekkasari when you connect; "New API key" there makes another)
   ```
   Redeploy. Without these two variables the Invoices panel works exactly as before.
5. Test in Razorpay Test Mode: subscribe, then check the invoice in Lekkasari, the email, and the Invoices panel here.
