# GenPost — Setup Guide

Follow these steps in order to run GenPost locally or deploy it to production.

---

## 1. Neon Database

1. Sign up at [neon.tech](https://neon.tech) and create a project (e.g., `genpost`).
2. Under **Connection Details**, copy your **Pooled connection** string → `NEON_DATABASE_URL`.
3. Open the **SQL Editor** in Neon and run:
   - [`neon/schema.sql`](./neon/schema.sql)
   - [`neon/migration.sql`](./neon/migration.sql)

---

## 2. NextAuth Secret

Generate a secret key to sign login session cookies:
```bash
openssl rand -base64 32
```
Save it as `NEXTAUTH_SECRET` in `.env.local`.

---

## 3. X (Twitter) Developer App

1. Go to [developer.x.com](https://developer.x.com) and create a **Project** and **App**.
2. Open **User authentication settings** and set:
   - **OAuth 2.0**: Enabled
   - **Type of App**: Web App, Automated App or Bot
   - **App permissions**: Read and Write
   - **Callback URI**:
     - `http://localhost:3000/api/auth/x/callback` (local dev)
     - `https://yourdomain.com/api/auth/x/callback` (production)
   - **Website URL**: Your app URL
3. Under **Keys and Tokens**, copy:
   - **Client ID** → `NEXT_PUBLIC_X_CLIENT_ID` and `X_CLIENT_ID`
   - **Client Secret** → `X_CLIENT_SECRET`
4. Add API credits in the X Developer Portal billing tab and set a spending cap.
   - *Reminder*: X charges **\$0.015** per plain post, **\$0.20** per post with a link, **\$0.005** per post read, and **\$0.010** per user read.

---

## 4. Token Encryption Key

Generate a 32-byte (64-hex-character) key used to encrypt X tokens and Amnesia API keys in the database:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Save it as `TOKEN_ENCRYPTION_KEY` in `.env.local`.

> **Important:** Never change this key in production without re-encrypting existing tokens, or users will have to reconnect their X and Amnesia accounts.

---

## 5. Google Gemini API

1. Go to [aistudio.google.com](https://aistudio.google.com) and create an API key.
2. Save it as `GEMINI_API_KEY` in `.env.local`.

---

## 6. Cloudinary (Image & Video Uploads)

1. Create a free account at [cloudinary.com](https://cloudinary.com).
2. From your Cloudinary Dashboard, copy:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`

---

## 7. Paystack (One-Time Credit Top-Ups)

GenPost charges one-time payments (no recurring Paystack plans required):
1. Create an account at [paystack.com](https://paystack.com) and copy your **Secret Key** → `PAYSTACK_SECRET_KEY`.
2. Under **Settings → API Keys & Webhooks**, set your **Webhook URL** to:
   `https://yourdomain.com/api/webhooks/paystack`
   Make sure `charge.success` events are enabled.

---

## 8. Amnesia (Optional Voice Memory)

Users connect their own Amnesia account directly from **Settings** by pasting their personal Amnesia API key (`ak_...`).
- Set `AMNESIA_API_URL` in `.env.local` (defaults to `https://amnesia-io.onrender.com`).

---

## 9. Trigger.dev (Scheduled Publishing Worker)

1. Sign up at [trigger.dev](https://trigger.dev) and create a project.
2. Link it inside `genpost/` (or update `project` in [`trigger.config.ts`](./trigger.config.ts)):
   ```bash
   cd genpost
   npx trigger.dev@latest init
   ```
3. Copy your **Secret Key** from Trigger.dev → `TRIGGER_SECRET_KEY`.
4. Deploy the `publish-scheduled-posts` cron task:
   ```bash
   npx trigger.dev@latest deploy
   ```
   *(Remember to re-run `npx trigger.dev@latest deploy` whenever you change `trigger/` or `lib/x-publish.ts`.)*

---

## 10. Run Locally & Deploy

```bash
cd genpost
cp .env.local.example .env.local
# Fill in all variables above, then:
npm run dev
```

For production on **Vercel**:
1. Connect your GitHub repository and set the Root Directory to `genpost`.
2. Add all variables from `.env.local` in Vercel's **Environment Variables** settings.
3. Set `NEXTAUTH_URL` and `NEXT_PUBLIC_APP_URL` to your production Vercel URL.
4. Update your X App **Callback URI** and Paystack **Webhook URL** to match your production URL.
