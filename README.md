# Zilar — MVP.

Know before you buy. Snap a photo or type what you're buying, enter the asking
price, and get an instant fair-price verdict backed by a live web search —
plus a crowdsourced price log that gets smarter with every scan.

## What's in here

- `index.html` / `style.css` / `script.js` — the whole front end, one page.
- `api/scan.js` — serverless function. Takes a photo + asking price + location,
  identifies the item with Gemini, searches the live web with Tavily, then
  has Gemini write the final verdict grounded only in those real results.
- `api/log-price.js` — serverless function. Saves what the user actually paid,
  into Supabase. This is the crowdsourced data loop.
- `supabase-schema.sql` — the one table this needs. Run it once.

No payment integration yet — scans are just counted in the browser
(localStorage), capped at 3 per person, no server-side enforcement. Add
billing later; this is intentionally left out for now.

## Setup

### 1. Get a Gemini API key
Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey), create
a key. Free tier is fine — this app does NOT use Gemini's built-in search
tool (that one requires billing on Gemini 3 models), so a free key works.

### 2. Get a Tavily API key (free, no credit card)
Go to [app.tavily.com](https://app.tavily.com), sign up with email, copy your
key. This gives 1,000 free searches/month with no card required — this is
the primary live price search, not Gemini.

### 3. Get an Exa API key (free, no credit card — used as a fallback)
Go to [dashboard.exa.ai](https://dashboard.exa.ai), sign up, copy your key.
This is only called when Tavily fails or returns nothing — doubles your
effective free search runway and adds redundancy if Tavily has an outage.

### 4. Set up Supabase
Create a project at [supabase.com](https://supabase.com). Then:
- Go to **SQL Editor**, paste the contents of `supabase-schema.sql`, run it.
- Go to **Project Settings → API**, copy your **Project URL** and your
  **service_role key** (not the anon key — this one bypasses row-level
  security, which is fine since only your own serverless function calls it,
  never the browser directly).

### 5. Push this to GitHub
Create a new repo, push this whole folder to it.

### 6. Deploy on Vercel
- Import the repo at [vercel.com/new](https://vercel.com/new).
- Vercel will auto-detect the `/api` folder as serverless functions — no
  build configuration needed, this isn't a framework project.
- Before deploying, go to **Settings → Environment Variables** and add:
  - `GEMINI_API_KEY`
  - `TAVILY_API_KEY`
  - `EXA_API_KEY`
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_KEY`
  (copy the values from `.env.example` as a reference for the names — never
  commit actual keys to the repo)
- Deploy.

### 7. Test it
Open the deployed URL on your phone, take a photo of something, enter a
price, hit "Check the price." If it errors, check Vercel's function logs
(Vercel dashboard → your project → Logs) — almost always a missing or
mistyped env var.

## Known limitations (on purpose, for this MVP)

- Scan limit is enforced client-side only — easy to bypass by clearing
  browser storage. Fine for now; move server-side once you add real billing.
- No PWA install yet (by design — add the manifest once you're on a real
  domain, not the Vercel subdomain, so early installs don't get orphaned).
- Currency list is a short manual set, not exhaustive — add more to the
  `<select>` in `index.html` as needed.
- Manual location entry doesn't geocode to lat/lng — it just stores the
  city/country text you type. Good enough for the Gemini prompt and for
  labeling crowdsourced price rows; add a geocoding API later if you want
  precise radius-based matching on manual entries.
