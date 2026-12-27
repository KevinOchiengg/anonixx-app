# Features

Unless marked, each feature is on both web and app. Prices are in coins.

## Navigation (app tabs)

| Tab | Label | What |
| --- | --- | --- |
| Feed | Desires | Full-screen swipe feed |
| Messages | Rooms | Link Up chats, Room settings |
| Create | + | Post a drop |
| Lives | Lives | Live sessions |
| Activity | Activity | Notifications (sign-in needed) |

The website has the same parts, plus public pages for Google: guides, topics, city confession pages (`/confessions/<place>`) and share images. The confession lists on those pages hold a higher bar than the feed: no 18+ drops or Link ups, no explicit words the 18+ filter missed, no all-caps adverts, no open "hmu / DM me" asks, no members advertising Anonixx itself, no "Confess ..." prompts, and no repeats. Every public page opens with the same header: the logo (home) and, for guests, Sign in and Join (`Web/components/SiteHeader.tsx`). The four main landing pages each have a layout of their own (styles `.lp-*` in `Web/app/seo.css`): Confessions is a wall of real confessions as large quotes with a coral "Your turn." block after the fourth; Connections tells one Knock start to finish on a timeline (read, Knock, Accept, talk) with the FAQ below; Lives shows who is live now, or says plainly that nobody is and offers Go live, with what hosts keep (80% of entries, all gifts); Guides is a numbered contents page grouped into Confessing and Meeting people, with read times (each guide's `group` in `Web/lib/guides.ts`).

## Drops

| Kind | How it works |
| --- | --- |
| Confession | Text, free to post. No Link Up button; people knock from the Room |
| Hookup post | 18+, costs coins to post, live for 12h by default (48h max), has a Link Up button, deleted after 7 days |
| Photo / video / audio | Media with a caption. Member media is hidden from guests and Google until an admin marks it safe or adult. A drop whose words are sexual turns 18+ by itself; the check reads through plurals and spelling tricks ("dicks", "fvck", "s3x", "n u d e s"), from 2026-12-24 (`Backend/app/utils/content_mode.py`). 18+ (Mature) drops open for website guests from a link, not blurred, once they answer the 18+ question (the guest feed itself leaves them out), and never show to Google (crawlers are spotted by their browser name) or the store app. Only drops marked **Sensitive** (a Post Studio switch under More settings) are blurred, for everyone, until tapped |
| Poll | A question with 2–4 options, or a picture poll (see below) |
| Official drop | Posted by admins, always shown as "Anonixx" |

- **Posting cost:** 3 coins (`DROP_POST_COST`) for hookup and other non-confession drops. Free for confessions, official drops and premium members.
- **Boost:** 9 coins for 24h (`BOOST_COST`).
- **Captions:** the first line is big (up to the first Enter, or else the first line on screen) and the rest is normal size. On media it's 17 px over 15 px, cut at 2 lines with "… more".
- **Sounds:** admins upload tracks tagged by mood, and drops get a track that fits their words.
- **Audio drops:** each one sits on its own doodle wall (about 140 faint monoline drawings, one colour and one line weight, no fills, from a set of 23: rose, candle, lips, broken bed, wine, cherries, handcuffs, heart and arrow, peach, eggplant, penis, vulva, condom, lock, moon, lace bra, flame, drop, spark, rose vibrator, dildo, bullet vibrator, wand; shuffled and coloured from the drop's ID) with the sign-up page's coral splashes over it (no stars). The wave is 86 hair-thin bars (about 260 px wide, 210 px tall) driven by the real sound: the middle bar is the voice right now and each bar further out is a moment earlier, so every beat lands in the middle and travels outward, and the wave narrows to sharp points at both ends (10 frames a second, from `audio_envelope`); green in the middle through yellow, orange and red to pink at the ends; played bars light up in full colour up to a white playhead, the rest stay faint. The wall is drawn once and stays still; only the light layers and the wave move, so phones don't flicker. The server measures each voice's loudness once (`Backend/app/tasks/voice_envelope.py`). Explicit doodles show on mature drops, and on the website on every audio drop for signed-in viewers who confirmed 18+; guests get the safe set except on mature drops; Google and the Play Store app always get the safe set (the app keeps explicit doodles to mature drops).
- **Audio drop extras:** drag or tap along the wave to jump, with the time under it; a coral dot on the progress line marks the loudest two seconds (the best part); on the website, a pulsing "Tap for sound" shows while the feed is muted (the app plays with sound). Subtitles show under the wave when `OPENAI_API_KEY` is set on the server (Whisper, `audio_captions`). Voice replies already exist as voice notes in comments.
- **Share as video:** voice drops can be shared as a 720×1280 video (laid out at 1080×1920; saved smaller and on 2 threads because the API runs on Render free with 512 MB, and a full-size render crashed it) (doodle wall, moving wave, the anonixx wordmark, first caption line, "Listen on anonixx.com"); every Share as video / photos also copies a ready caption (first line, one line about Anonixx, 4 mood hashtags; a neutral line for 18+ and link-up drops) because Instagram and TikTok can't take one from another app, made ahead of time by the voice worker (newest first) or on first share, once per drop, by `Backend/app/services/audiogram.py`; on the live server it takes about a minute, so the website waits up to 150 s (`POST /drops/{id}/audiogram`, kept on R2 as `audiogram_hd_url`; a drop that fails or crashes twice is skipped, `audiogram_hd_tries`). The social publisher posts voice drops to Facebook and Instagram as this video.
- **Post to our pages (super admin):** Share (button or long press) has "Post to our pages" on web and app. It shows what will go out (the Reel, photo or drop card, and an editable caption, posted as written with anonixx.com on its own line at the end (on Facebook a short link to that drop, `anonixx.com/s/<code>`; on X the drop's link); no hook line, closing line or hashtags, decided 2026-12-21. Automatic posts of members' text confessions keep the hook, closing line and hashtags (`Backend/app/services/caption_engine.py`)), lets you tick Instagram and Facebook (X and TikTok appear only when connected), and posts right away, then shows Live with a View link or Didn't post with Try again. Each page says when the drop last went there, and Instagram shows how many posts are left today. Official drops and drops whose poster opted in can go out in any form; a member's text drop goes out only as the drop card; a member's photo, video or voice (unless they opted in and it has been checked), link up and paid drops never do, and the sheet says "Can't post this one" with the reason. 18+ drops aren't blocked here or in Share as video / photos: the super admin decides what fits Instagram and Facebook (decided 2026-12-21; automatic posting still never sends 18+, and 18+ still keeps drops away from Google and the store app). Manual posts skip the 3-hour Instagram gap and aren't retried on their own (`GET/POST /publisher/drops/{id}`, `GET /publisher/jobs/{id}`, `Web/components/PagesSheet.tsx`, `Frontend/src/components/feed/AdminShareSheet.jsx`).
- **Share on other apps (super admin only):** Share has "Post the video" (or photos) with TikTok, X, Telegram, Clapper, Our pages and Save (web only), then "Send the link" with WhatsApp, Copy link and More (`Web/components/SocialShare.tsx`, `Frontend/src/components/feed/AdminShareSheet.jsx`). Every tap makes the drop's file in an Anonixx look (`Backend/app/services/social_file.py`, `POST` and `GET /publisher/drops/{id}/file`, kept on R2 as `social_files`, made again when the drop changes). **TikTok and Clapper:** logo, title and anonixx.com kept clear of those apps' own buttons. **X and Telegram:** the Anonixx home screen without counts or admin buttons. Videos run up to 140 seconds, voices 60; a written confession becomes a silent video, split into up to 6 screens; photos stay photos. The caption is the drop's own words, then anonixx.com (X: the drop's link), copied and sent through the phone's share menu, because a website can't open TikTok directly. With the bot connected, Telegram posts straight to our channel, with a short link to the drop; until then it uses the share menu too. Automatic posting never goes to Telegram. 18+ drops are allowed: admins decide what fits each app. Link ups, paid drops and unchecked or unshared member photos and videos are refused with the reason. Facebook, Instagram and older app versions still use the watermarked file from `Backend/app/services/share_file.py`.
- **Bio links:** `anonixx.com/s/ig` (Instagram), `/s/tt` (TikTok), `/s/x` (X), `/s/tg` (Telegram), `/s/cl` (Clapper). All open the main feed and show in Visitors as that app.
- **Feed:** a mix of drops ranked by a hidden taste engine (`Backend/app/utils/taste.py`, `feed_mix.py`). Users never see why a drop was shown. A new guest (no history, not arriving on a shared drop) opens on a well-liked text confession from the last 30 days, ahead of pinned drops (`fetch_opener` in `feed_mix.py`, web and app). It must pass the same bar as the public Confessions list, and it is never an official "Confess the ..." prompt or a post about Anonixx, with a one-time line "Anonymous confessions. No names, no faces." that closes on X or the first swipe (not shown to someone arriving on a shared drop). Text confessions have no side bar; a small coral label above the text says what each one is: "Confession" (a drawn coral masquerade mask) or "Hookup" (joined signs, pink Venus and blue Mars). Rail counts show only when above zero. On screens 1200 px and wider the website adds a left menu and an "Up next" panel of the next four drops on the right; the bottom bar hides there (`Web/components/FeedSide.tsx`). From 1200 to 1439 px the menu is icons only (tabs and a round + button); from 1440 px it opens up with a search box, labels, Drop a confession, Sign in/Join and the Explore links and legal line in small grey at the bottom, and the top bar drops its own Sign in, Join and Search so nothing shows twice. Typing in the menu search opens `/search?q=…`. The cookie bar is one slim line (bottom right on wide screens).
- **Search:** across every drop type. Saved searches can alert you.
- **Discover:** "Near" (fresh Link Ups and Rooms by a place people chose) and "Stories" (latest, unanswered, trending, topic, mood).

## Polls

- After you vote you see the total votes and "You're with the X%"; under 10 votes it says "You're one of the first to vote." instead, so a new poll never looks empty.
- **Undo:** for 5 seconds after voting, a coral "Undo" sits next to the result; after that the vote is locked (`DELETE /drops/{id}/vote` accepts it up to 10 s to cover slow connections). Votes can't be changed later, like X and Instagram polls, so results stay honest.
- A poll shows one question: its text. Editing an official poll updates both, and \*bold\* marks never show as stars.
- **Picture polls:** two photos side by side (a 5:4 frame, so each side is a tall photo), or one photo split down the middle, exactly 2 options. The option names show as labels on each side (e.g. "Short sleeve" / "Long sleeve").
- **Women vs men split:** shown once a gender has 10+ votes (`SPLIT_MIN_VOTES`).
- Code: `Web/components/PollView.tsx`, `Frontend/src/components/feed/DropCard.jsx`, `poll_splits()` in `Backend/app/api/v1/drops.py`.

## Rooms, Knocks and Link Up

1. Every poster has a **Room**: theme, font, picture, gallery (up to 3), welcome note or audio, door rules, call permissions.
2. Others **Knock** for free. The Link Up fee (6 coins, `COINS_UNLOCK_COST`) is held when the knock is sent.
3. The owner **Lets them In**. The fee is kept and a **Link Up** chat opens. Decline, cancel, no answer in 7 days, or a deleted post gives the coins back.
4. If the owner never writes within 7 days of letting someone in, the fee is refunded.
5. Mutual knocks connect free. Premium members link up free.
6. **Calls:** direct audio/video calls and group sessions in a Room (4 guests free, more can be bought). Built on Agora.
7. **Deceptive hookup report:** only someone who linked up can report it. If confirmed, the reporter is refunded and the poster gets a strike (2nd = 7-day posting ban, 3rd = account disabled).

## Lives

- A host goes live or schedules one, and sets an entry price (1–500 coins).
- Viewers get one 30-second preview, then pay to stay until the live ends.
- Members chat and send gifts (Rose 1 → Crown 25 coins).
- The host keeps 80% of entry fees and 100% of gifts. Anonixx keeps 20% of entry fees.
- Hosts can pay to promote a live in the feed: 1h = 3, 6h = 10, 24h = 25 coins.
- Payouts are manual and weekly (M-Pesa in Kenya, PayPal or bank anywhere). An admin verifies ID first.
- Adult lives are built but switched off (`ADULT_LIVES_ENABLED`).

## Activity and alerts

- **Activity centre:** knocks, replies and other things people do on your drops. Tap a face or name to open that person's Room and knock.
- **Push alerts:** website (web push) and app (Expo). After you send a knock or a message, a soft "Know when they reply" card asks at most once every 7 days.

## Money

| Item | Detail |
| --- | --- |
| Welcome coins | 33 on signup (`WELCOME_BONUS`) |
| Coin packs | Starter (3 coins) and Popular (6 coins). Price by country tier (`geo_pricing.py`) |
| Pay with | Card (Stripe), Google Play, M-Pesa (Kenya only, KES only shown there) |
| Premium | Monthly. Free posting and Link Ups, longer chat time after a Link Up (14 days instead of 7), no ads |
| Referrals | Both sides get credit when the new person finishes onboarding |
| Daily rewards | Ended. Old routes stay so older apps don't break |
| Refunds | Requested through support, decided by a super admin |

## Other user features

- **Send to WhatsApp:** send a confession to someone anonymously. They first get a consent message with no confession text (Accept / Decline / Block).
- **Support chat:** one conversation per user.
- **Profile:** my posts, saved, coins, premium, referrals, dashboard (my stats), edit profile.
- **Settings:** block list, feed location, moderation history, change password, delete account, legal.
- **Ads Manager:** advertisers buy campaigns charged per person reached. House and affiliate ads are posted from the Post Studio. Adult interests are never stored on anyone.
- **Affiliate ads:** made only in the Post Studio ("New ad" on the Ads page opens it with "Affiliate offer" on). They show **Anonixx** as the poster; the shop is named on the button ("See it on Jumia" by default), and an optional price shows next to "Sponsored" ("Sponsored · KES 2,499"). The Studio shows the ad as it will look, with a checklist (shop, price, link, caption under 120 characters) and a "Test link" button. The Ads page only edits running ads (shop, price, link with Test link, caption, button, audience, end). Any ad whose words are about sex turns 18+ by itself.

## Admin (web and app)

Admin home is **Home** in the menu (web and app; the bell's list is headed "To check"; the page itself has no title or subtitle, just "+ Post a drop" on the web and "Admin" / "Super admin" in the app header): cards for photos & videos to check, reports, unread support chats and pending refunds, a line for failed posts and system alerts, and today's active users, sign-ups and drops, all from `GET /admin/needs-you` (counts limited to the admin's role); quick decisions and charts sit below. Pages are grouped Content, Safety, People, Money & growth, System, with "Find anything" (Ctrl K) on the web and a page search on the app; red numbers show where work waits. Safety pages (Moderation with tabs for photos & videos, flagged posts and deception, each showing its count; Refunds) use the shared look: serif page title with a one-line explanation (`PageHead` / `AdminHeader` with `sub`), pill tabs, roomy cards, big decision buttons ("Keep it up" / Delete, Safe / Adult in a grid on the web) and an "All clear" empty state (`AllClear`, web and app). People pages use the same look: Users has a search and All / Verified / Premium / Banned / Admins chips (`GET /admin/users?status=`) with the total in the subtitle; Support lists unread chats first with a red count and an initial avatar; Link ups, Lives and Live now got titles with one-line explanations and "All clear" empty states. Every other admin page (Posts, Sounds, Captions, Search tools, Control room, Money, Growth, Visitors, Ads, Advertisers, System, Activity log) shares the serif title, one-line explanation and a dashed "nothing here yet" box for empty lists (`.adm-empty` on the web, `a.emptyText` in the app). Every paged list jumps back to its first row when you change page (`scrollListTop` in `Web/components/admin/bits.tsx`). Mockup: https://claude.ai/artifact/3mkKjCY6S18T96G5ZiBGjs. Post Studio (Start: a big Video button, then Photos, Text, Audio and Poll, and drafts with Undo on delete; leaving a half-made drop (Back arrow, the phone's back button or swipe-back in the app) opens a bottom sheet with Discard and Save draft (Save draft waits for uploads, then leaves with "Saved to drafts."; tap outside to keep editing; no sheet when nothing would be lost); a Make → Post step bar; on Make the preview is phone-sized but small (about half the screen width on phones) so the timeline shows without scrolling; the Post screen shows a small preview with the caption beside it (tap the preview for the big view and, on videos, "Edit cover"; affiliate offers show the ad there and their checklist under the row) and "Share to Anonixx socials" (on by default; off for Mature, and any admin may switch it on), with When, Mature, Sound, guest preview, baking text in and Pin or boost behind one "More settings" line; a missing field is named right under it; picture polls are named on the photos themselves; drafts on the server, auto-captions; mockup https://claude.ai/artifact/7CNmCJ366TvJxgnNxeak6v), moderation, media review, users, posts, ads and advertisers, Link Ups, refunds, deception reports, Lives and payouts, search tools, caption bank and AI captions, sounds, support inbox, visitors and growth, money, audit log, alerts, and the **Agents control room** (team goal, stop-all switch, budget, daily Pulse, per-agent autonomy, approve and undo).

Background jobs (`Backend/app/tasks/`): scheduled drops, social publishing (Facebook, Instagram, X; TikTok is built but off and posted by hand; Graph API v27.0; videos as Reels from the share file, voice as its share video, text as the teaser card; Instagram at most once every 3 hours, `INSTAGRAM_POST_GAP_MINUTES`; a drop inside the gap is held as an Instagram-only follow-up for when it ends, and only the newest one waits; if one platform fails, only that one is tried again, up to 3 tries; if a platform's reply is lost, Facebook and Instagram are checked for the post, and one we can't confirm shows "May be live. Check the page" and is never sent again by itself; a post cut off by a server restart is picked up after 30 minutes; the teaser card and queueing run after the poster gets their answer), video compression and streaming pieces, AI captions, search upkeep, cleanup and refunds, and an admin monitor that sends alerts and a daily digest. Video work on the server (compressing, streaming pieces, voice share videos, share files) takes turns, one encode at a time with at most 2 threads (`heavy_slot` in `app/utils/audio_extract.py`), because the API runs on Render free with 512 MB; on that plan keep `VIDEO_SERVER_REENCODE` off, since phones already shrink videos before upload. If Anthropic rejects `ANTHROPIC_API_KEY` or the account is out of credit, AI captions pause for 6 hours and say so in the logs instead of retrying every 2 minutes.
