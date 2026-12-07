# Voco App — Read-Only Performance Audit Report

> **Audit Scope & Methodology:** Strictly read-only static code inspection + live runtime profiling on the Android Emulator (`Medium_Phone_API_37.0`, API 37, `1080×2400`, `420 dpi`, `dpr = 2.625`) running the debug Capacitor APK (`com.harsh.voco`, Android WebView via Chrome DevTools Protocol + React DevTools fiber hook + `adb shell dumpsys meminfo`). Benchmarks were collected at **1x CPU** and **4x CPU throttling** (`Emulation.setCPUThrottlingRate`) with a temporarily seeded realistic bilingual dataset of **262 words + 4 custom sections (~350 memberships)**, then restored cleanly back to the original 2 words (`words === 2`). Zero app files were modified.

---

## Executive Summary

Voco feels sluggish and unresponsive on Android primarily for **two compounding architectural reasons** amplified by recent visual additions:

1. **Root-level React re-render amplification against an unvirtualized 16,687-node DOM:**  
   All 3 tabs remain mounted simultaneously, `WordList` renders every word card synchronously (`16,393` DOM nodes for `262` words, `54` nodes/card), nothing in `App` or `WordList` uses `React.memo`, and **a 1-second reminder countdown timer (`secondsRemaining`) lives in `App.tsx`**. Every active second forces a full-tree re-render across **`4,575` fibers (`~788` `FormattedMeaning` regex parses)**, blocking the WebView main thread for **`254ms/sec` at 1x CPU (`~83%` CPU saturation at 4x CPU)** even when the user isn't touching the screen. Switching tabs (`4,556` fibers), opening a bottom sheet inside `WordList` (`4,553` fibers), typing in search (`1,095ms` first keystroke lag; **`10.14s` total blocking time for 4 chars at 4x CPU**), and adding a word (`3,074ms` max long task at 4x CPU) all inherit this same multi-thousand-fiber blast radius.
2. **Expensive GPU/Compositor effects (`backdrop-filter: blur(18px)`) & unoptimized asset loading:**  
   In the `Glass` Style Pack, every single `.bg-voco-card` (all 262 scrollable cards) and both sides of the 3D-flipping flashcard apply `backdrop-filter: blur(18px) saturate(135%)`. On Android WebView scrolling drops to **`15.2 FPS` at 1x CPU (`6.3 FPS` / 100% dropped frames at 4x CPU)**; disabling blur via `Reduce Effects` restores scroll to **`51.9 FPS` (+3.4x)** immediately. Meanwhile, `index.html` still loads a render-blocking external Google Fonts stylesheet (`133.9–179.0ms`), `dist/assets/` bundles **40 files (`1,450.6 KB`)** into one `564.8 KB` JS chunk with zero `React.lazy`, and every CRUD action serializes the full pool (`181 KB` JSON at 262 words) synchronously over the Capacitor JS-Android bridge.

---

## Part 1 — Ranked Top 15 Performance Problems

| Rank | What the Problem Is | Where (`file:line`) | Measured Impact | Fix Difficulty | Expected Improvement |
|---:|---|---|---|---|---|
| **1** | **Unvirtualized `WordList` renders every word card at once (`54` DOM nodes/card) inside always-mounted `.slide-panel`** | [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L830-L878), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L1600-L1686) | **16,687 total DOM nodes** (`16,393` in Saved Words alone for 262 words); search typing 1st char lags **`1,095ms` (1x) / `1,565ms` (4x)** with **`10,141ms` blocking across 4 chars (4x)**; reload triggers **`1,027.5ms` layout** & **`1,065ms` max long task** | **Medium / Hard** (windowing/pagination or `content-visibility`) | **70–90% fewer DOM nodes**, search/startup/scroll blocking cut by **5–10x** |
| **2** | **1-second reminder countdown (`secondsRemaining`) & `storyCooldownSeconds` live in root `App` state** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L181), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L204), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L621-L635), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L940-L945) | Re-renders entire `App` + `WordList` + 262 cards **every 1,000ms while idle**: **`4,575` fibers/sec (`22,875`/5s)**, **`1,272ms` long tasks/5s (1x)** & **`4,182ms`/5s (~83% CPU burn at 4x)**; degrades Morning Note swipe to **5.5 FPS (1x)** | **Easy** (`< 1h`) | Eliminates **~100% of idle CPU burn & GC churn** while reminders run |
| **3** | **Full-tree / full-list re-renders on tab switches, bottom sheets, & inline callbacks (zero `React.memo`)** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L1654-L1724), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L73-L101), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L851-L857) | Tap `Saved Words` swaps **`4,556` fibers** (`233ms` worst frame 1x, **`1,415ms` long task 4x**); opening `WordList` sheet swaps **`4,553` fibers** (**`576ms` tap-to-DOM 1x / `1,791ms` 4x**); add word triggers **`3,074ms` max long task (4x)** | **Easy / Medium** | Tab switches & sheet opens drop from **300–1,800ms -> < 50ms** |
| **4** | **Per-card & 3D-card `backdrop-filter: blur(18px) saturate(135%)` in `Glass` + sticky `Header` `backdrop-blur-md`** | [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L218-L225), [Header.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/Header.tsx#L43), [BottomSheet.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/BottomSheet.tsx#L197) | `Glass` blur drops 262-word scroll from **`51.9 FPS` -> `15.2 FPS` (1x)** and **`6.3 FPS` (4x, 100% dropped)**; BottomSheet open slows **`576ms -> 1,067ms` (1x)**; Flashcard 3D flip drops **`12.7 -> 6.7 FPS`** | **Easy** (`< 1h`) | **+3.4x scroll FPS in Glass**, halves Glass sheet/flip frame drops |
| **5** | **Unmemoized `FormattedMeaning` regex/Markdown parser (`788` calls/render) + inline `toLocaleDateString()` (`262` calls/render)** | [FormattedMeaning.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/FormattedMeaning.tsx#L13-L100), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L839-L842), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L1045-L1056) | Every `WordList` render executes `788` `FormattedMeaning` regex parses (`4` regexes each) + `262` ICU locale date formatters synchronously inside `.map()` | **Easy** (`< 1h`) | Cuts JS time per `WordList` render by **~40–60%** |
| **6** | **3D Flashcard flip (`rotateY`) & staggered `animate-fade-in-up` (`300ms`) composited over full background DOM** | [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L335-L348), [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L435-L470), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L867-L877), [PracticeFlashcardScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/PracticeFlashcardScreen.tsx#L688-L705) | Flashcard 3D flip measures only **`12.7 FPS` / `500ms` worst (1x)** & **`2.1 FPS` / `1,650ms` worst (4x)** even in `Classic`; `animate-fade-in-up` triggers `262` simultaneous transform/opacity layers on list filter/mount | **Easy / Medium** | Smooth **45–60 FPS** flashcard flip & lower mount/filter layout cost |
| **7** | **Startup cascade: `9` full React commits + premature/duplicate IDB/native calls + focus/visibility full reloads** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L226-L275), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L730-L886) | Cold reload triggers **`9` React commits** & **`3` Long Tasks (`300ms`, `1,065ms`, `554ms` = `1,919ms` blocking)**; `refreshSectionsData()` runs `6` concurrent IDB/native reads before `initializeStorage()` finishes; `focus` & `visibilitychange` reload all words/sections/strict state every time | **Medium** | Cuts startup commits (`9 -> 2–3`) & eliminates foreground resume jank |
| **8** | **Single `564.8 KB` JS bundle with zero code splitting & eager imports of all screens/modals** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L76-L87), [vite.config.ts](file:///d:/VOCO%20APP/my-vocabulary-web/vite.config.ts#L5-L20) | `index-DVoRbu2G.js` = **`564.8 KB`** (`99%` of total JS) parsed eagerly on boot including `QuizScreen`, `FlashcardScreen`, `StoryModal`, `MorningNoteScreen`, `PracticeFlashcardScreen`, and `SettingsTab` subpages | **Easy / Medium** | **30–45% smaller initial JS**, faster `domInteractive` & `FCP` |
| **9** | **Render-blocking external Google Fonts `<link>` in `index.html`** | [index.html](file:///d:/VOCO%20APP/my-vocabulary-web/index.html#L10-L12) | Marked **`renderBlockingStatus: "blocking"`** (`133.9–179.0ms` delay even on fast WiFi; network stall/fallback timeout risk offline or on slow 3G) | **Easy** (`< 1h`) | Saves **130–180ms+ blocking RTT** at initial WebView paint |
| **10** | **826.8 KB of pre-bundled CSS fonts (`36` files) including `356.3 KB` redundant legacy `.woff` files** | [main.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/main.tsx#L3-L7), [fonts.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/fonts.css#L1-L102) | Total built assets = **`1,450.6 KB` (`40` files)**: `569.3 KB` JS + `54.5 KB` CSS + `470.5 KB` WOFF2 + **`356.3 KB` redundant WOFF**; `@fontsource/noto-sans-devanagari` eagerly registers 4 weights across Latin + Devanagari + Latin-ext | **Easy** (`< 1h`) | Cuts bundle weight by **>350 KB immediately**; lazy font loading per active style |
| **11** | **`Practice (MCQ)` launch multi-commit storm & `181 KB` full-pool JSON bridge sync on every CRUD** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L287-L313), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L384-L496), [notifications.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/services/notifications.ts#L752-L777), [VocoAlarmScheduler.java](file:///d:/VOCO%20APP/my-vocabulary-web/android/app/src/main/java/com/harsh/voco/VocoAlarmScheduler.java#L1317-L1400) | Practice MCQ launch fires **`5–6` commits (`22,920–27,484` fibers)**: **`478ms` 1x / `2,110ms` 4x** (`7,570ms` long tasks!); every add/edit/delete/section change serializes **`181,009 bytes`** (at 262 words) across WebView->Java (`updateWordsAndPruneQueue` re-parses `JSONArray` & rewrites `SharedPreferences`) | **Medium** | Faster CRUD & quiz opens; removes **O(N) bridge spikes** as words grow to 1,000+ |
| **12** | **`MorningNoteScreen` swipe drags via React state (`setDragOffsetPx`) + inline `getDailyScheduleConfig()` (`localStorage.parse` x4/render)** | [MorningNoteScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/MorningNoteScreen.tsx#L71-L72), [MorningNoteScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/MorningNoteScreen.tsx#L548-L600), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L1824-L1830) | Swiping 3 slides drops to **`5.5 FPS` (`500ms` worst, 1x)** / **`2.4 FPS` (`1,150ms` worst, 4x)** with `15` commits (`69,271` total work under active ticker); `localStorage` JSON parsed `4x` per render while open | **Easy / Medium** | Smooth **50–60 FPS** Morning Note swipe (matching `App` swipe's direct-DOM pattern) |
| **13** | **Redundant full-table IndexedDB `getAll()` scans (`words`, `word_sections`) + 2.5s `SettingsTab` native polling** | [indexedDb.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/db/indexedDb.ts#L128-L132), [indexedDb.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/db/indexedDb.ts#L714-L777), [indexedDb.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/db/indexedDb.ts#L907-L928), [SettingsTab.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/SettingsTab.tsx#L176-L194) | Every CRUD calls `refreshWords()` (`db.getAll('words')`) + `refreshSectionsData()` (`db.getAll('words')` + `2× db.getAll('word_sections')` + `getReminderWordPool()` = **`3×` full `words` scans & `3×` `word_sections` scans**); `SettingsTab` polls native `getStrictState()` every `2.5s` when Reminders subpage + Strict Mode are open | **Medium** | Derives counts/mapping from already-loaded in-memory `words`/`memberships`, **3x fewer IDB reads** |
| **14** | **280ms CSS tab transition killed mid-flight by `useEffect([activeTab])` + pervasive `transition-all`** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L1442-L1485), [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L370-L380), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L867) | `navigateToTab()` sets `.is-animating` (`0.28s`) and calls `setActiveTab()`; `useEffect([activeTab])` removes `.is-animating` unless cleanup falls back to 300ms, causing abrupt snap; `50+` `transition-all` declarations force multi-property style comparisons across hundreds of nodes | **Easy** (`< 1h`) | Eliminates tab-switch snap/stutter & shrinks `RecalcStyleDuration` |
| **15** | **Missing CSS `content-visibility: auto` / `contain` on cards & inactive panels + passive React `onTouchMove`** | [index.css](file:///d:/VOCO%20APP/my-vocabulary-web/src/index.css#L382-L392), [WordList.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/WordList.tsx#L851-L877), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx#L1511-L1531) | Off-screen word cards still compute full layout (`1,027ms` boot layout, **`2,777ms` layout on search typing 4x**); React `onTouchMove` `e.preventDefault()` (`App.tsx:1531`) runs on a passive synthetic listener in React 18 | **Easy** (`< 1h`) | Faster initial/filter layout; diagonal swipe stops accidentally scrolling vertically |

---

## Part 2 — Runtime Measurements (Android Emulator `Medium_Phone_API_37.0`)

All interactive tests ran on the real `com.harsh.voco` WebView (`1080×2400`, `dpr = 2.625`) driven via `adb shell input` taps/swipes and instrumented via Chrome DevTools Protocol (`Performance.getMetrics`, `PerformanceObserver`, `requestAnimationFrame`, and React 18 `__REACT_DEVTOOLS_GLOBAL_HOOK__`).

### 2.1 Cold Launch, Reload & DOM Footprint

| Metric | 2 Words (Baseline) | 262 Words + 4 Sections (`Classic`) | Notes / Source |
|---|---:|---:|---|
| Android `am start -S -W TotalTime` | **4,024 ms** (`WaitTime: 4,042ms`) | **3,398 ms** (`WaitTime: 3,403ms`) | Cold Android process + WebView init (`am start -S -W`; 1st cold start warmer OS/ART cache on 2nd launch) |
| WebView Reload `domInteractive` / `dclEnd` | `355 ms` / `432 ms` | `348 ms` / `412 ms` | Local `https://localhost/` asset serve |
| WebView Reload `FCP` / `LCP` | `776 ms` / `776 ms` | `756 ms` / `756 ms` | Add Words tab is initial view; Google Fonts CSS blocked **`133.9–179.0ms`** |
| Startup React Root Commits (`0–3.5s`) | **9 commits** | **9 commits** (2x **`4,555–4,556` work fibers**) | Mount -> permissions/status -> IDB -> sections -> backend status |
| Startup Main-Thread Long Tasks (`>50ms`) | `1` task (**`52 ms`**) | **`3` tasks (`300ms`, `1,065ms`, `554ms` = `1,919 ms`)** | `LayoutDuration: 1,027.5ms`, `RecalcStyleDuration: 372.4ms`, `TaskDuration: 3,184.8ms` |
| Live DOM Elements (`document.querySelectorAll('*')`) | `444` nodes | **`16,687` nodes** (`123` Add / **`16,393` Saved** / `100` Settings) | **`54` DOM nodes per word card**; Blink `Nodes` metric: `23,183` (grows to `68k+` pre-GC) |
| `getAllWords()` IDB read + `updateWords` JSON size | — | **`18.0 ms`** read / **`181,009 bytes`** JSON | Sent to `VocoNotificationPlugin.updateWords` on startup & every CRUD |

### 2.2 Idle 1-Hz Reminder Countdown Blast (`Add Words` tab, Reminders Active, 5s Window)

| Scenario | CPU | React Commits (5s) | `PerformedWork` Fibers (5s) | Long Tasks (`>50ms`) | `ScriptDuration` / `TaskDuration` | Main Cause |
|---|---|---:|---:|---|---|---|
| Idle w/ `Next reminder in mm:ss` ticking | **1x** | **5** (`1/sec`) | **`22,875`** (`4,575`/tick; `788` `FormattedMeaning`) | **5** tasks (**`1,272 ms`** total) | `1,317.9 ms` / `2,948.3 ms` | `App.tsx:204,945` `setSecondsRemaining` re-renders entire `WordList` every 1s |
| Idle w/ `Next reminder in mm:ss` ticking | **4x** | **6** (`~1/sec`) | **`27,450`** (`4,575`/tick) | **14** tasks (**`4,182 ms`** = ~83% blocked!) | `3,962.7 ms` / `7,104.0 ms` | Main thread nearly saturated while completely idle |

### 2.3 Style Pack Comparison — Saved Words Fling Scroll (262 Words)

Measured over 2 consecutive `adb shell input swipe` vertical flings (`~2.1–2.35s` window):

| Style Pack / Blur Setting | CPU | Avg FPS | Avg Frame | Worst Frame | `% Slow Frames (>18ms / >34ms)` | Long Tasks (`>50ms`) | Notes |
|---|---|---:|---:|---:|---|---|---|
| `Soft Bento` (`shadow-card`, `28px` radius, no blur) | **1x** | **53.8 FPS** | `18.6 ms` | `66.7 ms` | `8.8%` / `1.8%` | `0` (`0 ms`) | Cleanest 1x scroll (scrolled `0 -> 887px`) |
| `Glass` + **Reduce Effects ON** (`backdrop-filter: none`) | **1x** | **51.9 FPS** | `19.3 ms` | `83.3 ms` | `7.3%` / `4.6%` | `0` (`0 ms`) | **+3.4x faster** than `Glass` blur ON |
| `Classic` (`Header` still has `backdrop-blur-md`) | **1x** | **38.4 FPS** | `26.1 ms` | `99.9 ms` | `29.5%` / `14.1%` | `0` (`0 ms`) | Scrolled `0 -> 1,968px`; drops frames during fling |
| `Bold Blocks` (`2.5px` border + `4px 4px 0` hard shadow) | **1x** | **35.8 FPS** | `27.9 ms` | `83.3 ms` | `32.5%` / `22.1%` | `1` (`50 ms`) | Scrolled `0 -> 1,888px`; heavier border/shadow raster |
| **`Glass` (Blur ON: `blur(18px) saturate(135%)`)** | **1x** | **15.2 FPS** | `65.6 ms` | **`300.0 ms`** | **`78.1%` / `50.0%`** | `2` (`134 ms`) | Unusable stutter (`4,554px` fling) |
| `Soft Bento` | **4x** | **18.0 FPS** | `55.6 ms` | `166.7 ms` | `66.7%` / `41.0%` | `11` (`845 ms`) | Low-end phone simulation |
| `Bold Blocks` | **4x** | **13.0 FPS** | `76.8 ms` | `200.0 ms` | `96.4%` / `67.9%` | `13` (`973 ms`) | — |
| `Glass` + Reduce Effects ON | **4x** | **9.8 FPS** | `101.6 ms` | `233.3 ms` | `95.2%` / `90.5%` | `16` (`1,226 ms`) | Fast scroll `0 -> 4,518px` |
| `Classic` | **4x** | **9.4 FPS** | `106.3 ms` | **`383.5 ms`** | `95.2%` / `66.7%` | `7` (`1,265 ms`) | — |
| **`Glass` (Blur ON)** | **4x** | **6.3 FPS** | `159.5 ms` | **`283.4 ms`** | **`100%` / `100%`** | **`17` (`1,674 ms`)** | Every single frame dropped (`14/14` >50ms) |

### 2.4 Tap, Swipe, Sheet, Search & Practice Interactive Latency (262 Words)

| Interaction | Style | CPU | Latency / First Frame | Window FPS / Worst Frame | React Commits / `Work` Fibers | Long Tasks (`>50ms`) |
|---|---|---:|---|---|---:|---|
| **Tap BottomNav (`Add -> Saved`)** | `Classic` | **1x** | Next commit `~233ms` | `23.3 FPS` / `233.2ms` | `1` / **`4,556`** | `2` (`294 ms`, max `240ms`) |
| **Tap BottomNav (`Add -> Saved`)** | `Classic` | **4x** | Next commit `>1.4s` | `16.4 FPS` / `116.7ms` (3 frames) | `1` / **`4,556`** | `3` (`1,620 ms`, max **`1,415ms`**) |
| **Tap BottomNav (`Add -> Saved`)** | `Glass (blur)` | **1x** | — | `19.6 FPS` / `299.9ms` | `1` / **`4,556`** | `1` (`117 ms`) |
| **Tap BottomNav (`Add -> Saved`)** | `Glass (no blur)` | **1x** | — | `29.5 FPS` / `166.7ms` | `1` / **`4,556`** | `1` (`154 ms`) |
| **Swipe Tab (`Saved -> Settings`)** | `Classic` | **1x** | Direct DOM transform | **56.5 FPS** / `33.4ms` | `0` during window | `0` (`0 ms`) |
| **Swipe Tab (`Saved -> Settings`)** | `Classic` | **4x** | Direct DOM transform | `17.5 FPS` / `183.3ms` | `0` during window | `4` (`236 ms`) |
| **Swipe Tab (`Saved -> Settings`)** | `Glass (blur)` | **1x** | Direct DOM transform | **41.1 FPS** / `50.1ms` | `0` during window | `0` (`0 ms`) |
| **Search Typing (`"ephe"`, 4 chars)** | `Classic` | **1x** | **`[1,095, 68.6, 18.8, 33.8] ms`** | `11.0 FPS` / **`1,016.7ms`** | `5` / `9,608` | `6` (`1,848 ms`, max **`1,011ms`**) |
| **Search Typing (`"ephe"`, 4 chars)** | `Classic` | **4x** | **`[1,565, 190.5, 44.2, 38.2] ms`** | `0.8 FPS` / **`6,883.3ms`** | `5` / `9,608` | `10` (**`10,141 ms`**, max `5,861ms`) |
| **Bottom Sheet Open (Word Manage)** | `Classic` | **1x** | **`576.1 ms`** tap-to-DOM | `28.7 FPS` / `316.7ms` | `1` / **`4,553`** | `1` (`316 ms`) |
| **Bottom Sheet Open (Word Manage)** | `Classic` | **4x** | **`1,791.5 ms`** tap-to-DOM | `3.9 FPS` / **`1,366.7ms`** | `1` / **`4,553`** | `10` (`2,052 ms`, max `990ms`) |
| **Bottom Sheet Open (Word Manage)** | `Glass (blur)` | **1x** | **`1,066.9 ms`** tap-to-DOM | `8.1 FPS` / **`516.7ms`** | `1` / **`4,553`** | `4` (`12,565 ms` total queued) |
| **Bottom Sheet Open (Word Manage)** | `Glass (blur)` | **4x** | **`2,256.6 ms`** tap-to-DOM | `3.1 FPS` / **`1,116.7ms`** | `1` / **`4,553`** | `9` (`1,840 ms`, max `856ms`) |
| **Start Reminders (`Start` -> Sheet)** | `Classic` | **1x** | **`284.6 ms`** next frame | — | `2` commits | `Script: 304ms` / `Task: 580ms` |
| **Manual Add Word (with 262 words)** | `Classic` | **1x** | — | `7.3 FPS` / `533.3ms` | `2` / `9,106` | `7` (`1,027 ms`, max **`524ms`**) |
| **Manual Add Word (with 262 words)** | `Classic` | **4x** | — | `0.7 FPS` / **`3,716.7ms`** | `3` / `13,695` | `6` (**`4,107 ms`**, max **`3,074ms`**) |
| **Practice MCQ Launch (262 words)** | `Classic` | **1x** | **`478.4 ms`** next frame | — | `5` / `22,920` | `8` (`1,917 ms`, `Layout: 2,134ms`) |
| **Practice MCQ Launch (262 words)** | `Classic` | **4x** | **`2,110.4 ms`** next frame | — | `6` / `27,484` | `14` (**`7,570 ms`**) |
| **Flashcard 3D Flip (4 taps)** | `Classic` | **1x** | — | **12.7 FPS** / `500.0ms` | *only local flip fibers swap* (`10` on 2-word probe) | `9` (`919 ms`, max `388ms`) |
| **Flashcard 3D Flip (4 taps)** | `Classic` | **4x** | — | **2.1 FPS** / **`1,650.0ms`** | *local flip* | `9` (`2,596 ms`, max **`1,145ms`**) |
| **Flashcard 3D Flip (4 taps)** | `Glass (blur)` | **1x** | — | **6.7 FPS** / `433.3ms` | *local flip* | `13` (`1,477 ms`, max `399ms`) |
| **Flashcard 3D Flip (4 taps)** | `Glass (blur)` | **4x** | — | **1.9 FPS** / **`1,333.4ms`** | *local flip* | `10` (`3,477 ms`, max `1,024ms`) |
| **Morning Note Carousel (3 swipes, 6 WebPs)** | `Classic` | **1x** | — | **5.5 FPS** / `500.0ms` | `15` commits (with 1Hz ticker active) | `Task: 3,289ms` / `Script: 1,329ms` |
| **Morning Note Carousel (3 swipes, 6 WebPs)** | `Classic` | **4x** | — | **2.4 FPS** / **`1,150.1ms`** | `7` commits (with 1Hz ticker active) | `Task: 4,891ms` / `Script: 1,378ms` |

> **Fiber Hook Verification Note:** An alternating-fiber identity probe on the clean 2-word build confirmed that **tab clicks (`128/128` swapped fibers)** and `App`-level state updates (`secondsRemaining`, `refreshWords`, `practiceAll`) re-render the **entire unmemoized tree (`WordList` + all cards)**, and `WordList` bottom-sheet state re-renders **`WordList` + all cards (`51/128` on 2 words; `~4,553` at 262 words)**. By contrast, **`PracticeFlashcardScreen` flip only re-rendered `10` local fibers** — proving that its `12.7 FPS` (Classic) / `6.7 FPS` (Glass) stutter is GPU/compositor 3D layer & `backdrop-filter` cost over a 16k-node background, not React work.

### 2.5 Bundle & Asset Breakdown (`dist/assets/`)

Total built web assets: **`1,450.6 KB` across `40` files**:
- **JavaScript:** `569.3 KB` (`index-DVoRbu2G.js` = **`564.8 KB`** monolithic bundle, `web-B1B9QVQA.js` = `4.5 KB`)
- **CSS:** `54.5 KB` (`index-xU-lhksF.css`)
- **WOFF2 Fonts:** `470.5 KB` across `24` files (`Noto Sans Devanagari` + `Outfit`, `Playfair Display`, `Space Grotesk`, `DM Sans`, `Nunito`)
- **WOFF Fonts (legacy duplicates):** **`356.3 KB` across `12` files** (from `@fontsource/noto-sans-devanagari` CSS imports)
- **Dependency check (`package.json`):** `cors`, `dotenv`, `express` are server-only (`server/`); `@capacitor/android` is build tooling (`src=False`); all other `dependencies` are actively imported in `src/`.

### 2.6 Memory Usage Over 5 Minutes (262 Words + Reminders Active, Idle)

| Time | JS Heap Used | JS Heap Total | Blink DOM Nodes | LayoutObjects | JSEventListeners | Android `TOTAL PSS` | Android `Java / Native Heap` |
|---:|---:|---:|---:|---:|---:|---:|---:|
| **T = 0m** | `47.95 MB` | `76.10 MB` | `23,878` | `24,238` | `2,867` | `146,075 KB` (142.7 MB) | `15,560 / 18,176 KB` |
| **T = 1m** | `43.94 MB` | `71.85 MB` | `23,389` | `23,836` | `2,705` | `143,110 KB` | `12,964 / 17,388 KB` |
| **T = 2m** | `48.04 MB` | `75.10 MB` | `23,389` | `23,836` | `2,705` | `142,876 KB` | `12,948 / 17,392 KB` |
| **T = 3m** | `59.76 MB` | `74.10 MB` | `23,389` | `23,836` | `2,705` | `142,866 KB` | `12,952 / 17,396 KB` |
| **T = 4m** | `67.35 MB` | `83.85 MB` | `23,389` | `23,836` | `2,705` | `142,865 KB` | `12,960 / 17,400 KB` |
| **T = 5m** | **`23.29 MB`** | `76.85 MB` | `23,389` | `23,836` | `2,705` | **`142,791 KB` (139.4 MB)** | `12,980 / 17,400 KB` |

**Memory Verdict:** **No unbounded memory leak** (`TOTAL PSS`, `domNodes`, `layoutObjects`, and `jsEventListeners` remained completely flat over 5 minutes). However, the 1-Hz `App` + `262`-card re-render loop allocates **`~23.4 MB` of garbage every 3 minutes while completely idle** (`43.94 -> 67.35 MB`), forcing periodic V8 major GC cycles (`-> 23.29 MB` at minute 5).

---

## Part 3 — Quick Wins (< 1 Hour Each) vs Bigger Refactors

### Quick Wins (< 1 Hour Each)
1. **Isolate 1-second reminder & story cooldown timers (`App.tsx`):** Move `secondsRemaining` interval into `ReminderControls` (or a dedicated `ReminderCountdown` leaf) and move `storyCooldownSeconds` into a leaf/ref + targeted subscriber so `App` & `WordList` stop re-rendering every `1,000ms` (eliminates `22,875` fibers/5s & `1.27–4.18s` idle CPU burn).
2. **Wrap `FormattedMeaning` in `React.memo`, hoist static regexes, & cache `Intl.DateTimeFormat`:** Eliminates `788` regex/Markdown parses and `262` locale date allocations whenever `WordList` re-renders for unrelated state (`selectedIds`, `searchQuery`, modals).
3. **Remove render-blocking Google Fonts `<link>` (`index.html:10-12`) & drop `.woff` font duplicates (`main.tsx:3-6`):** Eliminates `133.9–179.0ms` external CSS blocking on startup and sheds **`356.3 KB`** of redundant `.woff` files by importing only `.woff2` rules for Noto Sans Devanagari.
4. **Restrict `Glass` `backdrop-filter: blur(18px)` & `Header` `backdrop-blur-md`:** Keep `backdrop-filter` off scrolling `.grid` cards and 3D `.voco-flashcard-face`/`.voco-flashcard-back` (use translucent `--voco-glass-card-solid` tinting during scroll/flip, keeping optional blur only on static floating chrome like `BottomNav`). Immediately lifts `Glass` scroll from **`15.2 FPS` -> `50+ FPS`**.
5. **Replace `transition-all` on word cards/buttons with targeted `transition-colors` / `transition-transform`, add `content-visibility: auto; contain-intrinsic-size: auto 240px;` on `.grid > div`, and remove `animate-fade-in-up` from list items (`WordList.tsx:867-877`)**: Cuts search/mount layout & recalc-style pauses dramatically with zero UX downside.
6. **Cache `getDailyScheduleConfig()` in `App.tsx` instead of calling it 4x inline in JSX (`App.tsx:1824-1830`), and stop `BottomSheet` backdrop blur (`backdrop-blur-xs` in `BottomSheet.tsx:197`)**: Reduces compositor passes over 16k background nodes when opening sheets.

### Bigger Refactors (Higher Impact, Multi-Hour)
1. **Virtualize / Window `WordList` (`react-window` / `@tanstack/react-virtual` or lightweight paged/windowed slices of 25–40 visible cards):** Drops `Saved Words` DOM from **`16,393` nodes -> `~1,000–1,500` nodes**, resolving startup layout (`1,027ms`), search typing stalls (`1,095ms` / `10.1s` at 4x), sheet open latency (`576ms` / `1,791ms`), and tab switch spikes at the root.
2. **Memoize `WordList`, extract a `WordCard` `React.memo` component with stable callbacks (`useCallback` / ref-backed handlers), and split `AppContext` or narrow props:** Prevents tab switches (`setActiveTab`), `BottomNav` counts, and `WordList` modal toggles (`showCreateSectionModal`, `actionSheetSection`) from touching any word cards. Also consider unmounting/freezing inactive heavy modals cleanly via `React.lazy`.
3. **`React.lazy` + `Suspense` route/overlay splitting (`vite.config.ts` `manualChunks` + lazy `QuizScreen`, `PracticeFlashcardScreen`, `MorningNoteScreen`, `StoryModal`, `SettingsTab` subpages):** Cuts main chunk from **`564.8 KB`** down significantly at startup.
4. **Consolidate Startup & IDB Reads (`initializeStorage` + `refreshSectionsData` + `indexedDb.ts`):** Run a single `Promise.all` reading `'words'`, `'sections'`, and `'word_sections'` **once**, derive `sectionWordCounts`, `wordSectionMap`, and `reminderPool` in-memory from that snapshot instead of 3–4 separate `getAll()` passes; throttle/debounce `visibilitychange`/`focus` refreshes (`>= 10s` cooldown or only on actual external mutation); stop `SettingsTab` 2.5s polling when hidden/not foregrounded.
5. **Direct-DOM `transform` dragging in `MorningNoteScreen.tsx` & fix `App.tsx` tab transition/touchmove:** Drive `MorningNoteScreen` slide offsets through a `ref` + `style.transform` during `touchmove` (matching `App.tsx:1511-1546`), attach `App.tsx` swipe container `touchmove` with `{ passive: false }` so `e.preventDefault()` actually blocks diagonal scroll, and fix `useEffect([activeTab])` (`App.tsx:1442-1449`) canceling `.is-animating` before `280ms` completes.
6. **Incremental / background-thread native word sync (`VocoNotificationPlugin.updateWords`):** Offload JSON parsing & `SharedPreferences` commit to a background `Executor` in `VocoNotificationPlugin.java` and pass a lightweight delta or skip redundant syncs when the reminder word pool didn't change.

---

## Part 4 — Recommended Order of Fixes

1. **Step 1 (Instant relief, zero risk):** Isolate `secondsRemaining` & `storyCooldownSeconds` out of `App.tsx` state -> eliminates continuous 1-Hz `4,575`-fiber / `1.3–4.2s` CPU burn across the entire app (also immediately improves Morning Note swipe & Practice while reminders are active).
2. **Step 2 (Instant render speedup):** Remove remote Google Fonts `<link>` (`index.html`), drop legacy `.woff` Devanagari imports, wrap `FormattedMeaning` in `React.memo`, cache `Intl.DateTimeFormat`, and replace card `transition-all` + `animate-fade-in-up` with `content-visibility: auto`.
3. **Step 3 (Compositor/GPU fix across styles):** Strip `backdrop-filter` from scrolling `Glass` cards and `voco-flashcard-face`/`.voco-flashcard-back` (and `Header.tsx` sticky bar + `BottomSheet` backdrop), plus optimize `PracticeFlashcardScreen` 3D flip compositing (`backdrop-filter: none`, `contain: strict` / hiding heavy background scroll layer behind full-screen `z-50` portal overlays!).
4. **Step 4 (React tree decoupling):** Memoize `WordList`, extract `React.memo(WordCard)` + stabilize all callbacks passed from `App.tsx` so `activeTab` changes and `WordList` bottom sheets no longer touch `262` cards.
5. **Step 5 (List virtualization & search):** Virtualize/window `WordList` (`~15–20` rendered cards in viewport + overscan) & debounce/optimize search filtering.
6. **Step 6 (Startup, bundle & bridge):** Add `React.lazy` for modals/subpages, dedupe startup + `visibilitychange` IDB scans into a single-snapshot helper, fix `MorningNoteScreen` ref-based drag transform + `App.tsx` `touchmove` non-passive listener, and offload `VocoNotificationPlugin.updateWords` to a background thread in Android.

---

## Part 5 — Unmeasurable / `UNKNOWN` Items

| Item | Status | Reason |
|---|---|---|
| **Real physical OPPO / ColorOS / Realme GPU & WebView driver behavior** | `UNKNOWN` | Benchmarks ran on x86_64 Android Emulator (`gfxstream` GPU backend). Mid-range ARM Mali/Adreno mobile GPUs typically experience **even worse `backdrop-filter` and large-shadow fill-rate drops** than desktop `gfxstream`, while real UFS flash I/O may differ from emulator disk latency. |
| **Render Cloud Backend (`voco-backend.onrender.com`) AI word generation & cold-start latency variance** | `UNKNOWN` | Not benchmarked across cold/warm Render cycles to avoid polluting production metrics or testing network outages; `/api/status` & `/api/story/cooldown` responded in **`~328–397ms`** over emulator WiFi during session probes. |
| **Real 12 MP device-camera Morning Image pick/decode pipeline latency** | `UNKNOWN` | Morning Note carousel was benchmarked using 6 synthetic `800×600` WebP canvas images rather than real 12 MP OEM camera JPEGs/HEICs through Android SAF `input type="file"` picker (`src/services/morningImages.ts` image compression step was not timed). |

---

## Part 6 — Strict Constraints When Optimizing Later

Any optimization PR **must** preserve the following invariants untouched:

1. **IndexedDB Schema & Store Names (`src/db/indexedDb.ts`):**  
   Database `'MyVocabularyDB'`, `DB_VERSION = 3`, object stores `words` (`by-word-lower`), `sections` (`by-name-lower`), `word_sections` (`by-word-id`, `by-section-id`), `morning_images` (`by-order`), `morning_image_thumbnails` (`by-order`), `ALL_WORDS_SECTION_ID = 'section_all_words'`, and `REMINDER_SECTIONS_STORAGE_KEY = 'voco_reminder_section_ids'` must preserve backward-compatible schemas and existing user data.
2. **Test Selector Contracts:**  
   Preserve all **`122` `data-testid="..."` hooks** across `src/` (including if virtualizing `WordList`, ensure tests/filters/accessibility selectors cleanly locate rendered items or provide explicit virtualizer hooks/data attributes without breaking existing queries).
3. **Notification, AlarmManager & Strict Mode Semantics:**  
   Keep exact Capacitor plugin method contracts on `VocoNotificationScheduler` (`startReminders`, `stopReminders`, `updateWords`, `sendTestNotification`, `getReminderStatus`, `saveDailySchedule`, `getDailySchedule`, `markMorningNoteRead`, `getLaunchIntent`, `setStrictMode`, `getStrictMode`, `solveStrictWord`, `getStrictState`), `MAX_VISIBLE = 40` strict notification cap, overflow queue reconciliation, silent promotions, and daily schedule pause-for-today rules intact.
4. **All 8 Themes × 6 Style Packs + Accessibility:**  
   `initTheme()` + `initStyle()` pre-first-render tokens, `prefers-reduced-motion` support, `44×44px` minimum touch targets, Android hardware back stack (`window.__vocoCloseTopSheet` / `popstate`), and `BottomSheet` portal contracts (`role="dialog"`, `aria-modal="true"`) must continue working identically across all `48` theme×style combinations.
