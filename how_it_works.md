# GenPost — How It Works

This guide explains how GenPost works from top to bottom in plain English—what each part does, how data moves through the app, and why key decisions were made.

---

## 1. The Big Picture

GenPost has four main jobs:
1. **Write posts for you** that sound like you (using Gemini AI + Amnesia voice memory).
2. **Find great posts to reply to** on X so you can grow your impressions safely.
3. **Store and schedule your drafts** (including images or videos via Cloudinary).
4. **Publish scheduled posts automatically** in the background (via Trigger.dev).

```mermaid
graph TD
    User([User Browser]) -->|NextAuth + Next.js App| App[GenPost Web App]
    App -->|Users, Posts, Credits| DB[(Neon Postgres)]
    App -->|Drafts & Safety Checks| Gemini[Google Gemini AI]
    App -->|Fetch Voice & Profile| Amnesia[Amnesia Memory Engine]
    App -->|Upload Images / Video| CL[Cloudinary]
    App -->|Search Posts & OAuth| X_API[X API v2]
    App -->|One-Time Credit Top-Ups| Paystack[Paystack]
    Trigger[Trigger.dev Cron Worker] -->|Every Minute: Due Posts| DB
    Trigger -->|Refresh Tokens & Upload Media| X_API
```

---

## 2. Pages in GenPost

### Public Pages
- **`/` (Home / Landing Page)**: Explains post generation and reply impression farming, detects the visitor's region to show prices in NGN or USD, and links to Login, Sign Up, Terms, and Privacy.
- **`/signup` & `/login`**: Email and password authentication powered by NextAuth (`bcryptjs` password hashing + JWT session cookies).
- **`/terms` & `/privacy`**: Legal pages.

### Dashboard Pages (Login Required)
- **`/dashboard` (Posts)**: Your main workspace. Filter posts by **All**, **Drafts**, **Approved**, **Posted**, or **Failed**. You can edit text, attach up to 4 images or 1 video, set a schedule time, delete single posts, or select multiple posts to delete at once. Reply drafts show a `Replying to @username` badge and open the original post inside the Edit modal.
- **`/dashboard/reply` (Reply)**: Enter topics and/or keywords (both optional, use either or both) and choose how many replies (`1`–`15`). GenPost scans up to 15 recent X posts, applies strict quality and safety rules, and drafts replies in your voice. Each preview card lets you edit the reply, copy it, save it as a draft, or click **Open & Reply on X** to open X's native reply box pre-filled.
- **`/dashboard/new` (Generate)**: Pick topics, post types (or add custom ones), choose `5`–`50` posts with a slider, and optionally add extra context. Gemini generates the batch and saves them as drafts.
- **`/dashboard/connect-x` (Connect X)**: Links your X account using OAuth 2.0 PKCE so GenPost can read posts and publish on your behalf.
- **`/dashboard/settings` (Settings)**: View your account stats, connect/manage your Amnesia voice memory, buy or top up credit packs via Paystack, or delete your account.

---

## 3. Database Structure (Neon Postgres)

GenPost uses four tables in Neon Serverless Postgres:

- **`public.users`**: Stores email, hashed password, encrypted X OAuth tokens, encrypted Amnesia API key, active tier name, `monthly_post_quota` (total post credits), `posts_used_this_cycle`, `reply_clicks_quota` (total reply search credits), and `reply_clicks_used_this_cycle`.
- **`public.posts`**: Stores every generated post and reply draft (`content`, `status` = `draft` | `approved` | `posted` | `failed`, `scheduled_time`, `x_post_id`, `error_message`, and JSON `metadata` such as `topic`, `type`, `amnesia_used`, and `reply_to` details).
- **`public.media`**: Stores uploaded Cloudinary file URLs, `file_key` (Cloudinary `public_id` for cleanup), media type (`image` or `video`), dimensions, and size.
- **`public.post_media`**: Links posts to their attached media in display order (`position` `0`–`3`).

---

## 4. Security & X Account Connection

### Keeping Tokens Safe
Your X access token, X refresh token, and Amnesia API key are never saved in plain text. Before hitting the database, [`genpost/lib/crypto.ts`](file:///c:/Users/HP/Documents/Projects/Genpost_automation/genpost/lib/crypto.ts) encrypts them using **AES-256-GCM** with a random 12-byte IV and authentication tag (`iv.authTag.ciphertext`).

### OAuth 2.0 PKCE & Automatic Token Refresh
- Connecting X requests these scopes: `tweet.read tweet.write media.write users.read offline.access`.
- A unique partial index (`idx_users_x_user_id_unique`) ensures one X account cannot be linked to multiple GenPost accounts at the same time.
- X access tokens expire every 2 hours. Before any X API call, [`getValidXToken()`](file:///c:/Users/HP/Documents/Projects/Genpost_automation/genpost/lib/x-oauth.ts) checks if the token expires within 5 minutes and automatically refreshes it using the encrypted refresh token.

---

## 5. Personalized AI Writing (Gemini + Amnesia)

Generic AI posts sound fake. GenPost avoids this by pairing **Gemini (`gemini-2.5-flash`)** with **Amnesia**:
1. When you click Generate or Reply, GenPost checks if you connected an Amnesia key (`ak_...`) in Settings.
2. It queries Amnesia's `/api/context` endpoint for your **voice traits** (slang, tone, rhythm) and **topic-relevant background** (only facts relevant to the topic—so unrelated hobbies don't leak into tech posts).
3. Gemini returns strict JSON matching a schema (`responseMimeType: "application/json"`) so drafts always parse cleanly into the dashboard.
4. When you visit Settings, GenPost also verifies your Amnesia key live against `/api/auth/me` and automatically clears stale keys if you regenerated or revoked them in Amnesia.

---

## 6. Smart Reply & Impression Farming

The **Reply** feature is built to keep your account safe and your X API read costs low:

### How It Saves Read Costs
1. `searchRecentCandidateTweets()` calls X's `GET /2/tweets/search/recent` capped at **15 posts per click** and **without** `expansions=author_id` (so you don't pay `$0.01`/user for all 15 posts).
2. All 15 posts are filtered locally first using the hardcoded rules.
3. Only the few unique authors whose posts actually passed the rules are looked up via `GET /2/users?ids=...`.

### Hardcoded Reply Rules
A post is only eligible if **all** of these are true:
- **Fresh**: At most **16 hours old**.
- **High reach**: At least **1,000 impressions** and **30 likes**.
- **Not crowded**: At most **350 comments**.
- **Original & organic**: Not a retweet, not a reply itself, and not an ad/sponsored post.
- **Brand-safe**: Not about politics, religion, tragedy, death, sensitive news, or adult content (checked by keyword filters, X's `possibly_sensitive` flag, and a Gemini safety pass).
- **Anti-spam**: Never replies twice to the same post, and enforces fewer than **3 replies to the same account in 24 hours**.

### Why Replies Open on X Instead of Auto-Posting
X's self-serve API blocks automated `POST /2/tweets` replies to posts where your account wasn't `@mentioned` or isn't the author (`403 Authorization Error`). To work cleanly without needing an Enterprise X plan, GenPost drafts the reply for you and provides a **1-click "Open & Reply on X"** button (`https://x.com/intent/tweet?in_reply_to=...&text=...`) that opens X with your reply pre-filled.

---

## 7. Media Uploads & Scheduled Auto-Publishing

1. **Uploading to Cloudinary**: Selecting images (up to 4, max 4MB each) or a video (1 max, up to 16MB) uploads directly through `/api/media/upload` to Cloudinary and saves the record in `public.media`. Deleting a post (or batch-deleting posts) automatically deletes the linked files from Cloudinary too.
2. **Background Publishing (Trigger.dev)**: Every minute (`* * * * *`), [`publish-scheduled-posts.ts`](file:///c:/Users/HP/Documents/Projects/Genpost_automation/genpost/trigger/publish-scheduled-posts.ts) queries Neon for `approved` posts whose `scheduled_time` has arrived.
3. **X API v2 Chunked Media Upload**: [`publishPostToX()`](file:///c:/Users/HP/Documents/Projects/Genpost_automation/genpost/lib/x-publish.ts) downloads any attached media from Cloudinary and uploads it to X using the **X API v2** endpoints:
   - `POST https://api.x.com/2/media/upload/initialize`
   - `POST https://api.x.com/2/media/upload/{id}/append` (1MB chunks)
   - `POST https://api.x.com/2/media/upload/{id}/finalize`
   - `GET https://api.x.com/2/media/upload?command=STATUS&media_id={id}` (polls video/GIF processing until complete)
4. **Publishing & Quota Tracking**: Once media is ready, it creates the tweet via `POST https://api.x.com/2/tweets`, saves `x_post_id`, marks the post `posted`, and increments `posts_used_this_cycle`.

---

## 8. Pay-As-You-Go Billing & Geo-Pricing (Paystack)

GenPost uses **one-time credit packs** rather than recurring monthly subscriptions:
- **Geo-Detection**: [`lib/geo.ts`](file:///c:/Users/HP/Documents/Projects/Genpost_automation/genpost/lib/geo.ts) checks request headers (`x-vercel-ip-country` / `cf-ipcountry`) against 56 African country codes to show **NGN** prices locally and **USD** prices globally.
- **Credit Packs**:
  - **Free**: 10 posts · 3 reply clicks
  - **Starter** (₦5,500 / \$14): +30 posts · +10 reply clicks
  - **Growth** (₦11,000 / \$35): +100 posts · +20 reply clicks
  - **Agency** (₦27,500 / \$89): +300 posts · +60 reply clicks
- **Additive Top-Ups**: When Paystack sends a HMAC-SHA512 verified `charge.success` webhook to `/api/webhooks/paystack`, the purchased post and reply click credits are **added onto** the user's existing balance. Credits never expire.
