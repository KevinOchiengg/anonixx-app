export type Guide = {
  slug: string;
  title: string;
  description: string;
  date: string;
  draft?: boolean;
  intro: string;
  sections: { h: string; p: string[] }[];
  cta: { href: string; label: string };
  group: "confessing" | "meeting";
};

export const GUIDES: Guide[] = [
  {
    slug: "how-to-confess-anonymously",
    group: "confessing",
    title: "How to confess something anonymously, and keep it anonymous",
    description: "A practical guide to sharing a secret online without it leading back to you: what to leave out, where to post, and what to expect after.",
    date: "2026-12-09",
    intro: "Some things are easier to say to strangers than to anyone who knows you. A confession lets you put the weight down. The hard part is making sure it can't be traced back to you.",
    sections: [
      {
        h: "Decide what you actually want from it",
        p: [
          "Before you write, ask what you need. Some people want to get it out of their head. Some want to know whether anyone else has felt the same. Some want advice. Knowing which one changes how you write it.",
          "If you want replies, end with a question. If you just want it said, you don't owe anyone context.",
        ],
      },
      {
        h: "Strip out the details that identify you",
        p: [
          "Most confessions are traced through small details, not names. A workplace, a street, a date, a unique job title, a nickname, the exact number of years you've been with someone.",
          "Keep the feeling and change the facts that don't matter. \"My manager\" works as well as the company name. \"Last year\" works as well as the date. The story stays true, and you stay hidden.",
        ],
      },
      {
        h: "Use a place built for it",
        p: [
          "Posting from your main social account, even in a group, ties the words to your name. Use a platform where you post under a hidden name and your email or phone number is never shown.",
          "On Anonixx you post a drop under a hidden name you choose. Other members never see who you are, and posts that include phone numbers or contact details are blocked.",
        ],
      },
      {
        h: "Write it the way you'd say it",
        p: [
          "You don't need to sound polished. The confessions people connect with most read like someone talking at 2am: short, honest, a little messy.",
          "Open with the part that's hardest to say. The rest can follow.",
        ],
      },
      {
        h: "Be ready for what comes back",
        p: [
          "Strangers will react. Most replies are kind, some are blunt, a few are unhelpful. You can delete your drop at any time, and you can report or block anyone in one tap.",
          "If what you're carrying involves someone's safety, including your own, a confession isn't enough. Talk to someone you trust or a local support line as well.",
        ],
      },
    ],
    cta: { href: "/compose", label: "Share your confession" },
  },
  {
    slug: "why-people-confess-to-strangers",
    group: "confessing",
    title: "Why people tell strangers what they can't tell anyone else",
    description: "Why anonymous confessions feel easier than talking to friends, and what people get from saying it out loud to someone who doesn't know them.",
    date: "2026-12-09",
    intro: "People have always told secrets to strangers: on trains, in letters never sent, to the person next to them at the bar. Anonymous confession sites are just the newest version of something very old.",
    sections: [
      {
        h: "No history, no consequences",
        p: [
          "A friend knows your past and will be there tomorrow. That's what makes them hard to tell. A stranger has no history with you, and their reaction can't follow you home.",
          "Without that risk, people say the true version instead of the safe version.",
        ],
      },
      {
        h: "Saying it makes it smaller",
        p: [
          "A secret kept in your head tends to grow. Written down, it becomes a few sentences. Many people describe that moment as relief, even before anyone replies.",
        ],
      },
      {
        h: "Finding out you're not the only one",
        p: [
          "The most common reply to a confession is some version of \"same\". Reading that a stranger has felt exactly what you feel is often worth more than any advice.",
          "It's also why people read confessions they never answer. Recognising yourself in someone else's words is part of the draw.",
        ],
      },
      {
        h: "Honesty without performance",
        p: [
          "Most social media rewards the best version of you. Anonymity removes the audience you're trying to impress, which leaves room for doubt, desire, regret and the things people don't put on their main profile.",
        ],
      },
      {
        h: "Where it can go from there",
        p: [
          "Sometimes a confession is the end of it. Sometimes a reader wants to talk to the person behind it. On Anonixx they can ask, and nothing happens unless the person who posted says yes.",
        ],
      },
    ],
    cta: { href: "/confessions", label: "Read anonymous confessions" },
  },
  {
    slug: "meet-new-people-online-safely",
    group: "meeting",
    title: "How to meet new people online safely",
    description: "Simple habits for meeting people online without oversharing: protecting your details, reading the signs, and moving at your own pace.",
    date: "2026-12-09",
    intro: "Meeting people online is normal now. Doing it safely mostly comes down to a few habits: control what you share, take your time, and trust the feeling when something is off.",
    sections: [
      {
        h: "Keep your details until you're ready",
        p: [
          "Your phone number, full name, workplace and home area are the details that let someone find you offline. Keep them to yourself until you've talked enough to trust the person.",
          "Platforms that keep chats in-app make this easier, because you never need to swap numbers just to keep talking.",
        ],
      },
      {
        h: "Let interest be mutual",
        p: [
          "The safest connections start with both people choosing each other. Avoid places where anyone can message you at any time. Look for ones where you decide who gets in.",
          "On Anonixx, someone Knocks on your Room and you choose whether to Let them In. If you don't, nothing opens.",
        ],
      },
      {
        h: "Watch for the common warning signs",
        p: [
          "Be careful with anyone who pushes to move off the platform fast, asks for money or gift cards, refuses to answer simple questions, or gets angry when you say no.",
          "A person who respects you will respect your pace.",
        ],
      },
      {
        h: "If you meet in person",
        p: [
          "Meet somewhere public, tell a friend where you'll be, and arrange your own way there and back. Keep the first meeting short. You can always plan a second one.",
        ],
      },
      {
        h: "Use the tools",
        p: [
          "Block and report exist for a reason. Using them isn't rude; it keeps the space better for everyone. If someone makes you uncomfortable, end the chat. You don't owe an explanation.",
        ],
      },
    ],
    cta: { href: "/connections", label: "Explore connections" },
  },
  {
    slug: "first-message-ideas",
    group: "meeting",
    title: "What to say first: opening messages that actually get replies",
    description: "How to start a conversation with someone new online: why \"hey\" fails, what works instead, and examples you can adapt.",
    date: "2026-12-09",
    intro: "Most first messages fail for the same reason: they give the other person nothing to answer. A good opener is specific, short and easy to reply to.",
    sections: [
      {
        h: "Why \"hey\" doesn't work",
        p: [
          "\"Hey\" puts all the work on the other person. They have to invent the conversation. Most people just don't.",
        ],
      },
      {
        h: "Start with what they shared",
        p: [
          "If someone posted something, reply to that. It shows you actually read it and gives them an easy way in.",
          "Instead of \"hi\", try: \"That line about leaving the party early is so me. What made you go?\"",
        ],
      },
      {
        h: "Ask one question, not five",
        p: [
          "A single open question is easy to answer. A list feels like a form. Pick the one you're most curious about.",
        ],
      },
      {
        h: "Show a little of yourself",
        p: [
          "People reply to people. Add one honest detail about you, so it feels like a conversation and not an interview.",
          "\"I've been awake since 4 and can't sleep either. What keeps you up?\"",
        ],
      },
      {
        h: "Don't take silence personally",
        p: [
          "People are busy, tired or not in the mood. No reply is not a verdict on you. Send your next message to someone else.",
        ],
      },
    ],
    cta: { href: "/connections", label: "Start a conversation" },
  },
  {
    slug: "boundaries-meeting-someone-online",
    group: "meeting",
    title: "Setting boundaries when you meet someone online",
    description: "How to decide your limits before you start talking to someone new, say them clearly, and notice when they aren't respected.",
    date: "2026-12-09",
    intro: "Boundaries aren't walls. They're the rules that let you enjoy meeting someone without feeling pushed. They're easier to keep when you decide them before you need them.",
    sections: [
      {
        h: "Decide your limits early",
        p: [
          "Think about what you're comfortable sharing, how fast you want things to move, and what's off the table. Deciding when you're calm is easier than deciding in the moment.",
        ],
      },
      {
        h: "Say them plainly",
        p: [
          "You don't need to explain or apologise. \"I don't share photos with people I've just met\" or \"I'd rather keep chatting here for now\" is enough.",
        ],
      },
      {
        h: "Notice how they react",
        p: [
          "Someone worth knowing accepts a no the first time. Pushing, guilt-tripping or sulking after you set a limit tells you what you need to know about them.",
        ],
      },
      {
        h: "Consent goes both ways and can change",
        p: [
          "A yes yesterday isn't a yes today. Either person can slow down or stop at any point. Check in, and expect the same from them.",
        ],
      },
      {
        h: "You can always leave",
        p: [
          "Ending a chat, blocking or reporting is always allowed. On Anonixx nobody can message you privately unless you've let them in, and you can block them at any time.",
        ],
      },
    ],
    cta: { href: "/connections", label: "Explore connections" },
  },
  {
    slug: "apps-like-whisper",
    group: "confessing",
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
  {
    slug: "best-anonymous-confession-apps",
    group: "confessing",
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
  {
    slug: "best-anonymous-hookup-apps",
    group: "meeting",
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
        h: "Which one fits you",
        p: [
          "If you want to say what you want first and only talk when both of you say yes, try Anonixx. If you want chats that vanish, Pure. If you're a couple or want an open-minded crowd, Feeld.",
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
];

export const publishedGuides = () => GUIDES.filter((g) => !g.draft);
export const GUIDE_GROUPS = [["confessing", "Confessing"], ["meeting", "Meeting people"]] as const;
/** Minutes to read at about 220 words a minute. */
export const readMinutes = (g: Guide) => {
  const words = [g.intro, ...g.sections.flatMap((x) => [x.h, ...x.p])].join(" ").split(/\s+/).length;
  return Math.max(1, Math.round(words / 220));
};
/** Up to `n` other published guides, newest first, for the "Related guides" box. */
export const relatedGuides = (slug: string, n = 3) =>
  publishedGuides().filter((g) => g.slug !== slug).sort((x, y) => y.date.localeCompare(x.date)).slice(0, n);
export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
