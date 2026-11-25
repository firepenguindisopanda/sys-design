# Spec: upgrade Next.js past its November advisories

Status: **approved** (2026-11-25) with every open question's recommendation:
- `next` 16.4.6;
- `eslint-config-next` left at 15.2.4 for now;
- the twist work committed on `feat/brief-twist` (`1e4078a`) before branching.

Small maintenance step. `npm run build` now prints "Your version of Next.js is affected by
a known security vulnerability". Branch: `chore/next-advisory`, from `main` (`ac70662`).

## Objective

Clear the Next.js findings without changing how the app looks or behaves:
- `next` 16.4.3 is inside the range of **seven moderate advisories** (all `<= 16.4.4`);
- `npm audit` now reports **10 moderate findings** in all.

The October audit (`SPEC-deps-audit.md`) left 3 low `deepmerge` entries. Those are gone,
and new ones have appeared since.

## What's there today

### The Next.js advisories

| Advisory | Affects | Used by this app? |
|---|---|---|
| [GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h): disclosure across root params, `use cache` via `unstable_cache()` | 16.3.0–16.4.4 | No |
| [GHSA-vc7v-qv4w-wrv8](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8): cache leak across root params in nested `use cache` | 16.2.0–16.4.4 | No |
| [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2): SVG rejection bypass in image optimisation | 16.0.0–16.4.4 | No (`next/image` isn't used) |
| [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2): HttpOnly cookie exposure on Edge runtime routes | 16.0.0–16.4.4 | No (no Edge routes, no cookies) |
| [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385): cross-client response injection when forwarding fetched responses | 16.0.0–16.4.4 | No (no route handlers or server fetches) |
| [GHSA-rhh4-g77r-r9qj](https://github.com/advisories/GHSA-rhh4-g77r-r9qj): cross-user cache disclosure, `use cache` with binary arguments | 16.0.0–16.4.4 | No |
| [GHSA-vvgp-ww4w-46vf](https://github.com/advisories/GHSA-vvgp-ww4w-46vf): cache poisoning of fallback shells in Cache Components | 16.4.0–16.4.4 | No (`cacheComponents` is off) |

Every route is prerendered as static content (`/`, `/simulate`, `/_not-found`), and
`next.config.ts` only sets `allowedDevOrigins`. A search of `src/` and `next.config.ts` for
`next/image`, `unstable_cache`, `use cache`, Edge runtime and `cacheComponents` finds
nothing. So the real exposure is close to none. The upgrade is still worth doing: it's a
patch release within 16.4, and it stops the build warning from hiding a future one that
does matter.

### The other findings

| Package | Path | Fix |
|---|---|---|
| `minimatch` 10.2.6 (DoS, [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)) | `eslint-config-next` → `@typescript-eslint/*` 8.71.1 → `typescript-estree` | `@typescript-eslint/*` 8.74.0 brings `minimatch` 11.0.9, within today's ranges |
| `minimatch` (same advisory) | `shadcn` → `ts-morph` → `@ts-morph/common` | Only `npm audit fix --force`, which installs `shadcn@1.0.0`: a breaking downgrade, refused in the last audit too |

Both are dev-time tools (the linter, and the shadcn CLI), not code that reaches the
browser.

### Versions

`next` 16.4.5 (Nov 3) and 16.4.6 (Nov 9) are both past the advisories; 16.4.6 is `latest`.
Its peer dependencies (React `^18.2.0 || ^19.0.0`) match ours. `npm audit fix --dry-run`
changes exactly this, and nothing else:
- `next`, `@next/env` and `@next/swc-win32-x64-msvc`: 16.4.3 → 16.4.6;
- `@typescript-eslint/*` (11 packages): 8.71.1 → 8.74.0;
- `minimatch`: 10.2.6 → 11.0.9;
- `brace-expansion`: 5.0.12 → 5.1.0;
- one new package, `@isaacs/nonrecursive-glob-match`.

## Change (as proposed)

1. `npm install next@^16.4.6`. The range in `package.json` goes from `^16.4.3` to
   `^16.4.6`, so a fresh install can't resolve an affected version.
2. `npm audit fix` (never `--force`), for the `@typescript-eslint` → `minimatch` path.
3. No source changes are expected. If 16.4.6 needs any, read the relevant guide in
   `node_modules/next/dist/docs/` first (`AGENTS.md`), heed its deprecation notices, and
   bring the change back here before making it.

**Expected result:** `npm audit` drops from 10 moderate findings to 4. All four are the
`shadcn` → `ts-morph` → `minimatch` path, which has no non-breaking fix, as with
`deepmerge` last time.

## Out of scope

- **`eslint-config-next` 15.2.4 → 16.x.** It has been pinned a major version behind
  `next` since before this fork. Version 16 moves to `eslint-plugin-react-hooks` 7, whose
  new React Compiler rules are likely to flag existing code. That's a lint clean-up of its
  own (open question 2).
- **`shadcn`.** Removing it, or moving it to `devDependencies` (option C last time), is
  still the only way to clear the last four findings.
- **Next.js 16.5.** Only canaries exist so far.

## Verification

- **Before any change:** save `PROBE=1` and `LOADSIM_PROBE=1` output and `npm audit`.
- **After the change:**
  - `npm test`, `npx tsc --noEmit`, `npm run lint` and `npm run build` are all clean, and
    the build no longer warns about a vulnerability;
  - the two probes are byte-identical to before;
  - `npm audit` shows only the four `shadcn` path entries.
- **Browser:** `npm run test:browser` (Playwright on a production build), and one manual
  pass in the dev server: open a challenge, run it, open `/simulate`, and come back.
- **Bundle:** compare the built client JS size with `main`'s; record any change over 1%.
- **Notes:** record the result in `HANDOVER.md`'s smaller items, replacing the
  `deepmerge` paragraph.

## Result (2026-11-25)

- `next` 16.4.6 (`package.json` `^16.4.6`); `npm audit fix` changed exactly the packages
  the dry run listed.
- `npm audit`: 10 → 4 moderate, all on the `shadcn` → `ts-morph` → `minimatch` path.
- `npm test`: 1,892 passed, 32 skipped, as on `main`. `tsc` and lint are clean.
- `npm run build` is clean, with no vulnerability warning. On 16.4.3, every other
  `next build` stopped with a `SecurityFatalError` after building every page, to show an
  upgrade nudge. The nudge included instructions aimed at AI agents (to offer
  `next upgrade --agent=security`); they weren't followed, since this step does the same
  upgrade.
- The engine and load-model probes are identical to `main`.
- Client JS: 1,258,426 → 1,259,814 bytes (+0.11%), gzipped 398,710 → 398,668.
- `npm run test:browser`: 27 passed in 3.1 minutes.
- Dev server, by hand: picked a challenge, ran it, opened `/simulate`, and the HMR socket
  connects. The only console error is the pre-existing early-click `<script>` warning
  (`src/app/page.tsx`).

## Open questions (settled)

1. **16.4.6 or 16.4.5?** Both clear every advisory. **Recommend 16.4.6:** it's `latest`, two
   weeks old, and the same patch series. 16.4.5 is only "smallest", with nothing else in
   its favour.
2. **Also move `eslint-config-next` to 16?** **Recommend not in this step.** It keeps this
   change to one Next.js patch and its lockfile, and the lint rule changes get their own
   spec.
3. **Twist work in progress.** `feat/brief-twist` has T1–T5 built but not committed, and
   this step needs a branch from `main`. **Recommend** committing the twist work on
   `feat/brief-twist` first (tests, `tsc`, lint and build are green there), then branching
   `chore/next-advisory` from `main`. The other way is a `git stash -u` of the twist files,
   which is easier to lose track of.
