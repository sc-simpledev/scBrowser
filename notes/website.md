# The website and the film

`index.html` in the root is the landing page for terra.scspace.app (a scroll reel over the dotted planet from scTerra's intro, which needs WebGL 2); `docs/index.html` is the downloads page at `/downloads`. Deploy `assets/` with them (`scstudios.css`, `FamiljenGrotesk.woff2` and its licence, `icons.svg`, `land.js`, `planet.js`, `shots/*.webp`); a push to `main` isn't known to put it live, so the owner does that. Don't use CSS animations for the intro: they stalled at opacity 0. The Mac walkthrough is drawn from Apple's documentation, not a run on a Mac.

**The look (2026-12-23) is scStudios UI**, light only: a white page, Familjen Grotesk, teal for what to press, the square corner. `assets/scstudios.css`, the font and `icons.svg` are plain copies of the ones in `scstudios-ui/` (a test in `tokens.test.ts` fails if they differ, so copy them over after a change there). The pages set only layout and large type. `assets/planet.js` draws the planet in the page's own colours for the site and the film; where it sits is `WIDE` and `TALL` in `index.html`, and a tall screen gets the words above it rather than beside.

The landing page's scenes are `SCENES` in `index.html` (word, shot, text, alt): World, Sidebar, AI, Briefs, Code, Apps, VPN, Vault since 1.1.2, with `.film` at 1300vh to keep each scene's scroll length. Below the film sits the app-control caution alone (`.care`). The owner had the "New in <version>" list taken off after 1.1.4 so the page needs no change each release; what's new is on GitHub and in the app's What's New. The header bar turns solid (`.bar.solid`) once the film has scrolled away, so text never runs under it. `canonical` and `og:url` point at https://terra.scspace.app/ and /downloads.

**The shots** (`assets/shots/*.webp`, 1920x1200, light, WebP at quality 82, about 60 to 105 KB each) were all retaken on 1.2.0 with `e2e/site-capture.spec.ts`, which is kept this time: its header says how to run it. The person's browser in them (three made-up articles over HTTPS, scTerra AI answered by the mock, a brief, logins, VPN places that really connect to small servers on this computer, a code project with a bug) is `e2e/showcase.ts`, shared with the film.

## The film

`promo/` makes a 29-second film of scTerra from real windows (`promo/README.md` has the steps). The owner asked for it on 2026-12-23; the finished file was sent to them and isn't in the repository. It's cut to 1.2.0 as published, so it shows a citation scrolling to its passage but not the mark, which only works from the next version.
