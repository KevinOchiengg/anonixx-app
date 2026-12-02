# Site failover

A Cloudflare Worker that checks the Render site every minute. Three failed checks in a row point
`anonixx.com` and `www` at Vercel; three good checks point them back. Settings live in `wrangler.toml`.

## Setup (once)

1. Cloudflare → anonixx.com → Overview: copy the **Zone ID** into `ZONE_ID` in `wrangler.toml`.
2. Cloudflare → My Profile → API Tokens → Create Token → **Edit zone DNS** template, zone `anonixx.com`.
3. From this folder:
   ```
   npx wrangler login
   npx wrangler secret put CF_API_TOKEN
   npx wrangler secret put STATUS_KEY
   npx wrangler deploy
   ```
4. Check it: `https://anonixx-failover.<your-subdomain>.workers.dev/status?key=<STATUS_KEY>`

Logs: Cloudflare → Workers → anonixx-failover → Logs. Set `AUTO_RETURN = "0"` to stay on Vercel until switched by hand.
