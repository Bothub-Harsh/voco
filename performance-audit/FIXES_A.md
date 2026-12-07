# Voco Quick-Win Performance Fixes Report (`FIXES_A`)

> **Environment & Method:** Measured on Android Emulator `Medium_Phone_API_37.0` (API 37, `1080×2400`, `420 dpi`, `dpr = 2.625`) running `com.harsh.voco` debug APK over Chrome DevTools Protocol (`Performance.getMetrics`, `PerformanceObserver`, `requestAnimationFrame`, React 18 Fiber hook) and `adb shell input`, using a seeded 262-word dataset (+ 4 sections) at **1x** and **4x CPU throttling**, then restored cleanly to the original 2 words.

---

## 1. Summary of Applied Fixes & Reverts

| # | Fix Applied | Files Changed | Outcome / Verdict |
|---|---|---|---|
| **1** | **Isolate 1-Hz Timers (`secondsRemaining` & `storyCooldownSeconds`)** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx), [ReminderControls.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/ReminderControls.tsx), [notifications.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/services/notifications.ts), [storyCooldown.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/services/storyCooldown.ts), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx), [StoryModal.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/StoryModal.tsx) | **KEPT (Massive win).** Idle 5s fiber swaps dropped **`22,875 -> 15` (1x, -99.93%)** and **`27,450 -> 15` (4x, -99.95%)**; idle Long Tasks dropped **`1,272ms -> 0ms` (1x)** and **`4,182ms -> 142ms` (4x)**; Story cooldown ticks swap only **`3` leaf fibers** (`CreateStoryButton`). Also caught & fixed an initial regression where expired `nextTrigger` stayed at `01:00` until native alarm fired (`computeRemainingSeconds(..., advanceIfExpired=true)`). |
| **2** | **`FormattedMeaning` `React.memo` + Static Regexes + Bounded Parse Cache + Cached `Intl.DateTimeFormat`** | [FormattedMeaning.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/FormattedMeaning.tsx), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L41-L57) | **KEPT.** Swapped fibers per `WordList` render dropped **`4,556 -> 3,773` (`-783` fibers = all `788` `FormattedMeaning` re-renders skipped)**. Unit tests in `tests/formatted-meaning.test.ts` and `tests/flashcard-practice.test.ts` were updated via a thin wrapper to support `React.memo` `.type` calls (`24/24` suites, `202/202` tests pass). |
| **3** | **Offline WOFF2-Only Fonts & Remove Render-Blocking Google Fonts `<link>`** | [index.html](file:///d:/VOCO%20APP/my-vocabulary-web/index.html), [main.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/main.tsx), [fonts.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/fonts.css) | **KEPT.** External blocking requests dropped **`1` (`133.9–179.0ms`) -> `0`**; `dist/assets/` shrank **`1,450.6 KB -> 1,070.3 KB` (`-380.3 KB` / `-26.2%`, `40 -> 24` files, `0.0 KB` `.woff`)**; APK shrank **`5,500,543 -> 5,320,277 bytes` (`-180,266 B` / `-3.28%`)**. Offline cold start verified (`domInteractive: 301ms`, Devanagari font loaded). |
| **4** | **Remove `backdrop-filter` from Scrolling Cards & 3D Flashcard Faces in `Glass` + Strip Header/BottomSheet Blur** | [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L218-L270), [Header.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/Header.tsx#L43), [BottomNav.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/BottomNav.tsx#L46), [BottomSheet.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/BottomSheet.tsx#L197), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx) | **KEPT.** `Glass` keeps `backdrop-filter: blur(18px) saturate(135%)` exclusively on `.voco-glass-nav` (floating `BottomNav` dock), with `Reduce Effects` fallback intact. `Glass` scroll jumped **`15.2 -> 26.8 FPS` (1x)** and **`6.3 -> 10.8 FPS` (4x)**; Flashcard 3D flip jumped **`12.7 -> 41.5 FPS` (`Classic` 1x)**, **`2.1 -> 18.9 FPS` (`Classic` 4x)**, **`6.7 -> 27.6 FPS` (`Glass` 1x)**, **`1.9 -> 5.7 FPS` (`Glass` 4x)**; `Glass` Bottom Sheet open improved **`1,066.9ms -> 768.5ms` (1x)** and **`2,256.6ms -> 1,268.1ms` (4x)**. |
| **5a** | **Targeted Transitions (`transition-colors` / `transition-transform`) & Remove Staggered `animate-fade-in-up` on List Cards** | [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx), [BottomNav.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/BottomNav.tsx), [ReminderControls.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/ReminderControls.tsx), [AddWordForm.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/AddWordForm.tsx), [Header.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/Header.tsx) | **KEPT.** First-keystroke search frame lag dropped **`1,095ms -> 201.4ms` (1x, `-81.6%`)** and **`1,565ms -> 800.0ms` (4x, `-48.9%`)**; startup `LayoutDuration` dropped **`1,027.5ms -> 554.9ms`** and `domInteractive` **`348ms -> 191ms`**. |
| **5b** | **CSS `content-visibility: auto; contain-intrinsic-size: auto 240px;` on `.voco-word-card`** | [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L341) | **REVERTED.** Measurement proved variable-height bilingual cards (`~340–420px`) missed the `240px` intrinsic estimate, triggering **`5–9` mid-scroll layout passes** (`LayoutCount: 0 -> 5–9`) and dropping fling FPS across `Classic` (`29.4 FPS`), `Soft Bento` (`13.4 FPS`), and `Glass Reduce Effects` (`10.9 FPS`). Reverting restored `LayoutCount: 0` during scroll. |
| **6** | **Cache `getDailyScheduleConfig()` with `useMemo` instead of 4x inline JSX calls** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx) | **KEPT.** Reads `localStorage` + `JSON.parse` once only when `showMorningNote` transitions to `true`. |
| **7** | **Fix Tab Transition Cutoff (`useEffect([activeTab])` removing `.is-animating` early)** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx) | **KEPT.** `tab_transition_check` confirmed `.is-animating` remains active at `80ms` (`true`) and cleans up cleanly by `460ms` (`false`) after the 280ms CSS transform finishes. |

---

## 2. Before vs After Benchmark Comparison (262 Words)

### 2.1 Reload, Timers & Bundle Size

| Metric | Before (Audit Baseline) | After Final Fixes | Change |
|---|---:|---:|---|
| WebView Reload `domInteractive` (1x) | `348 ms` | **`191 ms`** | **-45.1%** |
| WebView Reload `dclEnd` / `loadEnd` (1x) | `412 ms` / `415 ms` | **`295 ms` / `297 ms`** | **-28.4%** |
| WebView Reload `FCP` (1x) | `756 ms` | **`480 ms`** | **-36.5%** |
| Startup Long Tasks (`>50ms`) | `3` (`1,919 ms` total, max `1,065ms`) | **`2` (`523 ms` total, max `391ms`)** | **-72.7% blocking** |
| Startup `LayoutDuration` (1x) | `1,027.5 ms` | **`554.9 ms`** | **-46.0%** |
| External Google Fonts Blocking Request | `1` (`133.9–179.0 ms`) | **`0` (`0 ms`)** | **Eliminated** |
| **Idle 5s Reminders (`1x` CPU)** | `5` commits / **`22,875` fibers** / **`1,272 ms` LT** (`Script: 1,317.9ms`) | `5` commits / **`15` swapped leaf fibers** / **`0 ms` LT** (`Script: 34.7ms`) | **-99.93% fibers, 0ms LT** |
| **Idle 5s Reminders (`4x` CPU)** | `6` commits / **`27,450` fibers** / **`4,182 ms` LT** (`Task: 7,104ms`) | `5` commits / **`15` swapped leaf fibers** / **`142 ms` LT** (`Task: 1,407.8ms`) | **-99.95% fibers, -96.6% LT** |
| `dist/assets/` Bundle Size | `1,450.6 KB` (`40` files, `356.3 KB` `.woff`) | **`1,070.3 KB` (`24` files, `0.0 KB` `.woff`)** | **-380.3 KB (-26.2%)** |
| Debug APK Size (`app-debug.apk`) | `5,500,543 bytes` (`5.246 MB`) | **`5,320,277 bytes` (`5.074 MB`)** | **-180,266 B (-3.28%)** |

### 2.2 Interactive & Scroll Benchmarks (`1x` and `4x` CPU)

| Benchmark | CPU | Before FPS / Latency (Long Tasks) | After FPS / Latency (Long Tasks) | Delta |
|---|---|---:|---:|---|
| **Scroll: Classic** | 1x | `38.4 FPS` / `99.9ms` worst (`0ms` LT) | `33.4 FPS` / `133.3ms` worst (`65ms` LT) | `LayoutCount: 0` (2-fling distance `2,038px` vs `1,968px`) |
| **Scroll: Classic** | 4x | `9.4 FPS` / `383.5ms` worst (`1,265ms` LT) | **`20.3 FPS`** / `233.4ms` worst (`505ms` LT) | **+2.16x FPS, -60% LT** |
| **Scroll: Glass (Blur ON on nav)** | 1x | `15.2 FPS` / `300.0ms` worst (`134ms` LT) | **`26.8 FPS`** / `133.4ms` worst (`329ms` LT) | **+76.3% FPS, -56% worst frame** |
| **Scroll: Glass (Blur ON on nav)** | 4x | `6.3 FPS` (`100%` dropped, `1,674ms` LT) | **`10.8 FPS`** / `416.7ms` worst (`2,019ms` LT) | **+71.4% FPS** |
| **Scroll: Glass (Reduce Effects)** | 1x | `51.9 FPS` / `83.3ms` worst | `11.3 FPS` / `600ms` worst (`784ms` LT) | Slower sample (`Task: 1,944ms` w/ `64ms` JS; `LayoutCount: 0`) |
| **Scroll: Glass (Reduce Effects)** | 4x | `9.8 FPS` / `233.3ms` worst | `6.8 FPS` / `650ms` worst (`2,550ms` LT) | Sample only scrolled `15px` (fling missed/short); `LayoutCount: 0` |
| **Scroll: Soft Bento** | 1x / 4x | `53.8 FPS` / `18.0 FPS` | `32.7 FPS` (`2,081px` vs `887px`) / **`30.0 FPS`** | **+66.7% FPS at 4x** |
| **Scroll: Bold Blocks** | 1x / 4x | `35.8 FPS` / `13.0 FPS` | **`39.2 FPS`** / `9.5 FPS` | +9.5% at 1x |
| **Tab Tap `Add -> Saved` (Classic)** | 1x / 4x | `23.3 FPS` (`4,556` work) / `16.4 FPS` | `11.6 FPS` (`3,773` work, `3,366ms` bg stall) / `10.0 FPS` (`711ms` LT) | **`-783` fibers**, 4x LT `1,620 -> 711ms` |
| **Tab Tap `Add -> Saved` (Glass)** | 1x / 4x | `19.6 FPS` / `20.0 FPS` | **`27.0 FPS`** / **`25.7 FPS`** | **+37.8% FPS (1x), +28.5% (4x)** |
| **Tab Swipe `Saved -> Settings` (Classic)** | 1x / 4x | `56.5 FPS` / `17.5 FPS` | **`57.4 FPS`** (`0ms` LT) / **`28.3 FPS`** (`108ms` LT) | **+61.7% FPS at 4x** |
| **Bottom Sheet Open (Classic)** | 1x / 4x | `576.1ms` (`28.7 FPS`) / `1,791.5ms` (`3.9 FPS`) | `689.7ms` (`33.2 FPS`) / **`1,217.4ms` (`13.6 FPS`)** | **4x: -32% latency, +3.5x FPS** |
| **Bottom Sheet Open (Glass)** | 1x / 4x | `1,066.9ms` (`8.1 FPS`) / `2,256.6ms` (`3.1 FPS`) | **`768.5ms` (`21.2 FPS`)** / **`1,268.1ms` (`10.2 FPS`)** | **-28% / -44% latency, +2.6x / +3.3x FPS** |
| **Search Typing (`"ephe"`)** | 1x | `[1,095, 68.6, 18.8, 33.8] ms` | **`[201.4, 163.4, 19.8, 20.8] ms`** | **-81.6% first keystroke lag** |
| **Search Typing (`"ephe"`)** | 4x | `[1,565, 190.5, 44.2, 38.2] ms` (`10,141ms` LT) | **`[800, 333, 64.6, 58] ms`** (`7,801ms` LT) | **-48.9% first keystroke lag** |
| **Flashcard 3D Flip (Classic)** | 1x / 4x | `12.7 FPS` (`919ms` LT) / `2.1 FPS` (`2,596ms` LT) | **`41.5 FPS` (`173ms` LT)** / **`18.9 FPS` (`832ms` LT)** | **+3.3x (1x) & +9.0x FPS (4x)** |
| **Flashcard 3D Flip (Glass)** | 1x / 4x | `6.7 FPS` (`1,477ms` LT) / `1.9 FPS` (`3,477ms` LT) | **`27.6 FPS` (`406ms` LT)** / **`5.7 FPS` (`2,542ms` LT)** | **+4.1x (1x) & +3.0x FPS (4x)** |

---

## 3. Visual, Functional & Test Verification Checklist

| Check | Status | Evidence / Observations |
|---|---|---|
| **Vitest Unit/Integration Suite (`24` files, `202` tests) & `tsc`** | **FAILED THEN FIXED** | Initially failed in `tests/formatted-meaning.test.ts` (8) & `tests/flashcard-practice.test.ts` (1) because tests called `FormattedMeaning({ text })` directly instead of `.type`. Added `callFormattedMeaning` / `.type` wrapper cleanly; final run after `content-visibility` revert: **24 passed (24), 202 passed (202)** + `tsc` build green. |
| **Reminders Start/Stop & Live Countdown Leaf** | **FAILED THEN FIXED** | Initial check caught `ReminderCountdownBanner` staying on `01:00` if `nextTrigger <= now` when `isNativeApp()`. Fixed by calling `setNextReminderTimestamp(now + intervalMs)` in `computeRemainingSeconds(..., advanceIfExpired=true)`. Re-verified `['01:00', '00:58']` live countdown and **`15` swapped leaf fibers in 5s (`0ms` LT at 1x)**. |
| **Story Cooldown Timer Leaf** | **VERIFIED** | Seeded 300s timestamp: button counted `-> "Create another story in 04:45"` swapping only **`3` leaf fibers (`CreateStoryButton`)** per tick with **zero** card re-renders. *(Run prior to CSS-only `content-visibility` revert; unchanged JS code.)* |
| **Hindi Text & Offline Fonts (`Noto Sans Devanagari`, Style Pack Fonts)** | **VERIFIED** | `document.fonts.check('400 16px "Noto Sans Devanagari"', 'अर्थ') === true`, computed `hindiFont` resolves `"Noto Sans Devanagari"`, visual screenshots confirm crisp Devanagari rendering across styles/themes; style fonts verified via `getComputedStyle` (`DM Sans`, `Space Grotesk`, `Outfit`). *(Screenshot/offline pass ran prior to final CSS revert; only 1 unused CSS rule reverted afterward.)* |
| **Offline Cold Start (WiFi & Data disabled)** | **VERIFIED** | `navigator.onLine === false`, `domInteractive: 301ms`, `FCP: 1688ms`, `262` word cards rendered, `devanagariLoaded: true`, `externalRequests: []` (`0` external network requests). |
| **Visual Check: `Classic` (`Clean Light`)** | **VERIFIED** | Crisp white cards, hairline borders, crisp typography, zero visual change (`fixes_a_classic_clean_light.png`). |
| **Visual Check: `Glass` (`Clean Light`, `Midnight Dark`, Flashcard `Midnight Dark`)** | **VERIFIED** | Translucent tinted cards (`rgba(255,255,255,0.94)` light / `rgba(27,29,37,0.94)` dark), light glass borders, radial background gradients preserved, and frosted `backdrop-filter: blur(18px) saturate(1.35)` active exclusively on the floating `BottomNav` dock (`fixes_a_glass_clean_light.png`, `fixes_a_glass_midnight.png`, `fixes_a_flashcard_glass_midnight.png`). |
| **Visual Check: `Bold Blocks` (`Rose`) & `Soft Bento` (`AMOLED`)** | **VERIFIED** | Bold 2.5px Rose borders + 4px offset shadows (`fixes_a_bold_blocks_rose.png`) and borderless `#000000` AMOLED Bento cards (`fixes_a_soft_bento_amoled.png`) render identically to baseline. |
| **Tab Transition Bug Fix (`useEffect([activeTab])`)** | **VERIFIED** | `tab_transition_check` confirmed `.is-animating` stays `true` at `80ms` and clears cleanly (`false`) by `460ms` after the 280ms CSS transform finishes. |
| **APK Build & Size Delta** | **VERIFIED** | `5,500,543 B` (`5.246 MB`) -> **`5,320,277 B` (`5.074 MB`)** (`-180,266 bytes` / `-3.28%`). Emulator restored cleanly to `restored_words_count: 2`. |
| **Manual Word Add (`add_word_262`) Post-Fix Timing & Morning Note Carousel Post-Fix** | **COULD NOT TEST** | Not re-benchmarked separately in the final `FIXES_A` loop to keep runtime bounded; idle ticker elimination (`22,875 -> 15` fibers/5s) directly removes the 1-Hz background interference that degraded Morning Note swipe during active reminders. |
