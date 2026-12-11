# Listicle pages: research and drafts (2026-12-11)

Status: **draft, not live.** No site files were edited, nothing was posted.

## 1. Keyword research

**Data limits, read first.** Ahrefs is on the Free plan with 0 API units (`subscription-info-limits-and-usage`, checked today), so there are **no measured search volumes or difficulty scores in this report**. Web searches did not turn up public volume numbers for these phrases either. The table ranks demand by a **guess** (High / Medium / Low), based on how many competing pages exist and how the results page looks. To get real numbers, pull these phrases from Google Search Console (once the pages are live) or from Google Keyword Planner, or add Ahrefs credits.

| Keyword | Demand (guess, not measured) | Who ranks now (from web search, Dec 2026) | Can Anonixx win? | Page |
| --- | --- | --- | --- | --- |
| apps like whisper | Medium | Small blogs (backtofrontshow.com, rigorousthemes.com, tms-outsource.com, tech21century.com), AlternativeTo | **Yes.** Weak pages, several with wrong or missing shutdown dates | `/guides/apps-like-whisper` (new) |
| whisper alternatives | Medium | Same blogs, plus pages about OpenAI's Whisper speech tool (mixed meaning) | Yes | same page |
| whisper app shut down / what happened to whisper | Low to Medium | Wikipedia, eSafety, a change.org petition | Yes, as a section on the same page | same page |
| anonymous confession app | Medium | Mostly single App Store listings, no strong "best of" list | **Yes** | `/guides/best-anonymous-confession-apps` (new) |
| anonymous confession website | Low to Medium | Single sites, old articles (TechRadar 2015) | Yes | same page |
| where to share a secret anonymously / share secrets anonymously | Low to Medium | Old articles, Reddit threads | Yes | same page |
| best anonymous confession apps | Low | App Store listings only | Yes | same page |
| anonymous hookup app / best anonymous hookup apps | High (also high ad prices) | Big affiliate dating sites (datingadvice.com, datingnews.com) with pages refreshed monthly | **Hard.** Possible over months, not weeks | `/guides/best-anonymous-hookup-apps` (new) |
| discreet hookup apps | Medium | datingadvice.com | Hard | same page |
| apps like NGL | Medium (guess) | Not checked in depth | Weak fit: NGL is a "send me anonymous questions" link, which Anonixx doesn't do | Skip for now |

**Countries.** Your top countries are Kenya, Saudi Arabia, Germany, Netherlands, Qatar, France, UAE and Côte d'Ivoire.
- The confession pages are safe everywhere. Jodel has a large user base in Saudi Arabia and Europe (arXiv study, 2022), so the confession and Whisper pages suit those countries.
- The hookup page should **not** be pushed in Saudi Arabia, Qatar or the UAE: no ads, no targeted posts, no Arabic version. Google will still index it worldwide (it is a normal, non-explicit dating guide), but don't promote it there.
- France, Germany and the Netherlands are big non-English markets. If these pages work in English, French and German versions are the next step.

## 2. The 3 picks and why

1. **Apps like Whisper** (`apps-like-whisper`). Whisper stopped working in 2025, so people still search for it and need somewhere new. The pages ranking now are weak small blogs, and several get the facts wrong. This is the easiest #1.
2. **Best anonymous confession apps and websites** (`best-anonymous-confession-apps`). One page covers "anonymous confession app", "anonymous confession website" and "where to share a secret anonymously". No strong list ranks for these yet, and it matches exactly what Anonixx does.
3. **Best anonymous hookup apps for adults** (`best-anonymous-hookup-apps`). The most searched and most valuable phrase, but the hardest to win. Worth writing now because it takes months to climb, and it feeds signups straight into Rooms and Link Up. It is written non-explicit and 18+, with no adult sites on the list, so it reads as a dating guide, not an adult site.

Not picked: "apps like NGL" (NGL is a link people put on Instagram to get anonymous questions, and Anonixx doesn't work that way, so the page would promise something we don't have).

**Pushback and open points**
- **The year in the title.** "...in 2026" goes out of date in three weeks, and Google takes weeks to rank a new page. I left the year out of titles and slugs. If you want a year, use 2027 and update it every January.
- **The guide page can't hold links inside paragraphs** (`Web/app/guides/[slug]/page.tsx:60` renders plain text), so these pages can't link to the other apps or to each other. That is fine for "no affiliate links", but adding a "related guides" block would help the three pages support each other.
- **Optional technical add-on:** an `ItemList` in the JSON-LD (`Web/app/guides/[slug]/page.tsx:32-42`) listing the entries in order, plus `dateModified`, so Google knows the list is fresh when you update it. Recommendation only; nothing changed.
- **Grindr** is on the hookup list because it is a real, widely used option for gay, bi, trans and queer people. Being gay is a crime in some of your top countries. The page itself is fine, but this is another reason not to promote the hookup page in the Gulf. Remove Grindr if you'd rather not have it there.

## 3. Guide objects (paste into `GUIDES` in `Web/lib/guides.ts`)

Each one uses the `Guide` type exactly. Lengths: about 900, 1,000 and 1,000 words. Descriptions are under 160 characters.

### 3a. Apps like Whisper

```ts
  {
    slug: "apps-like-whisper",
    title: "Apps like Whisper: where to confess now Whisper is gone",
    description: "Whisper is gone. Here are the apps and sites still running where you can share a secret anonymously, and what each one is actually like.",
    date: "2026-12-11",
    intro: "For years, Whisper was where people typed a secret over a picture and let strangers read it. The app disappeared from the app stores and stopped working in 2025. If you came looking for it, here's where people confess now.",
    sections: [
      {
        h: "What happened to Whisper",
        p: [
          "Whisper launched in 2012 and let people share secrets as text over an image, with no name attached. Over the years it changed owners and was pulled from the App Store and Google Play more than once.",
          "By early 2025 it had stopped working, and Australia's eSafety Commissioner now lists it as no longer operating. There is no official replacement, so be careful with any app that claims to be the new Whisper.",
        ],
      },
      {
        h: "How we picked",
        p: [
          "Every option here was running when we checked in December 2026 and lets you share without your real name. We made Anonixx, so it comes first. The others are described as fairly as we can, from their own descriptions and public reporting, with what each one does best.",
        ],
      },
      {
        h: "1. Anonixx",
        p: [
          "Anonixx is built for the kind of confession Whisper was known for: short, honest, sometimes a little dark, read one after another in a full-screen feed.",
          "You share a drop under a hidden name. A drop can be text, a photo, a video or audio. Other members never see your email or phone number, and drops that include phone numbers or contact details are blocked.",
          "Whisper had private chats. Anonixx has Rooms. If someone wants to talk to the person behind a drop, they Knock. Nothing opens unless the owner Lets them In. Anonixx is for adults only, and anyone can be blocked or reported in one tap.",
          "Best for: confessions about love, desire and the things you can't say out loud, with the option to talk if you both want to.",
        ],
      },
      {
        h: "2. Reddit, with a throwaway account",
        p: [
          "Reddit isn't an anonymous app, but it has large communities built for confessions and getting things off your chest, such as r/confession and r/TrueOffMyChest.",
          "Many people post there from a throwaway: a second account with no link to their main one. Each community has its own rules, and anything you post is public.",
          "Best for: long stories and plenty of replies.",
        ],
      },
      {
        h: "3. Jodel",
        p: [
          "Jodel, made by a company in Berlin, describes itself as an anonymous, hyperlocal community. You read and share posts from people around you rather than from people you follow.",
          "It's rated 18+ on the App Store and is free, with a paid Jodel Plus tier. It has had large communities in parts of Europe and the Gulf.",
          "Best for: what people near you are thinking and talking about.",
        ],
      },
      {
        h: "4. Yik Yak",
        p: [
          "Yik Yak shut down in 2017, came back in 2021 and was bought by the campus app Sidechat in 2023. It shows anonymous posts from people within about five miles of you, and most of its activity is around universities.",
          "It's on iPhone. The Android version was removed from Google Play in 2023.",
          "Best for: local chatter, if it's active where you live.",
        ],
      },
      {
        h: "5. Vent",
        p: [
          "Vent, made by TalkLife Limited, calls itself a social diary for feelings. You choose how you feel, write what's on your mind, and people from around the world can respond.",
          "It leans towards support rather than confessions, and it has a paid tier.",
          "Best for: putting something heavy down and hearing back kindly.",
        ],
      },
      {
        h: "6. PostSecret",
        p: [
          "PostSecret is where it all started. Since 2004, people have written secrets on homemade postcards and mailed them in, and a selection appears on the website every Sunday.",
          "There's no app (it closed in 2012) and no replies. You don't need an account, just a postcard and a stamp.",
          "Best for: one secret, said once, with nothing online tied to you.",
        ],
      },
      {
        h: "Which one should you choose",
        p: [
          "If you want quick, honest confessions and the chance to talk privately if you both want to, try Anonixx. For long stories and lots of replies, Reddit. For what's happening nearby, Jodel or Yik Yak. For support on a hard day, Vent. For a single secret with no account at all, PostSecret.",
        ],
      },
      {
        h: "Staying anonymous anywhere",
        p: [
          "No app can hide you if the details give you away. Leave out your workplace, street, exact dates and nicknames. Keep the feeling and change the facts that don't matter.",
          "If what you're carrying involves anyone's safety, including your own, a confession isn't enough. Talk to someone you trust or a local support line as well.",
        ],
      },
    ],
    cta: { href: "/compose", label: "Share your confession" },
  },
```

### 3b. Best anonymous confession apps and websites

```ts
  {
    slug: "best-anonymous-confession-apps",
    title: "Best anonymous confession apps and websites",
    description: "Where to share a secret anonymously: confession apps and websites still running, who each suits, and how to keep it from leading back to you.",
    date: "2026-12-11",
    intro: "Some secrets need to be said, just not with your name on them. These are the places people go to confess anonymously, from full apps to a website that still takes postcards.",
    sections: [
      {
        h: "How we picked",
        p: [
          "We looked at confession apps and websites that were running in December 2026 and let you share without your real name. We made Anonixx, so it's at the top. What we say about the others comes from their own descriptions and public reporting.",
        ],
      },
      {
        h: "What makes a good place to confess",
        p: [
          "Three things matter most. Nobody can see who you are. Nobody can reach you unless you allow it. And there's a way to block or report anyone who crosses a line.",
          "After that it's about what you want back: silence, kindness, advice, or someone who felt the same.",
        ],
      },
      {
        h: "1. Anonixx",
        p: [
          "Anonixx is an anonymous confession app for adults. You share a drop under a hidden name: a few lines of text, a photo, a video or audio. Your email and phone number are never shown, and drops with phone numbers or contact details are blocked.",
          "Confessions play in a full-screen feed, one after another, and you can read before you sign up. You can delete your drop at any time.",
          "If a confession hits close to home, the reader can Knock on that person's Room. Nothing opens unless the owner Lets them In. Anyone can be blocked or reported in one tap.",
          "Best for: love, desire, regret and the things you can't say out loud, with the option to talk if you both want to.",
        ],
      },
      {
        h: "2. Reddit confession communities",
        p: [
          "Reddit has communities made for this, such as r/confession and r/TrueOffMyChest. Many people use a throwaway account, a second account that isn't linked to their main one.",
          "Posts are public and can travel far, and each community sets its own rules.",
          "Best for: long confessions and lots of replies.",
        ],
      },
      {
        h: "3. PostSecret",
        p: [
          "PostSecret is a website, not an app. Since 2004, people have mailed their secrets on homemade postcards, and a selection is shared online every Sunday.",
          "You can't reply or comment, and you don't need an account.",
          "Best for: saying one thing once, with nothing online linked to you.",
        ],
      },
      {
        h: "4. Jodel",
        p: [
          "Jodel describes itself as an anonymous, hyperlocal community. Instead of following people, you see what others are posting around you.",
          "It's rated 18+ on the App Store and free to use, with a paid Jodel Plus tier.",
          "Best for: confessions that are about where you live, study or work, read by people nearby.",
        ],
      },
      {
        h: "5. Tellonym",
        p: [
          "Tellonym works the other way round. You share your profile link, and people send you anonymous messages called Tells. You choose which ones to answer.",
          "The company sets the minimum age at 17, and it has word filters to stop unwanted messages.",
          "Best for: hearing what people won't say to your face, rather than confessing yourself.",
        ],
      },
      {
        h: "6. NGL",
        p: [
          "NGL is a link you add to your Instagram or other social profile. Anyone who taps it can send you an anonymous message.",
          "After a 2024 settlement with the US Federal Trade Commission, NGL may not be offered to anyone under 18.",
          "Best for: anonymous questions from people who already follow you.",
        ],
      },
      {
        h: "What about Whisper?",
        p: [
          "Whisper was once the best-known confession app. It stopped working in 2025 and is no longer available. If you used it, our guide to apps like Whisper covers where people went next.",
        ],
      },
      {
        h: "App or website?",
        p: [
          "An app is easier for reading every day and getting replies. A website is easier if you don't want anything installed on your phone. Anonixx works in any browser at anonixx.com, so you don't have to choose.",
        ],
      },
      {
        h: "Keep your confession from leading back to you",
        p: [
          "Most confessions are traced through small details, not names. Leave out your workplace, street, exact dates and nicknames. \"My manager\" works as well as the company name.",
          "Don't share a screenshot of your confession on your main accounts, and don't tell friends which one is yours.",
          "If what you're carrying involves anyone's safety, including your own, talk to someone you trust or a local support line as well.",
        ],
      },
    ],
    cta: { href: "/confessions", label: "Read anonymous confessions" },
  },
```

### 3c. Best anonymous hookup apps for adults

```ts
  {
    slug: "best-anonymous-hookup-apps",
    title: "Best anonymous hookup apps for adults",
    description: "Discreet ways for adults to meet without giving their name away: anonymous hookup and dating apps compared on privacy, consent and who each one suits. 18+.",
    date: "2026-12-11",
    intro: "Wanting something casual is normal. Not wanting your name and face on show while you look is normal too. These apps are built for adults who want to meet on their own terms.",
    sections: [
      {
        h: "How we picked",
        p: [
          "Every app here is for adults only (18+), was running when we checked in December 2026, and lets you hold back who you are until you choose to share it. We made Anonixx, so it's first. What we say about the others comes from their own descriptions and public reporting.",
          "We left out sites that charge per person, push explicit content, or don't say who runs them.",
        ],
      },
      {
        h: "What anonymous should mean",
        p: [
          "A hidden name is only the start. A good anonymous app also means nobody can message you until you say yes, your phone number stays private until you're ready, and you can block or report anyone at any time.",
        ],
      },
      {
        h: "1. Anonixx",
        p: [
          "Anonixx starts with what people want, not a photo. Members share drops under hidden names saying what they're after: a date, someone to talk to at night, or something casual.",
          "When a drop catches your eye, you Knock on that person's Room. If they Let you In, a private chat opens for the two of you. If they don't, nothing opens and nobody can reach you privately.",
          "A Link Up costs coins, held when you Knock and kept only if you're let in. If you're declined or don't hear back within 7 days, the coins come back. Two people who Knock on each other link up free.",
          "Your email and phone number are never shown, and phone numbers and contact details are blocked in drops, so nobody gets pushed off the app before they're ready. Every account is 18+, and anyone can be blocked or reported in one tap.",
          "Best for: people who'd rather lead with honesty than a profile picture, and only talk when both say yes.",
        ],
      },
      {
        h: "2. Pure",
        p: [
          "Pure launched in 2012 and is now based in Switzerland. It's built around discretion: when two people connect, the chat runs on a 24-hour timer and disappears unless both agree to keep it. Photos sent in chat can be set to disappear once viewed.",
          "You must be 18 or older. The app is free to download, with paid features.",
          "Best for: people who want conversations that don't stick around.",
        ],
      },
      {
        h: "3. Feeld",
        p: [
          "Feeld is a dating app for people open to new kinds of relationships, for singles and for couples exploring together. Everyone must be 18 or older.",
          "Any member can hide their profile from Discover. Paying Majestic members also get Incognito, where they stay invisible until they like someone, and Private photos that only their connections can see.",
          "Best for: singles and couples who want an open-minded crowd and control over who sees them.",
        ],
      },
      {
        h: "4. Grindr",
        p: [
          "Grindr is a location-based app for gay, bi, trans and queer people. A free Discreet App Icon lets you disguise the app on your phone, and paid Unlimited members can go Incognito, hidden from the grid while still using the app.",
          "Best for: queer people who want to see who's nearby without being on show.",
        ],
      },
      {
        h: "Which one fits you",
        p: [
          "If you want to say what you want first and only talk when both of you say yes, try Anonixx. If you want chats that vanish, Pure. If you're a couple or want an open-minded crowd, Feeld. If you're queer and want to see who's nearby, Grindr.",
        ],
      },
      {
        h: "Stay safe, wherever you meet",
        p: [
          "Keep your full name, workplace and home area to yourself until you trust the person. Chatting inside the app for a while costs you nothing.",
          "Be careful with anyone who pushes to move off the app fast, asks for money or gift cards, or gets angry when you say no. On Anonixx nobody sells anything: a Link Up is a fee to the app, never a payment to a person. If someone asks you to pay them, report them.",
          "If you meet in person, choose somewhere public, tell a friend where you'll be, and arrange your own way there and back.",
        ],
      },
      {
        h: "Consent goes both ways",
        p: [
          "A yes in the chat isn't a yes to everything, and either person can slow down or stop at any point. The best apps are built so nothing happens unless both people choose it.",
        ],
      },
    ],
    cta: { href: "/connections", label: "Explore connections" },
  },
```

## 4. X posts (drafts, not posted)

Brand check: Anonixx spelled correctly, no explicit words, nothing implying anyone young, no city names.

**apps-like-whisper**

1.
```
whisper's gone.
where people confess now:

1. Anonixx
2. Reddit, on a throwaway
3. Jodel
4. Yik Yak
5. Vent
6. PostSecret

https://anonixx.com/guides/apps-like-whisper?utm_source=x&utm_medium=social&utm_campaign=listicle
```

2.
```
miss Whisper?
6 places strangers still tell the truth.

https://anonixx.com/guides/apps-like-whisper?utm_source=x&utm_medium=social&utm_campaign=listicle
```

**best-anonymous-confession-apps**

1.
```
places to say what you can't say out loud:

1. Anonixx
2. Reddit confession threads
3. PostSecret
4. Jodel
5. Tellonym
6. NGL

no names. no faces.
https://anonixx.com/guides/best-anonymous-confession-apps?utm_source=x&utm_medium=social&utm_campaign=listicle
```

2.
```
some secrets need a stranger.
here's where to leave yours.

https://anonixx.com/guides/best-anonymous-confession-apps?utm_source=x&utm_medium=social&utm_campaign=listicle
```

**best-anonymous-hookup-apps** (do not promote to Gulf audiences)

1.
```
meet someone without giving your name away (18+):

1. Anonixx
2. Pure
3. Feeld

https://anonixx.com/guides/best-anonymous-hookup-apps?utm_source=x&utm_medium=social&utm_campaign=listicle
```

2.
```
say what you want first.
show your face later, or never.

3 discreet apps for adults:
https://anonixx.com/guides/best-anonymous-hookup-apps?utm_source=x&utm_medium=social&utm_campaign=listicle
```

## 5. Facts checked, and what could not be checked

**Anonixx** (checked in code): hidden names, email and phone never shown, contact details blocked in drops, Knock / Let them In / Link Up, coin hold and refund rules, mutual Knock links up free, block and report in one tap, 18+ (`Web/app/connections/page.tsx:18-29`, `:84-86`); delete a drop at any time and text/photo/video/audio drops (existing guide `Web/lib/guides.ts:51` and brand guidelines). "Read before you sign up" is based on the app having no login gate and public drop pages in the sitemap (`Web/app/sitemap.ts:45-55`).

**Could not fully verify (please check before publishing):**
- **Whisper's exact shutdown date.** Sources disagree: eSafety says not operating as of January 2025; Wikipedia says permanently discontinued July 2025 (marked "citation needed"). MediaLab never announced it. The page says "stopped working in 2025", which all sources support.
- **Pure's photo and timer details** come from eSafety (summarised via search; the page blocked direct fetch) and Wikipedia. Pure's own site only confirmed 18+. Pricing was not checked, so the page only says "free to download, with paid features".
- **Vent** is not clearly described as anonymous in its store listing, so the page doesn't call it anonymous; it calls it a social diary for feelings. Its paid tier is from the Welsh government's Hwb guide (via search).
- **Jodel** "large communities in parts of Europe and the Gulf" comes from a 2022 study; there is no current country list.
- **Yik Yak** availability by country is not published. Wikipedia lists it as operating on iOS only.
- **Reddit** community sizes were not checked; no numbers are used.
- **Grindr** pricing was not checked; no prices are used.
- No keyword volumes were measured (see section 1).

## 6. Sources

- Ahrefs subscription check: Free plan, 0 API units (tool call, 2026-12-11)
- Whisper: [Wikipedia](https://en.wikipedia.org/wiki/Whisper_(app)), [eSafety guide](https://www.esafety.gov.au/key-topics/esafety-guide/whisper), [change.org petition](https://www.change.org/p/bring-back-whisper-and-launch-a-successor-w2), [TechCrunch on MediaLab](https://techcrunch.com/2019/10/19/medialab-kik-messenger-app-portfolio/amp/)
- Yik Yak: [Wikipedia](https://en.wikipedia.org/wiki/Yik_Yak), [TechCrunch 2023](https://techcrunch.com/2023/04/03/yik-yak-users-are-protesting-the-apps-makeover-after-acquisition-by-sidechat/amp/), [NPR 2021](https://www.npr.org/2021/08/17/1028402237/yik-yak-anonymous-app-free-speech-returns), [Fortune 2017](https://fortune.com/2017/04/29/yik-yak-officially-calls-it-quits/)
- NGL: [TechCrunch](https://techcrunch.com/2024/07/09/ftc-bans-ngl-from-offering-its-anonymous-social-app-to-minors), [NBC News](https://www.nbcnews.com/tech/tech-news/ftc-bans-anonymous-messaging-app-ngl-for-minors-rcna160897), [FTC blog](https://search.ftc.gov/business-guidance/blog/2024/07/anonymous-messaging-app-targeting-teens-read-disturbing-allegations-ftc-los-angeles-da-action)
- Tellonym: [eSafety](https://www.esafety.gov.au/key-issues/esafety-guide/tellonym), [Internet Matters](https://www.internetmatters.org/hub/esafety-news/what-is-the-tellonym-app/), [Common Sense Media](https://www.commonsensemedia.org/app-reviews/tellonym)
- Jodel: [App Store listing](https://apps.apple.com/us/app/id789870026), [arXiv study on Saudi Arabia](https://arxiv.org/pdf/2205.04544)
- Vent: [App Store listing](https://apps.apple.com/pg/app/id780298346?l=en-gb), [Hwb (Welsh Government)](https://hwb.gov.wales/keeping-safe-online/in-the-know/vent)
- PostSecret: [postsecret.com](https://postsecret.com/) (latest posts dated 6 Dec 2026), [Wikipedia](https://en.wikipedia.org/wiki/PostSecret)
- Reddit communities: [r/TrueOffMyChest mirror](https://reddit.sudovanilla.org/r/TrueOffMyChest), [Bored Panda](https://boredpanda.com/peoples-biggest-secrets)
- Pure: [Wikipedia](https://en.wikipedia.org/wiki/Pure_(app)), [eSafety](https://esafety.gov.au/key-topics/esafety-guide/pure), [pure.app](https://pure.app/)
- Feeld: [Feeld FAQ](https://feeld.co/about/faq), [Feeld incognito help](https://feeld.co/ask-feeld/how-to/what-is-incognito-mode)
- Grindr: [Grindr help center](https://help.grindr.com/hc/en-us/articles/1500008656741), [Discreet App Icon press release](https://prnewswire.com/news-releases/grindr-introduces-discreet-app-icon-feature-for-all-users-301008211.html)
- Competitor lists ranking now: [backtofrontshow.com](https://backtofrontshow.com/apps-like-whisper/), [rigorousthemes.com](https://rigorousthemes.com/blog/best-apps-like-whisper-for-anonymous-chatting/), [tms-outsource.com](https://tms-outsource.com/blog/posts/apps-like-whisper/), [AlternativeTo](https://alternativeto.net/software/whisper-sh/), [datingadvice.com](https://www.datingadvice.com/for-men/best-anonymous-hookup-apps), [datingnews.com](https://www.datingnews.com/daters-pulse/best-anonymous-hookup-apps/amp/)
