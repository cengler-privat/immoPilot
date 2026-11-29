# ImmoPilot Cloudflare Worker (`immopilot-api`)

Zentraler, kostenloser API-Proxy für Gemini KI (ohne `GEMINI_API_KEY` im Browser/Repo) sowie CORS-stabiles Google-Apps-Script-Relay.

## Deployment in 3 Minuten

1. **Wrangler installieren & anmelden:**
   ```bash
   npm install -g wrangler
   wrangler login
   ```
2. **In den `worker/`-Ordner wechseln & Secrets setzen:**
   ```bash
   cd worker
   wrangler secret put GEMINI_API_KEY
   # -> Deinen Google AI Studio Gemini API Key einfügen

   wrangler secret put APP_ACCESS_TOKENS
   # -> Kommaseparierte Zugangscodes für dich & Freunde, z.B.:
   #    christoph-2026-secret,freund1-code,freund2-code
   ```
3. **Deployen:**
   ```bash
   wrangler deploy
   ```
4. **In ImmoPilot eintragen:**
   - Öffne ImmoPilot → **Einstellungen & Keys**
   - **Worker-URL:** `https://immopilot-api.<dein-subdomain>.workers.dev` (oder deine Custom Domain `https://immopilot-api.englers.win`)
   - **Zugangs-Token:** einen der Codes aus `APP_ACCESS_TOKENS`
   - Fertig! Der Browser braucht keinen eigenen `GEMINI_API_KEY` mehr.
