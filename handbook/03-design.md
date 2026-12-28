# Design

The full rules (voice, words, logo, colours, fonts, icons) are in the brand guidelines: `.claude/skills/anonixx_brand_guidelines_skill/guidelines.md`. Live copy: https://claude.ai/artifact/WDoyrNSE2pPAgYgwgNp3xj. This page is the quick version, plus the main building blocks on screen.

## The look in one line

Dark night navy, soft light text, and one coral colour that carries every action. A serif italic for feeling, a clean sans for everything else.

| Token | Hex | Use |
| --- | --- | --- |
| Coral | #FF634A | Main action, active tab, liked/saved, live, the logo's i-dot and padlock icon |
| Night | #0b0f18 | Background |
| Surface | #151924 | Cards, inputs, sheets |
| Text | #EAEAF0 | Reading text |
| Muted | #9A9AA3 | Meta, timestamps |
| Gold | #fbbf24 | Coins and premium only |

- **Fonts:** Fraunces SemiBold Italic (feeling) and DM Sans in the app; the system sans on the web.
- **Logo:** lowercase "anonixx" wordmark (the founder's open n, coral i-dot) plus a coral padlock "a" icon on night navy. Code: `Web/components/Wordmark.tsx` / `Frontend/src/components/common/Wordmark.jsx`; icon files `Web/public/icon.png` and `favicon.ico` (16–64 px, for Google and older browsers), `Frontend/assets/`. Concepts board: https://claude.ai/artifact/89fAKhHLe1G5dQ9RciEidE
- **Icons:** Lucide only, stroke 2, except platform logos (WhatsApp, Telegram, X share rows and the WhatsApp quick-share button), which use each platform's own logo and colour. Menu rows use a coral icon in a soft rounded tile. No emoji as icons.
- **Design reference:** Canva-level polish. One coral thing per screen should draw the eye.
- **Tokens in code:** `Frontend/src/utils/theme.js`, `Web/app/globals.css`.

## Main screens and components

| Piece | Web | App |
| --- | --- | --- |
| Swipe feed slide | `components/Slide.tsx` | `screens/feed/DropsSwipeScreen.jsx` |
| Text confession card | `components/ConfessionCard.tsx` | `components/feed/ConfessionCard.jsx` |
| Poll | `components/PollView.tsx` | `components/feed/DropCard.jsx` (PollCard) |
| Audio drop wall and wave (shared videos draw the same one: `Backend/app/services/social_voice.py`; change all three together) | `components/AudioStage.tsx`, `lib/doodleWall.ts` | `components/feed/AudioWall.jsx`, `utils/doodleWall.js` |
| Caption with big first line | `app/feedparity.css` | `components/common/InlineMoreText.jsx`, `FirstLine.jsx` |
| Knock and pay sheet | `components/KnockPay.tsx` | `utils/knock.js` |
| Confirm dialog | `components/ConfirmDialog.tsx` | `components/ui/ConfirmHost.jsx` |
| Offline notice, "You're offline." only (Wi-Fi-off icon, close, Try again; a server outage shows no pop-up, pages show their own "Can't reach Anonixx"; hides itself and the drop carries on playing when the connection returns, `lib/reconnect`) | `components/ServerDown.tsx` | `components/ui/ServerDown.jsx` |
| Activity | `components/ActivityPage.tsx` | `screens/activity/ActivityScreen.jsx` |
| Post Studio | `components/admin/studio/` | `screens/admin/studio/` |
| Feed rail buttons (coloured see-through circles, icon half the circle, no zero counts) | `app/feedparity.css` (`.r-act`) | `components/feed/RailButtons.jsx` |
| Wide-screen menu and Up next | `components/FeedSide.tsx` | (phone only) |

## Caption system (drops over media)

| Part | Size | Style |
| --- | --- | --- |
| First line | 15 px | Serif italic 600, white |
| Rest | 14 px, line height 1.4 | Sans 400, white 90% |
| Cut | 2 lines | Ends in "… more" |

Text-only confession cards: the first line is the headline (20–22 px, bold) and the rest is normal.

## Pictures

Keep screenshots and mockups in [`images/`](images/), named `feature-what.png` (for example `poll-picture-results.png`).

| Picture | Link |
| --- | --- |
| Picture poll mockups (before and after voting, text poll) | https://claude.ai/artifact/6XHqvS9MPoj2D1RTgMzAv5 |
| Audio drop doodle wall mockups | https://claude.ai/artifact/Uog3BiUDmUWP59cZ1a94UY |
| The Anonixx phone, for app pictures (open in a browser) | [`images/phone.html`](images/phone.html) |
| Banner and advert with the phone | [`images/phone-banner.jpg`](images/phone-banner.jpg), [`images/phone-advert.jpg`](images/phone-advert.jpg) |

**The Anonixx phone:** deep coral metal body (`#d9462f` to `#94281a`), a bright coral line (`#ff7a63`) around the screen, the keyhole as the camera. Real screens, words written by us, no counts. Zoom in so the confession can be read on a small phone. Store pictures need screens taken from the app, not the website.
