# Next

## Waiting on the founder

| Item | Why it matters |
| --- | --- |
| Build a new Android APK | Many app changes (picture polls, alerts, tappable Activity, captions) only reach phones after a build |
| Check `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is set on Render (website service) | Website push alerts don't work without it |
| Set `AGENT_API_KEY` on Render (never paste it in chat) | Agents can't use the control room without it |
| Test a picture poll end to end (post, vote, see results) | Not yet tried on a real phone |
| Add `OPENAI_API_KEY` on Render to switch on voice drop subtitles (never paste it in chat) | Subtitles are built but off until the key is set; costs about $0.006 per minute of audio |

## Open questions

- Settings says "We will never show message content", but message push alerts show a preview. Should we hide the preview, or change that line?
- The app still uses Playfair Display on some older screens. Should both web and app move to Fraunces + DM Sans everywhere?
- Lives replays (Agora Cloud Recording) are not built yet.

## Ideas (not started)

Add ideas here with a line on why. When one is started, move it into Features.
