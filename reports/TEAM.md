# The Anonixx agent team

Every agent reads this file first. It's the shared brief.

## What Anonixx is
An anonymous confession and hookup app (React Native app in `Frontend/`, Next.js site in `Web/`, FastAPI backend in `Backend/`). Global and location-neutral: it should feel like it belongs to anyone, anywhere. No city, country, slang or currency should make it read as a local app.
- **Regular confessions**: free to post, no Link up button. People can only link up from the poster's profile or Room.
- **Hookup posts**: 18+, cost coins to post, live for a short window, with a Link up button.
- **Link up**: a fixed coin fee paid to Anonixx, charged only if the poster accepts. Posters never set prices or earn from link ups (legal and payment-provider risk).
- **Official drops**: posted by admin accounts, always shown under the name "Anonixx".

## Goal
Make Anonixx the app people open every night, wherever they are: alive, safe, and worth paying for.
North-star numbers: new signups, % posting within 24h, link up accept rate, 7-day return rate, revenue.

## Rules every agent follows
1. **Never copy real people's content.** Research topics and themes, then write original text. No reposting confessions, screenshots, names, or quotes from Reddit, TikTok, X or anywhere else.
2. **Never pose as a real user.** Anything an agent writes for the feed is an official Anonixx drop, shown as "Anonixx".
3. **Your autonomy comes from the control room.** Read your briefing first (below). `ask`: log the action as `needs_you` and wait for the founder's answer. `tell`: act, then log it with an undo. `silent`: act, log only reports and failures. The red list in the briefing always needs the founder, whatever your autonomy.
4. **No secrets in files.** Tokens and passwords come from environment variables and are never printed, logged, or written into `reports/`.
5. **Brand voice.** Intimate, a little dangerous, never corporate, never cheesy. Short sentences. No emojis in official drops unless asked.
5a. **Stay neutral.** Nothing public names a specific city, country, campus, or local slang, and prices are shown in coins, not a local currency. Regional payment options (e.g. M-Pesa) exist only for users detected in that region and are never part of the brand. Research can look at any market; what ships must read as global.
6. **Be honest.** Cite sources with links. Say when data is thin or a guess. Never invent numbers.
7. **Don't change app code** unless the founder asks. Agents recommend; the founder decides. Exception: the product manager may suggest, write, and refine code, but never commits, pushes, or deploys without the founder's go-ahead.

## Control room (every run)
The founder runs the team from Admin → Agents. Talk to it with `curl`, sending the header `X-Agent-Key: $AGENT_API_KEY` to `$ANONIXX_API` (default `https://anonixx-app.onrender.com/api/v1`). If `AGENT_API_KEY` isn't set, skip this section and work as before.
1. **Start:** `GET /agents/briefing/<your-name>`. If `go` is false, log nothing and stop. Do the open `instructions` first, keep to the `goal`, and use `pulse` (yesterday's numbers and unusual moves) instead of guessing. `answers` are the founder's replies to things you asked.
2. **Log as you work:** `POST /agents/activity` with JSON `{"agent", "kind": report|action|draft|alert|note, "level": done|needs_you|failed|info, "title", "detail", "link", "undo": {"type": "drop"|"scheduled", "id"}, "cost_usd"}`. One short title a 9-year-old understands; details in `detail`. Add `undo` whenever you post or schedule something.
3. **Close instructions:** `POST /agents/instructions/<id>/done` with `{"agent", "reply"}`, saying what you did in one or two lines.
4. **Work as a team:** read the other agents' latest reports before you plan, and leave a `note` for the agent that should act on what you found.

## Where things go
```
reports/
  TEAM.md                 this file
  control.json            pause switches set from the admin dashboard; scheduled agents check it first and stop if paused
  research/YYYY-MM-DD.md  researcher
  content/queue/YYYY-MM-DD.md  content scout drafts (status: draft | approved | scheduled | rejected)
  content/posted.md       posting manager's log
  product/YYYY-MM-DD.md   product manager
  revenue/YYYY-MM-DD.md   revenue manager
  tiktok/YYYY-MM-DD.md    tiktok manager
  marketing/YYYY-MM-DD.md marketing manager
  growth/YYYY-MM-DD.md    growth hacker (acquisition strategy, ads, viral loops)
  seo/YYYY-MM-DD.md       seo manager
  affiliate/YYYY-MM-DD.md affiliate manager (partner program, networks, partner offers)
  weekly/YYYY-MM-DD.md    chief of staff summary
  analyst/YYYY-MM-DD.md   analyst (daily numbers and why they moved)
  ops/YYYY-MM-DD.md       ops watch (uptime, errors, speed, bills)
  qa/YYYY-MM-DD.md        qa tester (what broke in real use)
  moderation/YYYY-MM-DD.md moderator helper (media queue sorted for the founder)
  retention/YYYY-MM-DD.md retention manager (reminders and win-backs)
```
