# product-ad

Makes a 30-second UGC product ad: 3 chained 10-second Google Flow clips (Filipino dialogue), then one vertical MP4 with transitions and music. Agent instructions: `../../agents/product-ad.md`.

## One-time setup
1. List your Google accounts in `config.json` → `accounts` (ids like `acc1`, `acc2`; labels are just for you).
2. For each account, sign in once:
   ```
   node src/cli.mjs login acc1
   ```
   One Chrome (debug port 9300, data in `profiles/acc1`) holds a profile per account: acc1 = Default, acc2 = Profile 2, acc3 = Profile 3. `login` opens that profile's window; sign in to Google there and open Flow. Runs open only the profile they need and close its window afterwards.
3. Music: `music/` has 4 original tracks made by `python src/make_music.py` (no license needed). You can add your own royalty-free tracks there too.

## Per ad
```
node src/cli.mjs init <job> <character.png> <product.png> --product <product-key>
# write jobs/<job>/prompts.json (the agent does this)
node src/cli.mjs prompts <job>
node src/cli.mjs approve <job>
node src/cli.mjs generate <job>
node src/cli.mjs assemble <job>
node src/cli.mjs capcut <job>      # CapCut draft + opens CapCut
```
Other: `status <job>`, `redo <job> <N>`, `credits`, `credits reset <acc>`, `generate <job> --only 1 --dry-run` (everything except clicking Generate). `node src/inspect.mjs <acc> <step>` dumps Flow's controls to `calib/` when selectors need fixing.

## Notes
- Flow is at flow.google.com. Model Omni 1.1 Flash (15 credits for 10s) is marked "Leaving Dec 5"; Omni 1.2 Flash costs 30.
- Clips 2-3 use Frames mode (start frame = previous last frame) unless `chainMode` is `ingredients`.
- One Flow project per product per account (`products.json`), titled after the product. Every ad, clip and redo for that product goes there; images already in the project are picked, not uploaded again.
- Generate only clicks when Flow shows exactly 15 credits for the configured settings.
- New Flow UI (seen 2026-11-22 on acc8, rolled out per account): projects open on "All media" with an agent chat panel and no "Settings trigger" (no 10s / Ingredients / 720p settings). The tool cannot drive it yet: such an account raises `NewUiError`, is marked `newUi` in `accounts.json`, skipped for a day (sidebar shows "skip"), and the clip moves to the next account. `node src/explore.mjs <step> "click:..."` dumps the live controls to `calib/`.
- `profiles/` holds your Google sessions. Do not share or upload that folder.
- Tests: `npm test` (offline: prompt rules + ffmpeg assembly).

## Website (Product Ad Studio)

`npm run web` then open http://localhost:5190 (local only).
- Make an ad: send the product image (+ name, optional character and notes). The ad runs in the background: research and prompts (Claude Code on this PC, `claude -p`), 3 Flow clips with account switching (Chrome works off-screen, config `chromeBackground`), thumbnails, editing, caption, Google Drive upload.
- With "Ask me to approve" on, it stops for the plan, each clip (Approve / Redo with a note) and the thumbnail pick.
- Products: every product with its ads, final video, caption + hashtags (Copy button) and Drive link.
- Progress: `jobs/<job>/web.json` and `web-log.txt`; a restart resumes running ads.
- TikTok: each finished ad has a "TikTok" box (date, time, product name or Showcase Product ID). "Fill TikTok form" fills TikTok Studio in the TikTok Chrome profile (login tiktok): video, caption, 5 hashtags, product link, AI-generated label, schedule. It never clicks Post/Schedule: you click Schedule in the TikTok window, then "I clicked Schedule". Chrome waits for that before any other step. CLI: `tiktok <job> --date YYYY-MM-DD --time HH:MM [--product ...]`, `tiktok-done <job>`.

## Characters (creator-video agent)

Page "Characters" on the website: 10-20 second "follow me" hook videos for a new Instagram / TikTok account, per character. Agent instructions: `../../agents/creator-video.md`.
- New character: photo (yours or an AI one) + name, handle, niche, audience, personality. Claude (`claude -p`, no credits) writes `characters/<id>/character.json` → `profile` (look, outfit, voice), `strategy.md` and `ideas.json` (12 ideas).
- New video: pick an idea or type one, ~10s (1 clip, 15 credits) or ~20s (2 clips, 30 credits). Stages: plan → approve → clip(s) with approval → edit (dead air cut, hook text on screen for 3s, music) → caption. Video jobs are `jobs/<id>-vN`.
- One Flow project per character per account (`character.json` → `projects`). Same credit ledger and account switching as the product ads.
- Posting is by hand (turn on the AI-generated label); tick "Posted on TikTok / Instagram" on the video.
- CLI: `node src/creator.mjs prompts|generate [--only N]|redo <N>|assemble <job>`.
- Test copy of the website that does not resume running ads: `node web/server.mjs --port 5191 --no-resume`.
