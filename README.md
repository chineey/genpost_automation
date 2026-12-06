# GenPost — AI-Powered X Post & Reply Growth Platform

GenPost helps creators and businesses stay active on **X (Twitter)** without staring at a blank screen every day. It writes posts in your personal voice using **Google Gemini** and **Amnesia**, lets you schedule them with images or videos, and helps you grow your reach by finding high-performing posts in your niche to reply to.

The application code lives inside the [`genpost/`](./genpost) folder.

---

## What You Can Do With GenPost

- **Generate Posts in Your Voice**: Pick your topics and post styles (questions, hot takes, tips, jokes, news, or custom formats), choose `5`–`50` posts with a slider, and get ready-to-review drafts in seconds.
- **Find & Reply to Trending Posts (Impression Farming)**: Search X by topic or keyword to find fresh, high-engagement posts that pass strict quality and safety filters. GenPost drafts a reply in your voice so you can edit, copy, or open it pre-filled on X in one click.
- **Schedule & Auto-Publish**: Review drafts on your dashboard, attach up to **4 images** or **1 video**, pick a date and time, and a background worker publishes them to X automatically.
- **Sound Like Yourself, Not a Robot**: Connect your **Amnesia** memory profile so drafts match your real slang, tone, and background instead of generic AI phrasing.
- **Pay-As-You-Go Credits**: No monthly subscriptions. Buy a credit pack when you need one, use your post and reply credits at your own pace, and top up anytime — unused credits carry over and never expire.

---

## Tech Stack

| Part | Technology | What It Does |
|---|---|---|
| **Web App** | Next.js (App Router), React, TypeScript, Tailwind CSS | Dashboard, landing page, and API routes |
| **Database** | Neon (Serverless Postgres) | Stores users, encrypted tokens, posts, and media metadata |
| **Login & Sessions** | NextAuth (Auth.js) | Email/password sign-up and login |
| **AI Writing** | Google Gemini (`gemini-2.5-flash`) | Generates posts, replies, and safety checks |
| **Voice Memory** | Amnesia API | Remembers your tone, style, and personal context |
| **Media Hosting** | Cloudinary | Stores uploaded images and videos |
| **Background Scheduler** | Trigger.dev | Checks every minute for scheduled posts and publishes them to X |
| **Payments** | Paystack | One-time credit pack purchases in NGN (Africa) or USD (Global) |

---

## Documentation

- [**How It Works (`how_it_works.md`)**](./how_it_works.md): A plain-English walkthrough of the architecture, pages, database, security, reply rules, and background publishing.
- [**Setup Guide (`genpost/SETUP.md`)**](./genpost/SETUP.md): Step-by-step instructions to configure Neon, X OAuth, Gemini, Cloudinary, Paystack, and Trigger.dev.
- [**App Directory Guide (`genpost/README.md`)**](./genpost/README.md): Quick dev commands for running the Next.js app and Trigger.dev locally.

---

## Quick Start

1. **Go to the app folder and install dependencies**:
   ```bash
   cd genpost
   npm install
   ```
2. **Set up environment variables**:
   ```bash
   cp .env.local.example .env.local
   ```
   Fill in your keys by following [`genpost/SETUP.md`](./genpost/SETUP.md).
3. **Create the database tables**:
   Run [`genpost/neon/schema.sql`](./genpost/neon/schema.sql) and [`genpost/neon/migration.sql`](./genpost/neon/migration.sql) in your Neon SQL Editor.
4. **Run the app and scheduler**:
   ```bash
   npm run dev
   ```
   In a second terminal:
   ```bash
   npx trigger.dev@latest dev
   ```
