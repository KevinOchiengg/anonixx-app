export type Guide = {
  slug: string;
  title: string;
  description: string;
  date: string;
  draft?: boolean;
  intro: string;
  sections: { h: string; p: string[] }[];
  cta: { href: string; label: string };
};

export const GUIDES: Guide[] = [
  {
    slug: "how-to-confess-anonymously",
    title: "How to confess something anonymously, and keep it anonymous",
    description: "A practical guide to sharing a secret online without it leading back to you: what to leave out, where to post, and what to expect after.",
    date: "2026-12-09",
    draft: true,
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
    title: "Why people tell strangers what they can't tell anyone else",
    description: "Why anonymous confessions feel easier than talking to friends, and what people get from saying it out loud to someone who doesn't know them.",
    date: "2026-12-09",
    draft: true,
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
    title: "How to meet new people online safely",
    description: "Simple habits for meeting people online without oversharing: protecting your details, reading the signs, and moving at your own pace.",
    date: "2026-12-09",
    draft: true,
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
    title: "What to say first: opening messages that actually get replies",
    description: "How to start a conversation with someone new online: why \"hey\" fails, what works instead, and examples you can adapt.",
    date: "2026-12-09",
    draft: true,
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
    title: "Setting boundaries when you meet someone online",
    description: "How to decide your limits before you start talking to someone new, say them clearly, and notice when they aren't respected.",
    date: "2026-12-09",
    draft: true,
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
];

export const publishedGuides = () => GUIDES.filter((g) => !g.draft);
export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
