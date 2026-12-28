# Building blocks

Think of Anonixx as a shop: the website and app are the shop windows, the API is the shop assistant, and the database is the storeroom.

## The three codebases

| Folder | What | Built with |
| --- | --- | --- |
| `Web/` | Website and web admin | Next.js (App Router), TypeScript |
| `Frontend/` | Android and iOS app | React Native + Expo, Redux Toolkit plus AuthContext |
| `Backend/` | API and background jobs | Python FastAPI, MongoDB (Motor) |

## Outside services

| Service | Used for |
| --- | --- |
| Render | Hosts the website and the API (the API sleeps when idle). Vercel is no longer used |
| MongoDB Atlas | Database `anonixx` (the old `anonispill` database is kept as a backup) |
| Cloudflare R2 | Photos, videos, audio |
| Cloudflare Stream | Some video drops |
| Agora | Room calls and Lives |
| Socket.IO | Live chat and updates |
| Expo push / Web push (VAPID) | Push alerts |
| Stripe, Google Play, M-Pesa | Payments |
| Facebook, Instagram, X, TikTok | Social auto-publishing of drops (TikTok is off). Facebook and Instagram share one key, from the system user "Anonixx Poster" in Meta Business settings |
| Telegram bot | Posts a drop to our channel when the super admin taps it (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL`) |
| EAS | Builds the Android APK |

## Backend map (`Backend/app/api/v1/`)

| Area | File |
| --- | --- |
| Sign up, login | `auth.py`, `users.py` |
| Drops, feed, polls, boost | `drops.py` |
| Knocks and Link Up | `unlock_requests.py` |
| Rooms (profile, theme, gallery) | `chat_profile.py` |
| Calls | `drop_calls.py` |
| Lives | `lives.py` |
| Coins, premium, prices by country | `coins.py`, `premium.py`, `geo_pricing.py` (all coin moves go through `utils/coin_service.py`) |
| Search and discover | `search.py`, `discover.py` |
| Activity and badges | `notifications.py` |
| Public website reads | `public.py` |
| Upload | `upload.py` |
| Ads | `ads.py`, `ad_manager.py` |
| Admin | `admin.py`, `admin_insights.py`, `media_review.py`, `studio.py`, `captions.py`, `caption_ai.py`, `sounds.py` |
| Agents | `control_room.py`, `agent_hub.py` |
| Support, referrals, WhatsApp, visitors | `support.py`, `referrals.py`, `whatsapp.py`, `visits.py` |

Every router is registered in `Backend/app/main.py`.

## Accounts and safety

- Login uses a 30-day token (JWT). There are no refresh tokens.
- Signup asks for gender (male, female, non-binary). It feeds things like the women vs men poll split.
- 18+ check before adult content. Guests answer "Are you 18 or older?" before their first hookup post or 18+ drop (`Web/components/AgeQuestion.tsx`, `Web/lib/adultAnswer.ts`; app `components/feed/AgeQuestion.jsx`, `utils/adultAnswer.js`). Mark any new adults-only drop kind in `isAdultDrop` on both.
- Website analytics are anonymous: a random browser id, no IPs (`Web/lib/track.ts`).

## Deploying

| What | How |
| --- | --- |
| Website and API | `git push` to `main`. Render builds both on its own |
| App | Build a new APK with EAS. App changes reach phones only after a new build |
| Secrets | Set in Render settings, never in code or chat |

## Claude tools

| Tool | Used for |
| --- | --- |
| Instagram Agent Skill (`/ig-reel`, `/ig-caption`, `/ig-plan`, `/ig-viral`, ...) | Reel scripts, captions and the weekly plan for posting by hand. It never posts. Keep 18+ out and follow the brand voice |
| Last 30 Days (`/last30days`) | What people say this month on Reddit, TikTok, YouTube and X, for drop and post ideas |
| Impeccable (`/impeccable`) | Design checks on every screen Claude edits |
| Playwright MCP | Claude opens anonixx.com in a real browser to test flows |
