# Decisions

Newest first. Each one: what, why, and what it means for building. Don't reopen one without new facts.

| Date | Decision | Why | So when building |
| --- | --- | --- | --- |
| 2026-12-17 | Post Studio is simplified on web and app: the Post screen shows only the preview, caption and Share to socials; everything else sits behind one "More settings" line, and errors show at the field | The old Post screen put about 10 choices in one list and failed silently when something was missing (the picture poll bug) | Add new post options inside More settings, not on the Post screen; keep its summary line up to date |
| 2026-12-17 | TikTok is posted by hand (Share as video plus a trending sound), not auto-posted. Week 1 reuses the Instagram files | Unreviewed TikTok apps can only post privately, review is slow and likely to refuse an 18+ app, tokens expire daily, and trending sounds can only be added in the app | Leave `TIKTOK_ACCESS_TOKEN` unset so the publisher skips TikTok |
| 2026-12-17 | Official socials auto-post again: official drops and drops whose poster opted in go to Facebook, Instagram (Creator account) and X. Videos go out as Reels (the watermarked share file), voice drops as their share video, text drops as the teaser card. Studio's "Share to Anonixx socials" starts on. Instagram gets at most 1 auto-post every 3 hours; Facebook and X one every 30 minutes. Replaces 2026-12-14 | Instagram now runs as a professional account linked to the Anonixx Page, and Reels reach non-followers while blurred cards don't. Spacing keeps the hand-made Week 1 Reels from being buried | Never send 18+, link up, paid or unchecked media to Meta; uncleared media falls back to the card. Page token lives only in Render (`FACEBOOK_PAGE_ACCESS_TOKEN`); gap is `INSTAGRAM_POST_GAP_MINUTES` |
| 2026-12-15 | New logo: lowercase "anonixx" wordmark (founder's open n, coral i-dot) and a coral padlock "a" icon | The old serif A was a placeholder with no idea in it; the keyhole says secret at any size | Use the Wordmark components and icon files; keep coral to the i-dot (never colour the xx) |
| 2026-12-14 | Official socials are posted by hand from the share sheet (Share as video) for now; no admin auto-post button; the super admin gets watermarked Share as video / photos. Audio walls and share videos have no stars | Free, works on WhatsApp too, and shows which platform brings visitors first | Build the one-tap admin post only when posting more than ~5 drops a day |
| 2026-12-13 | Every audio drop gets its own doodle wall (explicit doodles only on mature drops) and a thin spiky wave that follows the real voice | Grabs attention and kills boredom while listening | Keep explicit doodles off anything guests, Google or the store app can see |
| 2026-12-13 | Caption first line is big, the rest normal, on every drop. Media sizes are 17 px over 15 px | 20 px covered the photo or video | Keep the first line bigger but small enough to leave the media clear |
| 2026-12-12 | Picture polls: two photos side by side or one split photo, with option labels on each side, and a women vs men split after 10 votes | Make people stop scrolling and vote | Images are picked like normal posts. No drawing tools |
| 2026-12-10 | Traffic first, website first. Affiliates on hold | 9k visitors a month is too small to earn from affiliates | Rank work by how much web traffic it brings |
| 2026-12-10 | Explain things simply, like to a 9-year-old | Founder's request | Simple words, short |
| 2026-11-29 | Every change goes into both web and app | Some work had shipped on the web only | Find the twin screen and change it too |
| 2026-11-29 | A local currency is fine only when shown to people in that country | Stay global | Never show KES to everyone |
| 2026-11-21 | The Requests tab became paid **Lives**: hosts set prices and get 80%. Adult lives are built but off | Creator earnings live here, away from hookups | Never let host prices or earnings reach hookups or Link Up |
| 2026-11-21 | Professional code, few short comments | Founder's request | Clean names, no backstory comments |
| 2026-11-14 | The feed's learning stays invisible | Quality should sell sign-up, not "we learned you" | No "because you watched", no taste hints sent to apps |
| 2026-11-12 | Copy is one short line, no stacked reassurances | Over-explaining felt weak | Titles under ~8 words, body under ~12 |
| 2026-10-23 | Neutral and global, not a Kenyan app | Appeal everywhere | No city names, slang or local currency in shared copy |
| 2026-10-22 | Link Up is a fixed fee to Anonixx. Posters never set prices or earn | Paying a person for a hookup is a legal and payment-provider risk | Reward posters with visibility and control, not money |
| 2026-08-31 | All copy sounds like Anonixx (anonymity, desire, connection), never generic | Brand | Check the brand guidelines before any user-facing text |
| Earlier | Daily rewards ended; new accounts get welcome coins, then buy. The AI writer was retired: people write in their own words | Real people, real desire | Old routes stay only so older apps don't break |
