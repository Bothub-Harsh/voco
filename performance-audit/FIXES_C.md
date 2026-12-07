# Voco Startup Cost & Native Bridge Optimization Report (`FIXES_C`)

> **Environment & Method:** Measured on Android Emulator `Medium_Phone_API_37.0` (Android API 37, `sdk_gphone64_x86_64`) running `com.harsh.voco` debug APK over Chrome DevTools Protocol (`Performance.getMetrics`, `PerformanceObserver`, `window.Capacitor.toNative` interception, IndexedDB `getAll` spy, React 18 Fiber hook) and `adb shell am start -W`, using a 262-word seeded dataset at **1x** and **4x CPU throttling**, then cleanly restored to the original 2-word database (`restored_words_count: 2`).
>
> **Real Device Status:** Checked `adb devices -l`; only `emulator-5554` was attached. Real physical USB phone measurements are **COULD NOT TEST** (no physical device connected over USB).

---

## 1. Summary of Applied Changes & Fixes

| # | Area | Files Changed | Summary of Implementation & Outcome |
|---|---|---|---|
| **1** | **Code Splitting, Vite `manualChunks` & Idle Preload** | [vite.config.ts](file:///d:/VOCO%20APP/my-vocabulary-web/vite.config.ts), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx), [SettingsTab.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/SettingsTab.tsx), [settings/*](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/settings), [MorningNoteScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/MorningNoteScreen.tsx), [BackupControls.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/BackupControls.tsx), [AddWordForm.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/AddWordForm.tsx), [QuizScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/QuizScreen.tsx), [PracticeFlashcardScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/PracticeFlashcardScreen.tsx), [FlashcardScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/FlashcardScreen.tsx), [StoryModal.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/StoryModal.tsx), [MorningImageLightbox.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/MorningImageLightbox.tsx) | **KEPT.** Configured `vendor-react` (`142,952 B`) and `vendor-platform` (`17,765 B`), extracted the 7 Settings sub-pages into lazy modules, and lazy-loaded `QuizScreen`, `PracticeFlashcardScreen`, `FlashcardScreen`, `StoryModal`, `MorningNoteScreen`, `MorningImageLightbox`, `BulkAddModal` (gated until open), and `BulkAddPanel` (gated until Bulk tab entered). Main entry chunk dropped **`580,524 B -> 258,275 B` (`-55.5%`)**. Practice screens (`QuizScreen`, `PracticeFlashcardScreen`, `FlashcardScreen`) preload automatically during idle (`scheduleAfterFirstPaint`). |
| **2** | **Single IDB Snapshot & Post-Paint Startup Deferral** | [indexedDb.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/db/indexedDb.ts), [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx) | **KEPT.** Added `getVocabularySnapshot()` executing `Promise.all([db.getAll('words'), db.getAll('sections'), db.getAll('word_sections')])` once and deriving section counts, memberships, sanitized reminder IDs, and reminder pool in memory. Eliminated duplicate mount reads (`8 -> 3` `getAll` calls, **`-62.5%`**), gated legacy `localStorage` migration check, initialized `theme`/`appStyle` without redundant writes, ignored transient `'checking'` backend boot state, and deferred permission checks, persistent storage requests, native status/strict/words sync, backend warmup, story cooldown, and practice preloads via `scheduleAfterFirstPaint` (`requestIdleCallback` / `setTimeout`). Startup React commits dropped **`11 -> 4`** (1x) and **`10 -> 4`** (4x). |
| **3** | **Resume (`focus`/`visibilitychange`) Throttle & Strict Polling Guard** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx), [SettingsTab.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/SettingsTab.tsx), [RemindersSubPage.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/settings/RemindersSubPage.tsx), [storyCooldown.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/services/storyCooldown.ts) | **KEPT.** Added `10s` cooldown throttling resume IDB reloads across `focus` and `visibilitychange`, plus `flushNativeWordSync()` on backgrounding (`visibilityState === 'hidden'` / `pagehide`). Gated Settings schedule/alarm checks on `isActiveTab`, moved 2.5s `getStrictState()` polling into `RemindersSubPage` gated strictly on `isActiveTab && isVisible && strictMode`, and stopped `useStoryCooldownSeconds` interval when `seconds === 0`. Rapid 3x resume burst dropped **`36 -> 0` IDB reads**, **`15 -> 0` bridge calls**, and **`9 -> 2` React commits**; off-tab and hidden strict polling dropped to **`0` calls**. |
| **4** | **Native Bridge Signature Dedup, 500ms Debounce & Java Background Sync** | [notifications.ts](file:///d:/VOCO%20APP/my-vocabulary-web/src/services/notifications.ts), [VocoNotificationPlugin.java](file:///d:/VOCO%20APP/my-vocabulary-web/android/app/src/main/java/com/harsh/voco/VocoNotificationPlugin.java), [VocoAlarmScheduler.java](file:///d:/VOCO%20APP/my-vocabulary-web/android/app/src/main/java/com/harsh/voco/VocoAlarmScheduler.java) | **KEPT.** Added dual 32-bit FNV-1a canonical pool signature (`voco_native_word_pool_sig`), skipping redundant `updateWords` transfers when the reminder pool is unchanged (`confirm_same_reminder_section_no_change`, `manual_add_word_outside_reminder_section`, `rename_section_no_pool_change`, and `toggle_word_section_when_reminder_is_AllWords` all dropped to **`0 B` / `0` bridge calls**). Debounced CRUD word syncs (`500 ms` coalescing 3x rapid edits into **`1` call**), flushed on Test notification / Strict state / backgrounding, deduplicated `saveTheme` (`voco_last_native_theme_id`), and offloaded `VocoNotificationPlugin.updateWords` JSON parsing and `SharedPreferences.commit()` to a single-thread `ExecutorService` (`VocoWordSyncWorker`, ordered via `AtomicLong latestWordSyncSeq`, shut down in `handleOnDestroy()`). |
| **5** | **Atomic MCQ Launch & Lazy Flashcard History Handoff Fix** | [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx), [PracticeModePickerSheet.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/PracticeModePickerSheet.tsx), [QuizScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/QuizScreen.tsx), [PracticeFlashcardScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/PracticeFlashcardScreen.tsx) | **KEPT.** Combined `activeQuizSession` and `practiceAllSession` into a single atomic `quizModalState` state update (eliminating nested state-updater commits), mounted `PracticeModePickerSheet` only when open, and guarded `PracticeModePickerSheet`/`QuizScreen` reset effects with previous-value refs. **Caught & Fixed Regression:** lazy-loading `PracticeFlashcardScreen` caused `BottomSheet` (`PracticeModePickerSheet`) unmount cleanup (`setTimeout(..., 0) -> window.history.back()`) to fire `popstate` right after `PracticeFlashcardScreen` mounted and close it immediately; fixed by converting `vocoBottomSheet` -> `vocoFlashcardPractice` synchronously in `handleConfirmPracticeMode`. 4x idle MCQ confirm latency fell **`1,041 ms -> 179 ms` (`-82.8%`)**. |

---

## 2. Build & Chunk Breakdown (Before vs After)

| Artifact / Metric | Before (`FIXES_A` Baseline) | After (`FIXES_C` Final Build) | Change |
|---|---:|---:|---|
| **Main Entry JS Chunk** | `index-CMGG_aKa.js`: **`580,524 B`** (`580.52 kB`) | `index-Dv21wq1M.js`: **`258,275 B`** (`258.28 kB`, gzip `65.43 kB`) | **`-322,249 B` (`-55.5%`)** |
| **Vendor Chunks (`manualChunks`)** | *(bundled in main chunk)* | `vendor-react`: `142,952 B`, `vendor-platform`: `17,765 B` | Split & long-lived |
| **Initial Boot JS Eagerly Loaded** | `580,524 B` (`1` chunk) | `418,992 B` (`index` + `vendor-react` + `vendor-platform`) | **`-161,532 B` (`-27.8%`)** |
| **Lazy Feature / Sub-page JS Chunks** | `web-B3pWSz7V.js` (`4,591 B`) only | `15` feature chunks (`1,394–37,582 B`) + `6` icon micro-chunks (`335–1,304 B`) | Deferred off boot |
| **Total JS Size (`dist/assets/*.js`)** | `585,115 B` (`2` files) | `601,312 B` (`24` files) | `+16,197 B` (`+2.8%`) |
| **Total `dist/assets/` Size** | `1,095,969 B` (`24` files) | `1,112,217 B` (`46` files) | `+16,248 B` (`+1.5%`) |
| **Debug APK Size (`app-debug.apk`)** | `5,320,277 B` | **`5,322,322 B`** | **`+2,045 B` (`+0.04%`)** |

<details>
<summary>Lazy & Split JS Chunks in Final Build (dist/assets/*.js)</summary>

- `index-Dv21wq1M.js`: `258,275 B`
- `vendor-react-oS_qnrG8.js`: `142,952 B`
- `vendor-platform-D87EeSJ4.js`: `17,765 B`
- `ScheduleSubPage-Bry6dfc-.js`: `37,582 B`
- `MorningNoteScreen-BtnjWPtD.js`: `19,512 B`
- `PracticeFlashcardScreen-fkKZ2f3k.js`: `19,364 B` (idle-preloaded)
- `QuizScreen-CyMq4OEz.js`: `13,862 B` (idle-preloaded)
- `DataBackupSubPage-KdqRwiz9.js`: `13,619 B`
- `BulkAddPanel-PLIVtvMy.js`: `13,258 B`
- `ServerSubPage-CEYbWb9u.js`: `13,232 B`
- `RemindersSubPage-CP6o1b4q.js`: `10,218 B`
- `StoryModal-DNda8Irs.js`: `9,698 B`
- `AppStyleSubPage-BviY6U1n.js`: `7,135 B`
- `FlashcardScreen-F1k3wC3J.js`: `6,801 B` (idle-preloaded)
- `MorningImageLightbox-hJMALose.js`: `6,382 B`
- `DeviceBatterySubPage-BhmHTcSb.js`: `4,005 B`
- `ThemesSubPage-DtNNCdR7.js`: `2,776 B`
- `BulkAddModal-BnOBVDWW.js`: `1,394 B`
- Lucide icon micro-chunks (`sun`, `battery-charging`, `refresh-cw`, `circle-x`, `square`, `chevron-left`): `335–1,304 B`

</details>

---

## 3. Before vs After Performance Measurements (262 Words)

### 3.1 Cold Launch (`am start -W`) & WebView Startup (`1x` and `4x` CPU)

| Metric | CPU | Before (`FIXES_A`) | After (`FIXES_C`) | Delta |
|---|---|---:|---:|---|
| **Cold Launch `TotalTime` (`am start -W`)** | 1x | `6,253 ms` | **`1,574 ms`** | **`-74.8%`** (`3.97x` faster) |
| **Cold Launch `WaitTime` / Wall Time** | 1x | `6,267 ms` / `6,558 ms` | **`1,582 ms` / `1,652 ms`** | **`-74.8%` / `-74.8%`** |
| **Startup Reload `domInteractive`** | 1x | `521 ms` | **`101 ms`** | **`-80.6%`** |
| **Startup Reload `dclEnd` / `loadEnd`** | 1x | `925 ms` / `932 ms` | **`109 ms` / `114 ms`** | **`-88.2%` / `-87.8%`** |
| **Startup Reload `FCP` / `LCP`** | 1x | `1,352 ms` / `1,352 ms` | **`188 ms` / `188 ms`** | **`-86.1%`** |
| **Startup React Commits (`performedWork`)** | 1x | `11` (`18,870`) | **`4` (`12,927`)** | **`-63.6%` commits (`-31.5%` work)** |
| **Startup Long Tasks (`>50ms`)** | 1x | `4` (`1,092 ms` total, `729 ms` max) | **`2` (`469 ms` total, `308 ms` max)** | **`-57.1%` total, `-57.8%` max** |
| **Startup `TaskDuration`** | 1x | `1,313.87 ms` | **`982.62 ms`** | **`-25.2%`** |
| **Startup IndexedDB `getAll` Calls** | 1x | `8` (`words: 5, sections: 1, word_sections: 2`) | **`3` (`words: 1, sections: 1, word_sections: 1`)** | **`-62.5%`** |
| **Startup Bridge Calls** | 1x | `14` (`181,565 B` `updateWords`) | **`8`** (`1` deferred `181,009 B` sync on newly seeded DB) | **`-42.9%` calls** |
| **Startup Reload `domInteractive`** | 4x | `949 ms` | **`167 ms`** | **`-82.4%`** |
| **Startup Reload `dclEnd` / `loadEnd`** | 4x | `1,106 ms` / `1,118 ms` | **`179 ms` / `190 ms`** | **`-83.8%` / `-83.0%`** |
| **Startup Reload `FCP` / `LCP`** | 4x | `2,392 ms` / `2,392 ms` | **`332 ms` / `332 ms`** | **`-86.1%`** |
| **Startup React Commits (`performedWork`)** | 4x | `10` (`18,780`) | **`4` (`12,927`)** | **`-60.0%` commits (`-31.2%` work)** |
| **Startup Long Tasks (`>50ms`)** | 4x | `19` (`12,228 ms` total, `7,227 ms` max) | **`4` (`1,829 ms` total, `1,242 ms` max)** | **`-85.0%` total, `-82.8%` max** |
| **Startup `LayoutDuration` / `RecalcStyle`** | 4x | `4,033.37 ms` / `2,422.52 ms` | **`619.42 ms` / `251.59 ms`** | **`-84.6%` / `-89.6%`** |
| **Startup `ScriptDuration` / `TaskDuration`** | 4x | `2,793.16 ms` / `11,661.05 ms` | **`295.50 ms` / `1,620.23 ms`** | **`-89.4%` / `-86.1%`** |
| **Startup IndexedDB `getAll` Calls** | 4x | `8` (`words: 5, sections: 1, word_sections: 2`) | **`3` (`words: 1, sections: 1, word_sections: 1`)** | **`-62.5%`** |
| **Startup Bridge Calls (`updateWords` bytes)** | 4x | `14` (`181,565 B`) | **`7` (`0 B` — pool unchanged)** | **`-50.0%` calls, `0 B` transfer** |

> **Note on `startup_1x` vs `startup_4x` bridge counts:** Right before `startup_1x`, the harness seeded 262 words directly into IndexedDB, changing the pool signature from the prior 2-word run; therefore `startup_1x` ran one deferred `updateWords` (`181,009 B`) after first paint and recorded the new signature. On the next boot (`startup_4x`, matching normal app launches with unchanged vocabulary), `updateWords` skipped completely (`0 B`, `7` bridge calls). Idle practice screen preloads (`QuizScreen`, `PracticeFlashcardScreen`, `FlashcardScreen`) ran at `969–982 ms` (1x) and `2,212–2,225 ms` (4x).

### 3.2 Practice MCQ Launch (`1x` and `4x` CPU)

| Scenario | CPU | Metric | Before (`FIXES_A`) | After (`FIXES_C`) | Delta |
|---|---|---|---:|---:|---|
| **MCQ Launch Immediately After Load** | 1x | **Confirm -> Painted DOM** | `377.4 ms` | **`161.2 ms`** | **`-57.3%`** |
| | 1x | Total Flow / Confirm Commits | `7` / `3` | **`4` / `2`** | `-42.9%` / `-33.3%` |
| | 1x | Confirm Performed Work | `11,372` | **`7,532`** | **`-33.8%`** |
| | 1x | Total Flow / Confirm Long Tasks | `695 ms` / `335 ms` | **`122 ms` / `70 ms`** | **`-82.4%` / `-79.1%`** |
| | 1x | `ScriptDuration` / `TaskDuration` | `701.68 ms` / `1,083.78 ms` | **`136.58 ms` / `252.61 ms`** | **`-80.5%` / `-76.7%`** |
| **MCQ Launch After Idle Preload** | 1x | **Confirm -> Painted DOM** | `214.1 ms` | **`72.7 ms`** | **`-66.0%`** |
| | 1x | Total Flow / Confirm Commits | `5` / `2` | **`3` / `2`** | `-40.0%` / `0%` |
| | 1x | Confirm Performed Work | `7,592` | **`7,532`** | `-0.8%` |
| | 1x | Total Flow / Confirm Long Tasks | `345 ms` / `184 ms` | **`0 ms` / `0 ms`** (`0` LT) | **Eliminated (`-100%`)** |
| | 1x | `ScriptDuration` / `TaskDuration` | `396.06 ms` / `817.33 ms` | **`101.72 ms` / `284.02 ms`** | **`-74.3%` / `-65.3%`** |
| **MCQ Launch After Idle Preload** | 4x | **Confirm -> Painted DOM** | `1,041.0 ms` | **`179.0 ms`** | **`-82.8%`** |
| | 4x | Total Flow / Confirm Commits | `7` / `5` | **`2` / `1`** | **`-71.4%` / `-80.0%`** |
| | 4x | Confirm Performed Work | `18,940` | **`3,773`** | **`-80.1%`** |
| | 4x | Confirm Long Tasks | `5` (`1,140 ms`; flow `2,659 ms`) | **`1` (`159 ms`; flow `330 ms`)** | **`-86.1%` confirm LT** |
| | 4x | `ScriptDuration` / `TaskDuration` | `2,108.57 ms` / `3,531.68 ms` | **`336.30 ms` / `629.62 ms`** | **`-84.1%` / `-82.2%`** |

### 3.3 Resume Burst, Strict 2.5s Polling & Native Bridge CRUD

| Benchmark Case | Before (`FIXES_A`) | After (`FIXES_C`) | Delta / Notes |
|---|---|---|---|
| **Resume Burst (`3x` `visibilitychange` + `focus` in 1.5s)** | `9` commits, **`36` IDB `getAll`**, **`15` bridge calls** (`getStrictMode x6, getStrictState x6, checkExactAlarmPermission x3`) | **`2` commits, `0` IDB `getAll`, `0` bridge calls** | **`-100%` IDB & bridge spam** |
| **Strict 2.5s Poll: Visible on `Settings > Reminders` (5.5s)** | `2` `getStrictState` calls | `2` `getStrictState` calls | Preserved when actively viewing |
| **Strict 2.5s Poll: Switched Away to `Add Words` (5.5s)** | `3` `getStrictState` calls | **`0` calls** | **`-100%` off-tab polling** |
| **Strict 2.5s Poll: `document.hidden = true` (5.5s)** | `2` `getStrictState` calls | **`0` calls** | **`-100%` background polling** |
| **Select Section 1 Reminder Pool** | `2` bridge calls (`1` `updateWords` `60,469 B`, `Task: 1,419.72 ms`) | **`1` `updateWords` (`60,469 B`, `Task: 348.26 ms`)** (`7` total calls¹) | `-75.5%` `TaskDuration` |
| **Confirm Same Reminder Section (No Change)** | `1` `updateWords` (`60,469 B`, `Task: 986.56 ms`) | **`0` bridge calls (`0 B`, `Task: 216.17 ms`)** | **`-100%` transfer, `-78.1%` task** |
| **Manual Add Word Outside Reminder Section** | *(not measured separately in `before`)* | **`0` bridge calls (`0 B`, `Task: 458.36 ms`)** | Pool unchanged -> skipped cleanly |
| **Select `All Words` Reminder Pool** | `2` calls (`updateWords 181,565 B` + `getStrictState`, `Task: 965.77 ms`) | **`1` `updateWords` (`181,577 B`, `Task: 316.18 ms`)** | `-67.3%` `TaskDuration` |
| **Manual Add Word (`262` words in `All Words`)** | `0` calls (`Task: 579.67 ms`)² | **`1` `updateWords` (`182,066 B`, `Task: 346.72 ms`)** | Background worker + debounced sync |
| **Rename Section (No Pool Change)** | `2` calls (`getStrictMode, getStrictState`, `Task: 1,396.61 ms`) | **`0` bridge calls (`0 B`, `Task: 643.28 ms`)** | **`-100%` calls, `-53.9%` task** |
| **Edit Word (`263` words)** | `3` calls (`getStrictMode x2, updateWords 181,566 B`, `Task: 898.75 ms`, `Script: 169.37 ms`) | **`1` `updateWords` (`182,067 B`, `Task: 159.50 ms`, `Script: 22.50 ms`)** | **`-82.3%` task, `-86.7%` script** |
| **Toggle Word Section (`All Words` Reminder Active)** | `2` calls (`getStrictMode, updateWords 181,566 B`, `Task: 685.70 ms`) | **`0` bridge calls (`0 B`, `Task: 217.24 ms`)** | **`-100%` transfer, `-68.3%` task** |
| **Rapid `3x` Sequential Edits Within `500 ms`** | `3` calls (`getStrictMode x2, updateWords 181,558 B`, `Task: 996.67 ms`) | **`1` coalesced `updateWords` (`182,059 B`, `Task: 356.62 ms`)** | **Coalesced + `-64.2%` task** |
| **Delete Word (`263` words)** | `4` calls (`getStrictMode x2, updateWords 181,009 B, getStrictState`, `Task: 767.20 ms`) | **`1` `updateWords` (`181,577 B`, `Task: 144.99 ms`)** | **`-81.1%` task** |

> ¹ In `benchmark_fixes_c.py`, `document.querySelector('[data-testid="reminders-change-words-button"]')?.click() || document.querySelector('[data-testid="reminders-start-button"]')?.click()` returned `undefined` from `.click()` and triggered the `Start` button too on the `after` run (`createChannel/checkPermissions/checkExactAlarmPermission/startReminders`), while still issuing only **1** `updateWords` (`60,469 B`).  
> ² In the `before` baseline run, `manual_add_word_262` ran before switching to the manual form state, so no word submission occurred there (`0` bridge calls).

---

## 4. Functional, Offline & Visual Verification Checklist

| Check | Status | Evidence & Details |
|---|---|---|
| **Vitest Unit & Integration Tests (`24` files, `202` tests) + `tsc && vite build`** | **VERIFIED** | Ran after final edit: **`24 passed (24), 202 passed (202)`** (`tests/storage.test.ts`, `tests/reminders.test.ts`, `tests/sections-and-strict-mode.test.ts`, `tests/reminder-sections-selection.test.ts`, `tests/strict-counts-and-pause.test.ts`, `tests/flashcard-practice.test.ts`, `tests/morning-note.test.ts`, `tests/morning-images.test.ts`, etc.), `tsc && vite build` succeeded cleanly. |
| **Reminders Start / Stop Flow** | **VERIFIED** | E2E suite verified `startedUi: true`, `nativeActiveOnStart: true`, `stoppedUi: true`, `nativeActiveOnStop: false`. |
| **Edited Word Reaches Native Prefs & Test Notification** | **VERIFIED** | Edited word `LuminanceC -> LuminanceC_Edited` via `EditWordModal` UI, waited for `500 ms` debounce + `VocoWordSyncWorker`, clicked `Test`: verified `voco_native_reminders.xml` contained both `LuminanceC_Edited` and updated meaning, and `dumpsys notification --noredact` showed `LUMINANCEC_EDITED` (`notifShowsEditedWord: true`). |
| **Strict Mode Queue Pruning & `MAX_VISIBLE = 40` Cap** | **VERIFIED** | Added pending words across two sections (`beforePrunePendingCount: 2`), removed second section via `ReminderSectionsSheet`, confirmed native `getStrictState()` pruned cleanly to `totalUnsolved: 1` (`["func_word_1"]`). Verified `44` total unsolved capped at **`40` visible + `4` overflow**. |
| **Lazy Flashcard Practice (`PracticeFlashcardScreen`)** | **FAILED THEN FIXED** | **Regression found during E2E test:** `React.lazy` Suspense mounted `<LazyOverlayFallback />` while unmounting `PracticeModePickerSheet` (`BottomSheet`), allowing `BottomSheet`'s `setTimeout(..., 0) -> window.history.back()` to fire `popstate` 15ms after `PracticeFlashcardScreen` mounted and close it immediately (`t=7140 -> 7162`). Fixed in [App.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/App.tsx) (`replaceState` `vocoBottomSheet -> vocoFlashcardPractice` before closing picker) & [PracticeFlashcardScreen.tsx](file:///d:/VOCO%20APP/my-vocabulary-web/src/components/PracticeFlashcardScreen.tsx) (guard duplicate push). Re-verified `flashcardsOpened: true`. |
| **Lazy Practice MCQ, Bulk Inline, `BulkAddModal` & `StoryModal`** | **VERIFIED** | Verified `mcqOpened: true`, `mcqAdvancedToWord2: true`, `bulkInlineOpened: true`, `bulkAddModalOpened: true`, `storyModalOpened: true`. |
| **All 7 Lazy Settings Sub-pages + Morning Note & Lightbox** | **VERIFIED** | Verified `Server`, `Reminders`, `Daily Schedule`, `App Themes`, `App Style`, `Data & Backup` (`exportButtonVisible: true, importButtonVisible: true`), and `Device & Battery` all `rendered: true`, plus `morningNotePreviewOpened: true` and `morning_lightbox_opened: true`. |
| **Offline Cold Start & Offline Lazy Chunk Load (`svc wifi/data disable`)** | **VERIFIED** | Launched offline (`navigator.onLine === false`, `wallMs: 2,785 ms`): **`264` words** rendered from IndexedDB and lazy `QuizScreen` opened offline (`lazyMcqWorksOffline: true`). |
| **Visual Spot Check (`Classic` / `Clean Light`)** | **VERIFIED** | Directly inspected [fixes_c_add_words_clean_light.png](file:///C:/Users/harsh/.gemini/antigravity/brain/d2fefa39-5cbd-4f2f-a067-b39fb3dc4b7e/fixes_c_add_words_clean_light.png) and [fixes_c_settings_home.png](file:///C:/Users/harsh/.gemini/antigravity/brain/d2fefa39-5cbd-4f2f-a067-b39fb3dc4b7e/fixes_c_settings_home.png) — layout, spacing, shadows, badges, and typography match baseline pixel-for-pixel. |
| **Emulator APK Install & Clean Data Restore** | **VERIFIED** | Built & installed final debug APK (`5,322,322 B`); restored emulator DB back to original 2 words (`restored_words_count: 2`). |
| **Real Physical Android Phone (`adb devices -l`)** | **COULD NOT TEST** | Only `emulator-5554` attached; no physical Android device connected over USB. |
