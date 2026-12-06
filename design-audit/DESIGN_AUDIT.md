# Voco App — Complete Design & UI Architecture Audit

> **Scope:** Read-only UI, visual design, interaction, and native Android UI audit of `my-vocabulary-web` + Capacitor Android wrapper (`com.harsh.voco`).  
> **App Version:** `v1.2.0` (`SettingsTab` footer; Android `com.harsh.voco`)  
> **Inspected Target Device:** Android Emulator (`Medium_Phone`, API 37, `font_scale=1.0`, `density=UNKNOWN` dp scale ratio — viewport ~360x800 CSS px / 1080x2400 physical px inferred from tap/screencap dimensions).  
> **Code Modifications:** Zero. Only `design-audit/DESIGN_AUDIT.md` and `design-audit/screenshots/*.png` were created.

---

## 1. Screen Map (Complete Navigation & Modal Hierarchy)

Voco uses a single-page React + Vite shell (`src/App.tsx`) with a fixed viewport (`100dvh`), persistent top `Header` (`56px`), horizontal swipeable 3-tab pager (`.slide-viewport`), and persistent bottom navigation (`BottomNav`). No URL router (`react-router`) is used; all tabs, Settings sub-pages, modals, bottom sheets, and full-screen practice/morning-note overlays are controlled by React state in `App.tsx` and child components.

| # | Screen / Surface | Type | Trigger / Entry Point | Dismissal / Back Mechanism | Implementation File |
|---|---|---|---|---|---|
| 1 | **Add Words (Tab 0)** | Primary Tab (default) | BottomNav "Add Words" or swipe right | Switch tab | `AddWordForm.tsx`, `ReminderControls.tsx` |
| 1a | ├─ AI Generate mode | Mode panel | Segmented button "AI" | Switch mode | `AddWordForm.tsx` |
| 1b | ├─ Manual mode | Mode panel | Segmented button "Manual" | Switch mode | `AddWordForm.tsx` |
| 1c | └─ Bulk mode (inline) | Mode panel | Segmented button "Bulk" (`variant="inline"`) | Switch mode | `AddWordForm.tsx`, `BulkAddPanel.tsx` |
| 1d | **Section Picker Sheet** | `BottomSheet` (`z=80/90`) | "ADD TO SECTION" dropdown (`SectionPickerField`) | Done / X / backdrop / Esc / HW Back (`popstate`) | `SectionPickerField.tsx`, `BottomSheet.tsx` |
| 1e | **Reminder Sections Sheet** | `BottomSheet` (`z=70/80`) | Press `Start` on Practice Reminders or `Change words` | Cancel / Confirm / X / backdrop / Esc / `popstate` | `ReminderSectionsSheet.tsx`, `App.tsx` |
| 2 | **Saved Words (Tab 1)** | Primary Tab | BottomNav "Saved Words" or horizontal swipe | Switch tab | `WordList.tsx` |
| 2a | ├─ All Words / Section View | List + Sticky Search + Actions | Tap section pill chip | Switch section pill | `WordList.tsx` |
| 2b | ├─ Multi-select Mode | Sticky Action Bar + Checkboxes | Three-dot "Select Words" | X Cancel / Delete / Add to section | `WordList.tsx` |
| 2c | ├─ All Words Options Sheet | Inline custom Portal BottomSheet | Three-dot on All Words header | X / backdrop / action tap | `WordList.tsx` (lines ~1200+) |
| 2d | ├─ Custom Section Options Sheet | Inline custom Portal BottomSheet | Three-dot on Section chip or header (Rename/Merge/Delete sub-views) | X / Back / backdrop | `WordList.tsx` |
| 2e | ├─ Create Section / Delete / Batch Add Modals | Inline custom centered Portals | `+ New Section` / Trash icon / Batch FolderPlus | Cancel / backdrop / confirm | `WordList.tsx` |
| 2f | ├─ Edit Word Modal | Custom centered Portal (`z=50`) | Pencil icon on word card | Cancel / Save / X (no Esc/backdrop close) | `EditWordModal.tsx` |
| 2g | ├─ **Practice Mode Picker Sheet** | `BottomSheet` (`z=60/70`) | `Practice <Section> (N)` CTA | X / backdrop / Esc / `popstate` / Start | `PracticeModePickerSheet.tsx` |
| 2h | ├─ **MCQ Quiz Practice** | Full-screen centered Portal (`z=50`) | Practice Mode Picker -> `Quiz (MCQ)` or single-word `Practice` | `Exit` button (no hardware-back hook verified) | `QuizScreen.tsx` |
| 2i | ├─ **Flashcard Practice** | Full-screen Portal (`z=50`) + Summary | Practice Mode Picker -> `Flashcards` | `Exit` (confirm modal if reviewed >=1) / `Done` | `PracticeFlashcardScreen.tsx` |
| 2j | └─ **AI Story Generator & Reader** | Custom Portal Modal (`z=50`) | `Create Story` CTA on Saved Words | `X` (loading/error) / `Close` footer | `StoryModal.tsx` |
| 3 | **Settings Home (Tab 2)** | Primary Tab | BottomNav "Settings" or swipe left | Switch tab | `SettingsTab.tsx` |
| 3a | ├─ Server | Settings Sub-page | Tap "Server" row | `<- Server` Back / HW Back? | `SettingsTab.tsx` |
| 3b | │  └─ Status Legend Sheet | `BottomSheet` (`z=60/70`) | Info `(i)` button top-right | Close / X / Esc / `popstate` | `SettingsTab.tsx`, `BottomSheet.tsx` |
| 3c | ├─ Reminders | Settings Sub-page | Tap "Reminders" row (`Change` -> opens `ReminderSectionsSheet`) | `<- Reminders` Back | `SettingsTab.tsx` |
| 3d | │  └─ Android Notification Channel | System OS Intent | `Sound & Vibration` -> `Configure` (`configureSound`) | OS Back | Native Android Settings (`VocoNotificationPlugin.java`) |
| 3e | ├─ Daily Schedule | Settings Sub-page | Tap "Daily Schedule" row | `<- Daily Schedule` Back | `SettingsTab.tsx` |
| 3f | │  ├─ Reliability Checklist Sheet | `BottomSheet` (`z=60/70`) | "Keep Alarms Reliable" trigger button | `Got it` / X / Esc / `popstate` | `ReliabilityBottomSheet.tsx` |
| 3g | │  └─ Morning Note Images Picker | Inline section inside Daily Schedule | Scroll down inside Daily Schedule | OS file picker / Confirm remove | `MorningNoteImagesSettings.tsx` |
| 3h | ├─ App Themes | Settings Sub-page | Tap "App Themes" row (or Palette icon in `Header`) | `<- App Themes` Back | `SettingsTab.tsx`, `Header.tsx` |
| 3i | ├─ Data & Backup | Settings Sub-page | Tap "Data & Backup" row | `<- Data & Backup` Back | `SettingsTab.tsx`, `BackupControls.tsx` |
| 3j | │  └─ Bulk Add Modal | Custom Portal (`z=50`, `variant="modal"`) | "Add Text / Bulk words" tile | Close / X (no Esc/`popstate`) | `BulkAddModal.tsx`, `BulkAddPanel.tsx` |
| 3k | └─ Device & Battery | Settings Sub-page | Tap "Device & Battery" row | `<- Device & Battery` Back | `SettingsTab.tsx` |
| 4 | **Morning Note Carousel** | Full-screen Portal Overlay (`z=50`) | Daily Schedule `Preview` button OR tapping persistent Morning Note notification (`EXTRA_OPEN_MORNING_NOTE=true`) | Top-right `X` / HW Back? (check: button `onClose`) | `MorningNoteScreen.tsx` |
| 4a | └─ **Morning Image Lightbox** | Full-screen Pinch-Zoom Portal (`z=60`) | Expand button or tap image slide inside Carousel | Close `X` / double-tap zoom | `MorningImageLightbox.tsx` |
| 5 | **Native Word Flashcard Popup** | Android `AppCompatActivity` (`Theme.Voco.QuizDialog`) | Tap any reminder / strict word / strict summary notification | Tap outer scrim / top-right icon (`btn_dismiss_x`) / OS Back / `Close` button when 1 left | `VocoQuizDialogActivity.java`, `activity_voco_quiz_dialog.xml` |
| 6 | **Android Notifications** | OS Notification Shade | Alarms (`PRACTICE_REMINDER`, `SCHEDULE_START/END`) or `Test` button | Swipe (only non-strict) or Solve (`VocoQuizDialogActivity`) / Open Morning Note | `VocoAlarmScheduler.java`, `VocoStrictReminderService.java` |

---

## 2. Design System Tokens

### 2.1 Typography
- **Web Font Family (`index.html:12`, `tailwind.config.js`, `src/index.css:47`):**
  - Primary: `'Inter'`, loaded via Google Fonts (`wght@300..800`).
  - Fallback stack: `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`.
  - **Devanagari (Hindi):** No dedicated Hindi font is loaded (`Noto Sans Devanagari` is NOT bundled); renders via Android/OS fallback font (`Noto Sans Devanagari` / system fallback).
- **Web Type Scale Observed:**
  - Page / App title (`Header`): `text-lg` (`18px`), `font-bold` (`700`), `tracking-tight`.
  - Flashcard front word (`PracticeFlashcardScreen`, `QuizScreen`): `text-3xl sm:text-4xl` (`30px–36px`), `font-extrabold` / `font-bold`, `tracking-tight`.
  - Card headers / Section titles: `text-base` (`16px`) or `text-sm` (`14px`), `font-bold` (`700`).
  - Form inputs / body copy / meaning text: `text-sm` (`14px`), `text-[15px]` (`PracticeFlashcardScreen` back meaning, `StoryModal` story copy), `leading-relaxed`.
  - Micro-labels / caps eyebrows (`MEANING (ENGLISH)`, `ADD TO SECTION`, `WORDS LIST`, `SYSTEM ARCHITECTURE`): `text-[11px]` or `text-xs` (`12px`), `font-bold`/`font-semibold`, `uppercase tracking-wider`.
  - Micro badges / subtitle counts: `text-[10px]` / `text-[11px]`.
- **Android Native Type Scale (`activity_voco_quiz_dialog.xml`):**
  - `text_word`: `28sp`, `bold`, `allCaps` (uppercased in Java `L256`).
  - `text_question` & `text_back_meaning` & `btn_bottom_action`: `14sp`, `bold` (question & meaning & button).
  - `text_back_hindi`: `13sp`, normal weight.
  - `text_back_example`: `12sp`, `italic`.
  - Flip hint pill (`Front`): `12sp`, `bold`. Flip back hint (`Back`): `11sp`.
  - Pending badge: `11sp`, `bold`; Pending sub-badge: `10sp`. Header tag pill & section labels (`ENGLISH MEANING`, `HINDI MEANING`, `EXAMPLE`): `10sp`, `bold`.

### 2.2 Color Tokens & All 8 Themes (`src/services/theme.ts` vs `VocoTheme.java`)

Every web theme sets 15 CSS custom properties on `document.documentElement` (`src/services/theme.ts`), plus `--voco-card-bg` (alias of `--voco-bg-surface`) and `--voco-card-border` (alias of `--voco-border-subtle`), and toggles `dark` class on `<html>` alongside `data-theme="<id>"`.

| Theme ID (`isDark`) | `--voco-bg-page` | `--voco-bg-card` | `--voco-bg-surface` | `--voco-bg-surface-hover` | `--voco-border` | `--voco-border-subtle` | `--voco-text-primary` / `secondary` / `muted` | `--voco-accent` / `hover` / `soft` / `border` |
|---|---|---|---|---|---|---|---|---|
| **`clean-light`** (`false`) | `#F8FAFC` | `#FFFFFF` | `#F1F5F9` | `#E2E8F0` | `#CBD5E1` | `#E2E8F0` | `#0F172A` / `#334155` / `#64748B` | `#6554F5` / `#5243E4` / `#EEF2FF` / `#C7D2FE` |
| **`midnight`** (`true`) | `#121318` | `#1B1D25` | `#222530` | `#2A2E3C` | `#3E4452` | `#2E3341` | `#F1F1F5` / `#C8CADB` / `#A5A8B5` | `#8875F5` / `#7562EB` / `rgba(136,117,245,0.15)` / `rgba(136,117,245,0.3)` |
| **`rose`** (`false`) | `#FFF1F2` | `#FFFFFF` | `#FFE4E6` | `#FECDD3` | `#FDA4AF` | `#FECDD3` | `#881337` / `#9F1239` / `#BE123C` | `#E11D48` / `#BE123C` / `#FFE4E6` / `#FDA4AF` |
| **`nature`** (`false`) | `#F0FDF4` | `#FFFFFF` | `#DCFCE7` | `#BBF7D0` | `#86EFAC` | `#BBF7D0` | `#14532D` / `#166534` / `#15803D` | `#16A34A` / `#15803D` / `#DCFCE7` / `#86EFAC` |
| **`ocean`** (`false`) | `#F0F9FF` | `#FFFFFF` | `#E0F2FE` | `#BAE6FD` | `#7DD3FC` | `#BAE6FD` | `#0C4A6E` / `#0369A1` / `#0284C7` | `#0284C7` / `#0369A1` / `#E0F2FE` / `#7DD3FC` |
| **`sunset`** (`false`) | `#FFFBEB` | `#FFFFFF` | `#FEF3C7` | `#FDE68A` | `#FCD34D` | `#FDE68A` | `#78350F` / `#92400E` / `#B45309` | `#D97706` / `#B45309` / `#FEF3C7` / `#FCD34D` |
| **`lavender`** (`false`) | `#FAF5FF` | `#FFFFFF` | `#F3E8FF` | `#E9D5FF` | `#D8B4FE` | `#E9D5FF` | `#581C87` / `#6B21A8` / `#7E22CE` | `#9333EA` / `#7E22CE` / `#F3E8FF` / `#D8B4FE` |
| **`amoled`** (`true`) | `#000000` | `#000000` | `#0D0D11` | `#18181D` | `#2A2A34` | `#1A1A22` | `#FFFFFF` / `#D4D4D8` / `#A1A1AA` | `#A855F7` / `#9333EA` / `rgba(168,85,247,0.16)` / `rgba(168,85,247,0.35)` |

#### Scoped CSS Attribute Overrides (`src/index.css:103-221`)
Because many older components use static Tailwind classes (`bg-white`, `bg-slate-50`, `text-slate-900`, `bg-[#6554F5]`, `bg-indigo-50`), `[data-theme]` attribute selectors in `index.css` force-remap those classes to `var(--voco-*)`. However:
- `.text-slate-950`, `.bg-indigo-100/200`, `.text-indigo-*`, `.border-indigo-*`, `.bg-emerald-*`, `.bg-rose-*`, `.bg-amber-*`, `.bg-blue-*`, `.bg-sky-*`, and dark-mode hardcoded hex values (`dark:bg-[#15171E]`, `dark:border-[#30333E]`, `#28C995`) are **NOT** remapped.
- In `midnight` theme, `.dark` custom `zinc` scale in `tailwind.config.js` maps `950:#1B1D25, 900:#222530, 850:#2E3341, 800:#3E4452, 700:#4F5568, 600:#6B6E80, 500:#A5A8B5, 400:#8B8E9C, 300:#C8CADB, 200:#E2E4EC, 100:#F1F1F5, 50:#FAFAFD`.

#### Native vs. Web Theme Drift (`VocoTheme.java` vs `theme.ts`)
Exact hex drift exists in 5 themes between web UI (`theme.ts`) and Android flashcard popup (`VocoTheme.java`):
- **`clean-light`**: web `bgSurface=#F1F5F9` vs native `bgInner=#F8FAFC`, `bgExample=#F1F5F9`.
- **`midnight`**: native `accentSoft=#2A2744` (opaque) / `accentBorder=#4B427E` vs web `rgba(...)`.
- **`nature`**: web `bgSurface=#DCFCE7`, `border=#86EFAC`, `textMuted=#15803D` vs native `bgInner=#F4F6F0`, `bgExample=#E8ECE1`, `border=#CBD5C0`, `textMuted=#4D7C0F`.
- **`sunset`**: web `accent=#D97706`, `textPrimary=#78350F` vs native `accent=#EA580C`, `accentSoft=#FFEDD5`, `textPrimary=#7C2D12`, `border=#FDE68A`.
- **`lavender`**: web `bgSurface=#F3E8FF`, `border=#D8B4FE` vs native `bgInner=#FAF5FF`, `border=#E9D5FF`.
- **`amoled`**: web `bgCard=#000000`, `bgSurface=#0D0D11`, `border=#2A2A34` vs native `bgCard=#050508`, `bgInner=#101015`, `bgExample=#16161D`, `border=#333344`, `accentSoft=#27183C`.

### 2.3 Spacing, Radii, Shadows, Z-Index, and Motion
- **Shell Geometry (`src/index.css:31-65`):**
  - Root locked: `html, body, #root { position: fixed; inset: 0; height: 100dvh; overflow: hidden; overscroll-behavior: none; }`.
  - Safe areas: `--sat: env(safe-area-inset-top, 0px)`, `--sab: env(safe-area-inset-bottom, 0px)`, `--sal`, `--sar`. `--header-content-h: 56px`.
  - Page container max-width: `max-w-lg` (`512px`, `App.tsx` / `BottomSheet`) or `max-w-xl` (`576px`, `MorningNoteScreen`) or `max-w-md` (`448px`, `QuizScreen`, `PracticeFlashcardScreen`, `EditWordModal`, `BottomSheet` default).
- **Border Radii (`tailwind.config.js` overrides defaults!):**
  - Note: `tailwind.config.js` overrides Tailwind's built-in `2xl` and `3xl`: `rounded-2xl` = `16px` (`1rem`), `rounded-3xl` = `20px` (`1.25rem`).
  - Inputs / inner panels / secondary buttons: `rounded-xl` (`12px`). Main cards: `rounded-2xl` (`16px`) or `rounded-3xl` (`20px`, `MorningNoteScreen`, `PracticeFlashcardScreen`). Pills / badges: `rounded-full`.
- **Elevation / Shadows (`tailwind.config.js`):**
  - `shadow-card`: `0 1px 3px 0 rgba(0,0,0,0.04), 0 1px 2px -1px rgba(0,0,0,0.03)`.
  - `shadow-card-hover`: `0 4px 12px 0 rgba(0,0,0,0.06), 0 2px 4px -1px rgba(0,0,0,0.04)`.
  - `shadow-elevated`: `0 8px 24px -4px rgba(0,0,0,0.08), 0 4px 8px -2px rgba(0,0,0,0.04)`.
  - Sheets/Modals: `shadow-2xl`, `bg-black/55` or `bg-slate-900/60 dark:bg-black/85` with `backdrop-blur-sm` (note: blurred background clearly visible in screenshots `04`, `05`, `09`, `11`, `12`, `18`, `22`, `26`, `31`).
- **Z-Index Layers:**
  - `z-20`: `BottomNav` / `Header` / subheaders
  - `z-30`: `WordList` sticky multi-select toolbar
  - `z-40`: Swipeable `Header` / `Undo` toast (`WordList` uses `z-50` or `z-40` above `BottomNav`)
  - `z-50`: Centered Modals (`EditWordModal`, `BulkAddModal`, `StoryModal`, `QuizScreen`, `PracticeFlashcardScreen`, `MorningNoteScreen`)
  - `z-60 / z-70`: Default `BottomSheet` overlay & sheet (`Settings` legend, `ReliabilityBottomSheet`, `PracticeModePickerSheet`), `MorningImageLightbox` (`z-60`)
  - `z-70 / z-80`: `ReminderSectionsSheet`
  - `z-80 / z-90`: `SectionPickerField` sheet (stacks cleanly above `BulkAddModal` `z-50`!).
- **Motion & Keyframes (`src/index.css:245-435`):**
  - `fadeIn` (`150ms ease-out`), `fadeInUp` (`250ms ease-out`, `translateY(8px)->0`).
  - `.slide-viewport.is-animating` (`280ms cubic-bezier(0.35, 0, 0.2, 1)`).
  - `sheetFadeIn` (`180ms ease-out`), `sheetSlideUp` (`220ms cubic-bezier(0.16, 1, 0.3, 1)`).
  - `.voco-flashcard-inner`: 3D CSS `rotateY(180deg)` transition `320ms cubic-bezier(0.22, 1, 0.36, 1)`.
  - `flashcardSlideFromRight` / `flashcardSlideFromLeft`: `200ms cubic-bezier(0.22, 1, 0.36, 1)`.
  - `MorningNoteScreen` carousel: `220ms cubic-bezier(0.22, 1, 0.36, 1)`.
  - Android native flip (`VocoQuizDialogActivity`): sequential `180ms` Accelerate (`0->90deg`) + `180ms` Decelerate (`-90->0deg`) = `360ms`, camera distance `8000f * density`.
  - `@media (prefers-reduced-motion: reduce)` (`index.css:409-435`): disables listed CSS animations and `.voco-flashcard-inner` 3D transition.
  - **Dead Animation Classes Referenced in JSX:** `animate-scale-in` (`StoryModal.tsx`) and `animate-slide-up` (`WordList.tsx` bottom sheet) are used in markup, but have **no `@keyframes` definition** in `src/index.css`.

---

## 3. Shared Components & Patterns Inventory

| Component | Role / Usage | Styling Mechanism | Key Visual Specs | Audit Notes |
|---|---|---|---|---|
| `BottomSheet.tsx` | Shared responsive sheet (`max-w-md` default, bottom sheet mobile / centered `sm:rounded-2xl` desktop) | Pure `var(--voco-*)` inline styles | Drag handle pill (`w-10 h-1`), header + optional subtitle, `44x44` X btn, optional footer, `zIndexOverlay/Sheet`, Escape + body lock + `popstate` | **Reference gold-standard overlay**. Used by 5 callers (`SectionPickerField`, `ReminderSectionsSheet`, `ReliabilityBottomSheet`, `PracticeModePickerSheet`, `SettingsTab` Legend), but bypassed by 4 other modals (`WordList` sheets, `BulkAddModal`, `EditWordModal`, `StoryModal`). |
| `FormattedMeaning.tsx` | Parses `**bold**` spans cleanly across meanings/examples | Inherits color + bold weight `font-semibold`/`font-bold` | Prevents duplicate word-prefix rendering | Cleanly reused in `WordList`, `QuizScreen`, `PracticeFlashcardScreen`, `StoryModal`. |
| `SectionPickerField.tsx` | Multi-section picker button + `BottomSheet` | Pure `var(--voco-*)` + `BottomSheet` | Trigger `min-h-[44px] rounded-xl`; locked "All Words" row + multi-select rows (`min-h-[48px]`) + inline "+ Create new section" (`MAX_SECTION_NAME_LENGTH=30`) | "Clear selection" link (`~20px` tall) & inline create form `rounded-lg` deviate from `rounded-xl`. |
| `BulkAddPanel.tsx` | Dual-mode (`inline` vs `modal`) bulk word importer | Mixed `var(--voco-*)` + Tailwind semantic `rose/amber/emerald/purple/sky` | Textarea (`5` inline / `6` modal rows), live batch-of-3 progress bar (`h-2`), failure breakdown badges, `min-h-[46px]` CTAs | Uses `--voco-bg-surface` on `--voco-bg-card` properly; action buttons exceed `44px`. |
| `BulkAddModal.tsx` | Portal wrapper for `BulkAddPanel` in `Data & Backup` | Pure `var(--voco-*)` + `bg-black/55` | `max-w-lg`, `rounded-t-2xl sm:rounded-2xl`, `max-h-[92dvh]`, `44x44` close btn | **Bypasses `BottomSheet`**, missing Escape-key, scroll lock, and `popstate` back close. |
| `EditWordModal.tsx` | Word editor form (Word, Simple Meaning, Example, Hindi Meaning, Hindi Example) | Legacy hardcoded `slate/zinc/#6554F5` (**zero `var(--voco-*)`**) | Centered `max-w-md rounded-2xl p-6`, 1 `<input>` + 4 `<textarea>` | Small touch targets (`24x24` `X` btn, `~36px` Cancel/Save), ignores custom themes completely. |
| `PracticeModePickerSheet.tsx` | Chooses `Quiz (MCQ)` vs `Flashcards` + `Shuffle words` toggle | Pure `var(--voco-*)` + `BottomSheet` | Disables MCQ if `< 4` words (`Needs at least 4 saved words`), selected card gets accent border & tint | Clean `44px+` controls; crisp visual hierarchy (`12_practice_mode_picker_sheet.png`). |
| `StorageStatusIndicator.tsx` | Legacy persistence bar (`Saved`/`Saving`/`Error`) | Hardcoded `white/zinc-950/slate/emerald/indigo/rose` | Compact status bar | **DEAD CODE** — imported nowhere in `src/`. |
| `Header.tsx` | Persistent top bar (`56px + safe-top`) | CSS vars + Tailwind emerald/amber/rose/slate status chip | `36x36` square gradient/accent brand icon, Title + word count subtitle, `36x36` Palette theme shortcut, Pill status indicator (`Online 287ms` / `Offline`) | Theme button (`w-9 h-9` = 36px) slightly under `44px`. |
| `BottomNav.tsx` | Fixed bottom tab bar (`3 tabs`: Add Words, Saved Words + count badge, Settings) | Mixed `--voco-*` + hardcoded dark accent `#8875F5`/`#6554F5` active tint | Active icon wrapped in soft pill (`px-3 py-1 rounded-full`), count badge overlapping Saved Words icon | Clean `48px+` tap regions; active label colors do not adapt cleanly to custom non-purple themes (`Rose`, `Nature`, `Ocean`, `Sunset`) except via CSS var/dark class mismatch. |
| Icons (`lucide-react` vs Emojis) | Mixed icon system | `lucide-react` stroke icons (`w-3.5` to `w-7`) paired with Unicode emojis | Emojis appear in UI: `📖` (Create Story button, Native Quiz tag pill), `✨` (Sparkles + native emoji mix), `🇮🇳` (`QuizScreen` Hindi feedback flag), `💡` (Story reader tip), `👆` (Native flip prompt) | Minor visual tone clash between crisp `lucide-react` UI and platform-rendered emoji glyphs. |

---

## 4. Screen-by-Screen UI Breakdown (Verified Against Screenshots)

All Clean Light screenshots plus Midnight Dark (`38`–`41`), AMOLED (`42`–`44`), and Native Android (`34`–`37`) are stored in `design-audit/screenshots/`.

### Tab 0: Add Words (`01`, `02`, `03`, `04`, `05`, `33`, `38`, `42`)
- **Card 1 — Add Words (`AddWordForm.tsx`):**
  - Header dot + bold title.
  - 3-way segmented switch: `AI` (`Sparkles` icon), `Manual` (`Tag` icon), `Bulk` (`ListPlus` icon). **Observed (`01`):** Short concise labels (`AI`, `Manual`, `Bulk`) fit comfortably on the phone screen without wrapping.
  - `ADD TO SECTION` label + `SectionPickerField` showing `[All Words]` badge + `"Optional: pick section"` or `"+ Empty Group"` + `"Clear selection"` action (`04_add_words_section_picker_sheet.png`, `33_header_offline_state.png`).
  - **AI Mode (`01`):** Single `English Word` input (`rounded-xl`) + primary CTA `+ Add Word` (dimmed purple `#6554F5/50` when empty). Inline error bar appears inside Card 1 when offline/API fails (`33_header_offline_state.png`: `"Backend unavailable. Please try again. [Retry]"`).
  - **Manual Mode (`02`):** 5 stacked fields: `English Word`, `Meaning`, `Example Sentence (Optional)`, `Hindi Meaning (Optional)`, `Hindi Example (Optional)`, plus `Save Word` CTA.
  - **Bulk Mode (`03`):** Renders `BulkAddPanel variant="inline"` with `WORDS LIST` eyebrow, `0 words` pill badge, 5-row textarea (`"One word per line or comma-separated (up to 100 words at a time)..."`), and `+ Add Words` CTA. Notice when `Empty Group` is selected (`31` shows `"Add Words to Empty Group"`), CTA reflects target section dynamically.
- **Card 2 — Practice Reminders (`ReminderControls.tsx`):**
  - Title + status pill (`Stopped • 1 min` or active countdown).
  - Row of 2 buttons: `[Bell] Start` (accent fill) and `[Send] Test` (neutral surface).
  - Interactive word-source strip (`Words: All Words (6) [Change words]`) opening `ReminderSectionsSheet` (`05_reminder_sections_sheet.png`).
  - `Reminder Interval` label + right-aligned `Selected: 1 min` + wrap grid of 7 preset pills (`1m`, `2m`, `3m`, `5m`, `10m`, `15m`, `30m`) + inline custom number input (`min`). **Observed (`01`):** Custom `1 [min]` wraps cleanly onto row 2. **Observed (`38`, `42`):** Renders high contrast in Midnight (`#1B1D25` card on `#121318`) and AMOLED (`#000000` card on `#000000` with `#2A2A34` hairline border).

### Tab 1: Saved Words (`06`–`11`, `39`, `43`)
- **Top Section Strip (`06`):** Horizontal scrollable pill strip (`All Words 6`, custom chips `Daily Favorites 3 ⋮`, `+ New Section`). Active pill fills with accent `#6554F5`. Note in `10_saved_words_empty_section.png` the last pill slightly clips at right edge inviting horizontal scroll.
- **Section Subheader + Search + Primary CTAs (`06`):**
  - Section title + count badge + `36x36` Three-dot menu button (`⋮`).
  - Rounded search bar (`Search All Words...`).
  - Full-width gradient purple CTA `✨ Practice All Words (6)` (`from-[#6554F5] to-[#7B68EE]`) + outlined `📖 Create Story` button (`disabled` cooldown banner `Create another story in MM:SS` shown in `19`/`39`/`43`).
- **Word Card (`06`, `19`):**
  - Outer card (`rounded-2xl`) contains header row (Word bold + Speaker TTS + Calendar date + `[?] Practice` pill + Tag/Edit/Trash icon actions) + section tag chips below title + inner inset container (`bg-surface`) split by hairline dividers into `MEANING (ENGLISH)` (with `[Refresh]` button), `अर्थ (HINDI)` (or italic `"No Hindi translation yet"` + `Generate Hindi` action seen on `LegacyE2EWord` in `19`), and `EXAMPLE` italic quote. **Visual issue observed (`06`, `19`):** Card header icon buttons (`Tag`, `Pencil`, `Trash2`) sit very compactly without `44px` hitboxes, and when multi-word metadata wraps (`Eloquent` in `06`), Date wraps onto line 2 while `Serene` stays on line 1.
- **Multi-select (`08`):** Sticky glassmorphic top toolbar (`X 1 word | Select All | [Folder+] | [Trash Delete]`), radio/check circle added left of every word title, selected card highlighted with purple border ring.
- **Custom Three-dot Sheets (`07`, `09`) & Edit Word (`11`):**
  - `07` (`All Words options`) offers summary count + `"Select Words"` + `"Create New Section"`. `09` (`Daily Favorites`) offers `Merge`, `Rename Section`, `Delete Section` (rose danger tint).
  - `11_edit_word_modal.png` renders centered white card even if app dark/custom theme is active (`EditWordModal` ignores CSS tokens, tight `24x24` `X` top-right).
- **Empty Section State (`10`):** Centered dashed/card empty box with folder icon, `"No words in “Empty Group”"`, and helpful instruction copy.

### Practice Sessions & AI Story (`12`–`19`, `41`)
- **Practice Mode Picker (`12`):** BottomSheet displaying `Quiz (MCQ)` (with muted disabled copy `"Needs at least 4 saved words"` when section `< 4`), `Flashcards` (selected with accent border & circle check), `Shuffle words` toggle row, and full-width `Start practice` CTA.
- **MCQ Practice (`13`, `14`, `41`):**
  - Centered floating card (`max-w-md rounded-3xl`) over blurred scrim (`0.5/0.85`): top bar `<- Exit` + `WORD 1 OF 6` purple pill + thin progress bar (`h-1.5`/`h-2`).
  - Big centered word + Speaker icon + `"Choose the meaning that best describes this word:"`.
  - 4 option buttons (`A`–`D` letter badges inside `rounded-xl`). Disabled bottom button reads `Select an Answer`; changes to `Check Answer` once chosen (`41` Midnight looks sharp!).
  - **Feedback (`14`):** Selected wrong option turns rose (`#F43F5E` badge + rose tint border); true answer turns emerald (`#10B981` badge + `CheckCircle`); feedback card reveals `CORRECT ANSWER` + `🇮🇳 HINDI MEANING` + separate `📖 EXAMPLE IN CONTEXT` card + 2-button footer (`Try Again` | `Next Word ->`). Note on 800px phone height, feedback fits cleanly without clipping, though long definitions scroll inside the card (`max-h-[90vh]`).
- **Flashcard Practice (`15`–`17`):**
  - **Front (`15`):** Full-viewport layout (`safe-top` / `safe-bottom`): top `<- Exit` + `CARD 1 OF 3` pill + progress bar; tall white 3D-flip card (`rounded-3xl`, subtle elevation) showing subtle top section label (`Daily Favorites`), large centered word (`Eloquent`), pill `Pronounce` button, bottom pill `Tap to reveal meaning`; footer shows `< Back` + `"Swipe left to skip • right for previous"`.
  - **Back (`16`):** Word + `"Tap to flip"` header inside card -> `MEANING`, `HINDI MEANING`, inset `EXAMPLE` box; bottom renders two large equal-width rating buttons (`Still learning` outline | `Got it` accent fill) above `< Back` footer. **Visual note:** Large empty vertical void below `EXAMPLE` inside fixed/tall flashcard box when definitions are short.
  - **Summary (`17`):** Clean centered completion card: Accent check icon box -> `Session Complete` -> `Daily Favorites • 3 cards reviewed` -> emerald 100% stacked breakdown bar -> metric table (`Got it`, `Still learning`, `Skipped` with percentages) -> primary `Practice all again` + secondary row (`Switch to Quiz` | `Done`).
- **AI Story Modal (`18` progress + `35`/`36` blurred reader background):**
  - Bottom-up/centered modal (`rounded-t-2xl sm:rounded-2xl`) showing `"Writing your story..."`, book icon badge, `"Creating your story..."`, giant `3%` accent readout, thin progress track, and stage copy.
  - *(Note: `19_story_reader_tooltip.png` stayed on the Saved Words cooldown screen due to Render IP cooldown + Capacitor native fetch hook order overriding pre-document `window.fetch`, so the live Story Reader + interactive bold-word tooltip were observed behind `35`/`36` in dim backdrop rather than isolated full-opacity in `19`; `StoryModal.tsx` lines inspected show pill chips `"X of Y words included"` emerald badge, tip banner `"💡 Touch any bold word to view its saved meaning"`, prose paragraphs with clickable underlined/indigo spans, and bottom floating tooltip card).*

### Settings (`20`–`32`, `40`, `44`)
- **Settings Home (`20`, `40`, `44`):** Clean single grouped list card (`rounded-2xl`) inside `#F8FAFC` / `#121318` / `#000000`:
  - Top quick-status pill bar (`• Online • 287ms` left | `🔔 Stopped` right).
  - 6 divider-separated rows (`Server`, `Reminders`, `Daily Schedule`, `App Themes`, `Data & Backup`, `Device & Battery`), each with `36x36` rounded-xl tinted icon box, bold title, 1-line live summary subtitle, and right chevron `>`; footer `"Voco Vocabulary • v1.2.0"`.
- **Sub-pages (`21`–`32`):** Consistent `<- <Page Name>` subheader with right status badge/pill (`(i)`, `Stopped`, `Off`, `Clean Light`, `6 Words`, `Ready`):
  - **Server (`21`, `22`):** Architecture diagram (`Phone -> Server -> AI`) + `Online • 287ms` badge + `Check Status` button; `SLEEP SCHEDULE (FREE CLOUD TIER)` 3-step visual flow; 3 metric tiles (`Response`, `Running`, `Last Check`). Tapping `(i)` opens clean `Status Legend` `BottomSheet` (`22`).
  - **Reminders (`23`):** `PRACTICE CYCLE` 4-step visual box -> 7 interval chips (`1m..30m` — lacks custom input here unlike Tab 0 `ReminderControls`!) -> Full-width `▶ Start Practice Reminders` -> 3 action rows (`Sound & Vibration -> Configure`, `Reminder words -> Change`, `Strict Reminder Mode -> Toggle`).
  - **Daily Schedule (`24`, `25`, `26`):** `24H TIMELINE` visual bar (`12 AM .. 12 AM`) -> `Automatic Daily Schedule` toggle card + embedded `Uses: All Words (6 words) [Change]` row + time pickers when enabled -> `Morning Note` card (`Preview` button, `Notification Title` 60-char input, `Morning Note Text` 500-char textarea, `{words}`/`{end}` placeholder hint chips, `Images` 3-column grid `2 of 30` + `Add images` dashed tile + per-card `<` / `>` / Trash `X` + `Check images` + `Shuffle images each morning` checkbox) -> `Keep Alarms Reliable` button (`26` opens 3-step `ReliabilityBottomSheet` with permission badges `OK` / `Fix` and OEM Autostart callout).
  - **Morning Note Carousel (`27`, `28`):** Top compact header (`☀️ MORNING NOTE` | `44x44` `X` close). Slide 1 (`27`): vertically centered card with `Sunday, Dec 6, 2026`, `Daily Schedule` pill, title, custom text. Note with short text (`"Unsaved preview text check!"`), large blank space sits above/below card. Slide 2 (`28`): Full-height card framing image (`Portrait`) cleanly with subtle `Good morning | Sun, Dec 6` caption bar and bottom-right expand (`Maximize2`) icon button; dot indicators + `< Back` / `Next >` pill buttons.
  - **App Themes (`29`):** Vertical stack of 8 theme cards, each previewing 4 color-swatch dots in a capsule (`page`, `card`, `accent`, `textPrimary`), title, 1-line description, and `✓ Active` / `Light` / `Dark` pill badge.
  - **Data & Backup (`30`, `31`):** `Local Storage (Ready)` card -> `Include Morning Note images` checkbox card (`2 images • ~28 KB in backup`) -> 3-column action tiles (`Export`, `Import`, highlighted `Add Text`) -> `Add Text` opens `BulkAddModal` (`31`).
  - **Device & Battery (`32`):** 3-row checklist card (`Notifications Allowed`, `Exact Alarms Allowed`, `Battery Unrestricted [Configure]`).

---

## 5. Navigation & Gesture Audit

- **Bottom Nav (`BottomNav.tsx`):** Fixed 3 tabs (`Add Words`, `Saved Words`, `Settings`). Horizontal swipe enabled on main `.slide-viewport` (`App.tsx`) using native touch tracking + `280ms cubic-bezier(0.35, 0, 0.2, 1)` slide transition.
  - **Known architectural pitfall observed during audit:** `.slide-viewport` keeps all 3 tabs mounted offscreen (`translateX`). Modals triggered inside inactive tabs are not isolated by route, and global selectors or portals remain in the React tree.
- **Morning Note Carousel (`MorningNoteScreen.tsx`):** Custom touch + mouse drag listener (`SWIPE_LOCK_PX` angle check `< SWIPE_MAX_ANGLE_DEG`, prevents edge rubber-banding on `idx === 0` or `maxIdx`, distance threshold OR quick-flick velocity threshold, `[data-no-swipe="true"]` exclusion). Uses 3-slot windowed DOM mounting (`|i - currentIndex| <= 1`) so 30 images never blow GPU texture budgets.
- **Practice Flashcards (`PracticeFlashcardScreen.tsx`):**
  - Tap card triggers CSS 3D `rotateY(180deg)` (`320ms`).
  - Horizontal drag (`deltaX`) lets user swipe left (Skip/Next) or right (Previous card), plus bottom `< Back` button.
- **Hardware Back Button & Scroll Locking:**
  - `BottomSheet.tsx` properly registers `popstate` history entries (`#voco-sheet`), `Escape` key handler, and locks `document.body.style.overflow = 'hidden'`.
  - **Inconsistency:** `BulkAddModal.tsx`, `EditWordModal.tsx`, `StoryModal.tsx`, and `WordList.tsx` inline sheets/dialogs do **NOT** push `popstate` or listen for `Escape` consistently (`EditWordModal` locks body overflow only; `BulkAddModal` lacks Escape, overflow lock, and `popstate`).

---

## 6. Native Android UI & Notifications (`VocoQuizDialogActivity` & `VocoAlarmScheduler`)

### 6.1 Notification Channels & Architecture (`VocoAlarmScheduler.java`)
All 5 channels and notifications share `smallIcon = R.drawable.ic_stat_voco` (white book vector) and `setColor(Color.parseColor("#4F46E5"))` — **not dynamically themed to `VocoTheme`**, and none include notification `addAction` buttons:

| Channel ID | Name | Importance | Sound / Vibration | Usage & IDs |
|---|---|---|---|---|
| `voco_reminders` | Voco Practice Reminders | `HIGH` | Default sound + `{0,300,150,300}` | Standard mode (`50000..99999`) or strict non-queue (`44405`) |
| `voco_strict_reminders` | Voco Strict Practice Reminders | `HIGH` | Default sound + `{0,300,150,300}` | Strict alerts (`70000..79999`, `MAX_VISIBLE=40`, `alert=true`) |
| `voco_strict_silent` | Voco Strict Practice (Silent) | `LOW` | Silent (`setSound(null)`) | Silent strict re-posts / overflow promotions / reconciles (`alert=false`) |
| `voco_strict_summary` | Voco Practice Summary | `LOW` | Silent (`setSound(null)`) | Group summary `44400` + `VocoStrictReminderService` foreground anchor (`SPECIAL_USE`) |
| `voco_schedule` | Voco Daily Schedule | `DEFAULT` | Default / vibration | Morning Note `44412` (`FLAG_NO_CLEAR \| FLAG_ONGOING_EVENT` when persistent) + End `44413` |

- **Observed Shade (`37_native_notification_shade.png`):** Shows grouped strict summary `"Voco • 2 unsolved - 2 shown • now"` expanding to `"Voco — Word Practice (Strict) 📚 What does..."`. Notice the system circular badge renders a blue slashed/generic silhouette or white `ic_stat_voco` against Material You surface depending on API level/launcher icon!
- **Copy Strings:**
  - Group Summary title: `"Voco — Practice Reminders (Strict)"`, content `"<N> unsolved - <V> shown[, <W> waiting]"`, optional `subText`: `"Paused - finish <K> word(s) to resume"`.
  - Word Notification title: `"Voco — Word Practice (Strict) 📚"` (or `"Voco — Practice Time! 📚"`), text: `"What does <WORD> mean?"`.

### 6.2 Native Flashcard Popup (`34`, `35`, `36`, `activity_voco_quiz_dialog.xml`)
- **Window & Sizing:** Transparent fullscreen scrim (`dimAmount = 0.50f` light / `0.65f` dark), outer card centered in `ScrollView`, width `min(0.92 * screenWidth, 420dp)`, `20dp` corner radius, `20dp` padding, `1.5dp` stroke.
- **Visual Details (`34`, `35`, `36`):**
  - **Bug #1 (`btn_dismiss_x` icon):** Uses `android:src="@drawable/ic_stat_voco"` (a small open-book notification icon tinted to `textMuted`) instead of an `X`/Close icon! Visually looks like a "book/note" button top-right (`34`, `35`, `36`) rather than Dismiss/Close.
  - **Bug #2 (Hardcoded Heads-Up / Fallback Copy):** `34`, `35`, `36` confirm `VocoTheme` cleanly skins outer card, inner flip card (`minHeight=190dp`, `radius=16dp`), `text_header_tag` (`VOCO FLASHCARD 📖`), flip hint pill, example container (`radius=12dp`), and full-width `46dp` primary `Next` / `Close` button across both `Clean Light` (`34`/`35`) and `AMOLED` (`36`).
  - **Missing Feature:** **Zero TTS (`TextToSpeech`)** button or logic exists inside `VocoQuizDialogActivity.java` (whereas web `PracticeFlashcardScreen`, `QuizScreen`, and `WordList` all offer instant pronunciation). Native `TextToSpeech` is only wired inside `VocoNotificationPlugin.java` (`speak`).
  - **Unused Legacy Drawables:** **10 of 17 `res/drawable/bg_*.xml` files** (`bg_btn_dont_remember`, `bg_btn_remember`, `bg_btn_secondary`, `bg_feedback_correct/incorrect`, `bg_quiz_badge_*`, `bg_quiz_option_*`) are dead leftovers from an earlier native MCQ popup and are never referenced.
  - **Unused Intent Extras:** `EXTRA_HINDI_EXAMPLE` is read into `hindiExample` (`L167`) but never bound to any view; `EXTRA_OPTIONS`, `EXTRA_CORRECT_INDEX`, `EXTRA_IS_TEST` are unused.

---

## 7. Accessibility & Ergonomics Audit

### 7.1 Sub-44px Touch Targets (Measured in Code)
| Component | Element | Observed Size | Recommended Fix |
|---|---|---|---|
| `EditWordModal.tsx` | Close `X` button (`p-1` + `w-4 h-4`) | **24 x 24 px** | Enforce `min-w-[44px] min-h-[44px]` |
| `EditWordModal.tsx` | Cancel & Save buttons (`py-2.5` + `text-xs`) | **~36-38 px tall** | `min-h-[44px]` |
| `BackupControls.tsx` | Banner dismiss `X` (`p-0.5` + `w-3.5 h-3.5`) | **18 x 18 px** | `min-w-[44px] min-h-[44px]` |
| `ReliabilityBottomSheet.tsx` | `"Open App Settings"` link button (`text-[11px]`, no padding) | **~16 px tall** | `min-h-[44px]` or full-row card action |
| `ReliabilityBottomSheet.tsx` | Steps 1-3 `"Fix"` pills (`px-3 py-1 text-xs`) | **~24 px tall** | `min-h-[44px]` or expand tap zone |
| `ReliabilityBottomSheet.tsx` | Footer `"Got it"` (`py-3 text-xs`) | **~40 px tall** | `min-h-[44px]` |
| `SectionPickerField.tsx` | `"Clear selection"` text button (`px-1 py-0.5 text-[12px]`) | **~20 px tall** | `min-h-[44px]` |
| `WordList.tsx` | Word card `Tag / Edit / Delete` (`p-1.5`), `Three-Dot` (`36x36px`), `Practice`, `Refresh` | **~26-36 px** | Expand hitboxes (`min-w-[44px] min-h-[44px]` or `::before` hit area like chip 3-dot `before:-inset-1.5`) |
| `Header.tsx` | Theme Palette shortcut (`w-9 h-9`) & Status pill | **36 x 36 px** | Expand hit target to `44x44` |
| `ReminderControls.tsx` & `SettingsTab.tsx` | Interval preset pills (`min-h-[36px]` / `py-2`) & backlog chips (`min-h-[36px]`) | **~32-36 px tall** | `min-h-[44px]` |
| `activity_voco_quiz_dialog.xml` | `btn_dismiss_x` (`28dp x 28dp`) | **28 x 28 dp** (`< 48dp` Material minimum) | Increase to `44dp–48dp` touch area |

### 7.2 Contrast, Font Scaling, Keyboard & ARIA
- **Contrast:** Clean Light `#64748B` muted text is used heavily for small `10px–12px` labels (`text-[10px]`, `text-xs`) on `#F8FAFC` and `#F1F5F9` backgrounds, visually reducing secondary-label emphasis compared to `#334155`. On custom pastel themes (`Rose`, `Nature`, `Ocean`, `Sunset`, `Lavender`), un-mapped semantic utility classes (`bg-indigo-50`, `text-amber-600`, `text-slate-400`) bypass theme pairing.
- **Large Font / `font_scale`:** Android native sub-badge auto-hides (`View.GONE`) if ellipsized on line 1 (`L320-325` of `VocoQuizDialogActivity.java`), gracefully avoiding ugly truncation. Web cards wrap via `flex-wrap`, though compact multi-row card headers (`Word + Speaker + Date + Practice + 3 icons`) reflow somewhat unevenly (`Eloquent` vs `Serene` in `06`).
- **Keyboard & Screen Reader Gaps:** `EditWordModal`, `BulkAddModal`, `StoryModal`, and `WordList` inline portals lack Escape key handlers and `aria-modal` / `popstate` parity with `BottomSheet`. `btn_dismiss_x` relies on book glyph visually while having `contentDescription="Close"`.

---

## 8. UX & Visual Design Weaknesses (Prioritized)

1. **Fragmented Modal Architecture (4 Distinct Systems):**
   - `BottomSheet.tsx` is clean, accessible, Escape/back-button aware, and theme-tokenized (`04`, `05`, `12`, `22`, `26`).
   - Meanwhile `EditWordModal` (centered light/dark hardcoded card), `BulkAddModal` (custom portal without Esc/back/scroll lock), `StoryModal` (custom bottom/centered portal using undefined `animate-scale-in`), and `WordList` (`createPortal` bottom sheets using undefined `animate-slide-up` + centered confirm/create boxes) all re-implement overlays inconsistently.
2. **Hardcoded Colors Breaking Multi-Theme Consistency:**
   - `EditWordModal`, `BackupControls` (3-tile Export/Import/Add Text grid), `WordList` word cards (`#6554F5`, `#15171E`, `bg-indigo-50/70`), `QuizScreen`, `StoryModal`, and `BottomNav` active tints assume purple/slate (`#6554F5` / `indigo`) instead of `var(--voco-accent)` / semantic theme tokens, clashing visibly in `Rose`, `Nature`, `Ocean`, `Sunset`, and `Lavender`.
3. **Web vs. Native Palette Drift (`theme.ts` vs `VocoTheme.java`):**
   - Native flashcard popup hex colors diverge from web tokens on `Nature`, `Sunset`, `Lavender`, `Midnight`, and `AMOLED` (see Section 2.2), and native notifications hardcode `#4F46E5` LED/icon accent regardless of theme.
4. **Native Popup UX Mismatches (`VocoQuizDialogActivity`):**
   - Top-right Close icon displays `ic_stat_voco` (an open book icon) instead of an `X` glyph (`34`, `35`, `36`).
   - Lacks TTS pronunciation (`Speaker`), whereas every web study view provides TTS.
5. **Visual Noise / Redundant Hierarchy on Sub-Screens:**
   - **Settings Home (`20`, `40`, `44`):** Top status capsule duplicates `Online • 287ms` already permanently shown in the top-right global `Header` chip immediately above it.
   - **Reminders UI Split:** `ReminderControls` (Tab 0) includes a custom numeric minute input (`min`), whereas `Settings -> Reminders` (`23`) omits custom minutes entirely (presets `1m..30m` only). Clicking `Start` on Tab 0 opens `ReminderSectionsSheet`, whereas `Settings -> Reminders` has separate `Change` and `Start Practice Reminders` buttons.
   - **Duplicate Bulk Word Entry:** Exists both in `Add Words -> Bulk` (`03`) and `Settings -> Data & Backup -> Add Text` (`30`, `31`), using `BulkAddPanel` with slightly different surrounding chrome.
   - **Card Geometry & Dead Space:** `MorningNoteScreen` text slide (`27`) floats as a small compact card in an expansive empty field for short notes, while `PracticeFlashcardScreen` (`15`, `16`) stretches to fill most of the viewport leaving large internal whitespace on short meanings.
6. **Legacy Dead Code / Undefined Styles:**
   - `StorageStatusIndicator.tsx` (unused), `10` unused `bg_*.xml` Android drawables, unused `animate-scale-in` & `animate-slide-up` classes, `hindiExample` read in Java but unrendered.

---

## 9. Behavior & Data Constraints Redesign MUST Preserve

Do **NOT** break these contracts when restyling or building new visual themes/layouts:

1. **Persistence Keys & IndexedDB (`idb` / `localStorage`):**
   - IndexedDB `'MyVocabularyDB'` stores: `'words'`, `'sections'`, `'word_sections'`, `'morning_images'`, `'morning_image_thumbnails'` (schema & export/import JSON backup backwards compatibility must remain untouched).
   - `localStorage`: `'voco_theme'` (exact 8 theme IDs `'clean-light' | 'midnight' | 'rose' | 'nature' | 'ocean' | 'sunset' | 'lavender' | 'amoled'`), `'voco_story_last_completed_timestamp'`, reminder/schedule settings keys.
2. **Native Bridge & Intent Contracts (`VocoNotificationPlugin` & `VocoAlarmScheduler`):**
   - Must sync selected theme ID (`VocoAlarmScheduler.setSelectedTheme`) so `VocoQuizDialogActivity` reads the same active theme.
   - Strict Mode queue contract: unbounded pending list, `MAX_VISIBLE = 40`, silent overflow promotion (`CHANNEL_STRICT_SILENT_ID`), group summary (`44400`), `VocoStrictReminderService` foreground anchor, backlog pause limit & summary counts (`N unsolved - V shown[, W waiting]`).
   - Morning Note persistent notification (`44412`, `FLAG_NO_CLEAR | FLAG_ONGOING_EVENT`, reconcile `44414` every 90s) launches `MainActivity` with `EXTRA_OPEN_MORNING_NOTE = "openMorningNote"` -> `MorningNoteScreen` MUST invoke `onOpened()` on mount so the persistent notification clears/marks read once opened.
3. **CRITICAL Native Java Coupling in `VocoTheme.applyToDialog` (`VocoTheme.java:205-341`):**
   - **View IDs required in `activity_voco_quiz_dialog.xml`:** `quiz_root_scrim`, `quiz_scroll`, `quiz_card_container`, `text_header_tag`, `text_pending_badge`, `text_pending_subbadge`, `btn_dismiss_x`, `layout_flip_card`, `layout_card_front`, `text_word`, `text_question`, `layout_card_back`, `text_back_meaning`, `layout_back_hindi`, `text_back_hindi`, `layout_back_example`, `text_back_example`, `btn_bottom_action`.
   - **Structural coupling #1 (L262-276):** `applyToDialog` styles **every direct child `LinearLayout` of `layout_card_front`** as the flip hint pill (background `accentSoft` + stroke + child index 0 text `accent`). Any extra direct `LinearLayout` inside `layout_card_front` will get styled as a pill!
   - **Structural coupling #2 (`styleLabelsRecursively`, L322-341):** Only sets muted label color on `TextView`s inside nested `LinearLayout`s whose exact trimmed string equals `"ENGLISH MEANING"`, `"HINDI MEANING"`, `"EXAMPLE"`, or contains `"flip back"`. Renaming those uppercase strings or changing container class to `ConstraintLayout`/`FrameLayout` breaks dynamic theming unless `VocoTheme.java` is updated in tandem!
4. **Test Selectors (`data-testid`) & ARIA:**
   - Preserve existing `data-testid` hooks verified in code: `reminders-change-words-button`, `practice-section-btn`, `practice-mode-card-quiz`, `practice-mode-card-flashcards`, `practice-mode-start-btn`, `flashcard-card`, `flashcard-got-it-btn`, `flashcard-still-learning-btn`, `flashcard-summary-screen`, `flashcard-summary-done-btn`, `flashcard-exit-btn`, `flashcard-confirm-leave`, `morning-note-screen`, `morning-note-carousel`, `morning-note-track`, `morning-note-slide-0`, `morning-note-x-btn`, `morning-note-next-btn`, `morning-note-images-section`.

---

## 10. Design Freedom Map

| Change Area | Freedom Level | Rationale / Guardrails |
|---|---|---|
| Colors, typography pairings (including Hindi Devanagari font import), radii, shadows, borders, surfaces, gradients | **HIGH / FREE** | Governed by CSS tokens (`theme.ts` / `index.css`) + `VocoTheme.java` (update both in sync to avoid drift). |
| Layout density, spacing, card anatomy, BottomNav style (e.g., floating pill vs docked), Header layout | **HIGH / FREE** | Keep `100dvh` fixed shell + `--sat/--sab` safe-area padding + keep `Add/Saved/Settings` 3-tab structure or update swipe handler cleanly. |
| Consolidating all overlays onto `BottomSheet.tsx` | **HIGH / RECOMMENDED** | Replaces `EditWordModal`, `BulkAddModal`, `StoryModal`, and `WordList` custom sheets while keeping existing props/callbacks & gains Escape/Back/`aria-modal`. |
| Visual redesign of `QuizScreen`, `PracticeFlashcardScreen`, `MorningNoteScreen` | **HIGH / FREE** | Keep `data-testid` attributes, 3-slot image windowing, and `MorningNoteScreen`'s `onOpened()` call intact. |
| Visual redesign of `activity_voco_quiz_dialog.xml` (shapes, spacing, real Close icon, TTS speaker button) | **MEDIUM** | Safe if required `@+id/*` remain or `VocoTheme.java` / `VocoQuizDialogActivity.java` are refactored cleanly to use explicit IDs instead of string-matching & child-type loops. |
| Notification small icon / accent / channels / strict counts / schedule triggers | **LOCKED / LOW** | Android notification icons must remain monochrome alpha masks; strict `MAX_VISIBLE=40`, ongoing/reconcile flags, and `openMorningNote` extra must stay intact. |

---

## 11. Recommended Architecture for Multiple Redesigns ("Style Packs")

To cleanly support multiple distinct visual aesthetics (e.g., Editorial Paper, Bento Minimal, Warm Daylight, High-Contrast OLED, Neo-Brutalist, etc.) **without breaking logic or duplicating JSX**:

1. **Split Color Palettes (`theme`) from Structural Style Tokens (`style`):**
   - Keep `voco_theme` controlling color variables (`--voco-bg-*`, `--voco-text-*`, `--voco-accent*`, plus add missing semantic variables `--voco-success*`, `--voco-danger*`, `--voco-warning*`, `--voco-info*`, `--voco-scrim`, `--voco-on-accent`).
   - Add orthogonal structural CSS variables on `:root` / `[data-style="<pack>"]`:
     - `--voco-radius-card`, `--voco-radius-control`, `--voco-radius-pill`
     - `--voco-border-width`, `--voco-shadow-card`, `--voco-shadow-elevated`
     - `--voco-font-display`, `--voco-font-sans`, `--voco-font-hindi` (`Noto Sans Devanagari` fallback)
2. **Eliminate Hardcoded Overrides in `index.css` & Legacy Modals:**
   - Migrate `EditWordModal`, `WordList` cards/sheets, `QuizScreen`, `StoryModal`, `BackupControls` 3-button grid, and `BottomNav` away from raw `bg-white`, `slate-*`, `indigo-*`, `#6554F5` onto the expanded semantic CSS tokens, then delete legacy `[data-theme]` class overrides in `src/index.css`.
   - Unify all dialogs/sheets onto `BottomSheet` (with centered desktop breakpoint) and define `@keyframes scaleIn` / remove dead `animate-slide-up` / `StorageStatusIndicator.tsx` + unused `bg_*.xml` drawables.
3. **Single Source of Truth for Native & Web Theme Tokens:**
   - Generate or mirror `VocoTheme.java` hex constants directly from `theme.ts` so `Clean Light`, `Midnight`, `Nature`, `Sunset`, `Lavender`, and `AMOLED` match web pixel-for-pixel, replace `btn_dismiss_x` drawable with a true Close `X` vector at `44dp+`, and replace string-matching in `VocoTheme.styleLabelsRecursively` with explicit view IDs (`label_english_meaning`, etc.).

---

## 12. Screenshot Coverage Index (`design-audit/screenshots/`)

| # | Filename | Theme | Screen / State | Key Visual Observation |
|---|---|---|---|---|
| 01 | [01_add_words_ai_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/01_add_words_ai_clean_light.png) | Clean Light | Add Words (AI mode + Practice Reminders) | Crisp alignment; preset interval wrap; subtle dimmed disabled CTA |
| 02 | [02_add_words_manual_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/02_add_words_manual_clean_light.png) | Clean Light | Add Words (Manual mode) | 5 stacked fields (`English Word`, `Meaning`, `Example`, `Hindi`, `Hindi Example`) |
| 03 | [03_add_words_bulk_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/03_add_words_bulk_clean_light.png) | Clean Light | Add Words (Bulk inline mode) | `0 words` pill + 5-row textarea + Add Words CTA |
| 04 | [04_add_words_section_picker_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/04_add_words_section_picker_sheet.png) | Clean Light | Add to Section `BottomSheet` | Locked `All Words` row + multi-select + `+ Create new section` |
| 05 | [05_reminder_sections_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/05_reminder_sections_sheet.png) | Clean Light | Reminder Words `BottomSheet` | Multi-section filter + word count & interval summary footer |
| 06 | [06_saved_words_list_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/06_saved_words_list_clean_light.png) | Clean Light | Saved Words List (`All Words`) | Section pills, search, Practice/Story CTAs, word cards (`Serene`, `Eloquent`) |
| 07 | [07_saved_words_three_dot_allwords_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/07_saved_words_three_dot_allwords_sheet.png) | Clean Light | All Words Options Sheet | Summary card + `Select Words` + `Create New Section` |
| 08 | [08_saved_words_multiselect.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/08_saved_words_multiselect.png) | Clean Light | Multi-select Mode | Sticky top bar (`1 word`, `Select All`, Batch Folder+, `Delete`) + purple ring |
| 09 | [09_saved_words_three_dot_custom_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/09_saved_words_three_dot_custom_sheet.png) | Clean Light | Custom Section Options Sheet | `Daily Favorites (3 words)` -> `Merge`, `Rename`, `Delete` |
| 10 | [10_saved_words_empty_section.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/10_saved_words_empty_section.png) | Clean Light | Empty Section State | Centered `Empty Group` placeholder card |
| 11 | [11_edit_word_modal.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/11_edit_word_modal.png) | Clean Light | Edit Word Modal | Centered dialog, raw `slate` theme, small `24x24` `X` close button |
| 12 | [12_practice_mode_picker_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/12_practice_mode_picker_sheet.png) | Clean Light | Practice Mode Picker Sheet | Disabled MCQ (`<4 words` guard on 3-word section), active Flashcards + Shuffle |
| 13 | [13_mcq_practice_question.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/13_mcq_practice_question.png) | Clean Light | MCQ Practice (Question) | `Exit`, `WORD 1 OF 6`, progress bar, `A–D` options, `Select an Answer` CTA |
| 14 | [14_mcq_practice_feedback.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/14_mcq_practice_feedback.png) | Clean Light | MCQ Practice (Wrong Answer Feedback) | Rose `A`, Emerald `B`, Correct + `🇮🇳` Hindi card, Example card, `Try Again / Next Word` |
| 15 | [15_flashcard_practice_front.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/15_flashcard_practice_front.png) | Clean Light | Flashcard Practice (Front) | Tall rounded-3xl card, `Pronounce`, `Tap to reveal meaning`, `< Back` + swipe hint |
| 16 | [16_flashcard_practice_back.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/16_flashcard_practice_back.png) | Clean Light | Flashcard Practice (Back) | Meaning, Hindi Meaning, Example box + `Still learning` / `Got it` buttons |
| 17 | [17_flashcard_practice_summary.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/17_flashcard_practice_summary.png) | Clean Light | Flashcard Session Summary | `Session Complete`, emerald bar, 3-metric table, 3 CTA buttons |
| 18 | [18_story_progress.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/18_story_progress.png) | Clean Light | AI Story Loading (`3%`) | Bottom-sheet style progress indicator (`Connecting to story engine...`) |
| 19 | [19_story_reader_tooltip.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/19_story_reader_tooltip.png) | Clean Light | Saved Words w/ Story Cooldown (`01:37`) | Shows live cooldown button state; Reader UI visible behind `35`/`36` dim scrim |
| 20 | [20_settings_home_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/20_settings_home_clean_light.png) | Clean Light | Settings Home | Quick status strip + 6-row grouped card + `v1.2.0` footer |
| 21 | [21_settings_server.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/21_settings_server.png) | Clean Light | Settings -> Server | Architecture diagram (`Phone - Server - AI`), sleep schedule flow, 3 metrics |
| 22 | [22_settings_server_legend_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/22_settings_server_legend_sheet.png) | Clean Light | Server -> Status Legend Sheet | 5 colored dots + status explanations inside `BottomSheet` |
| 23 | [23_settings_reminders.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/23_settings_reminders.png) | Clean Light | Settings -> Reminders | Cycle diagram, 7 presets, `Start Practice Reminders`, Sound/Words/Strict rows |
| 24 | [24_settings_schedule.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/24_settings_schedule.png) | Clean Light | Settings -> Daily Schedule (top) | 24h timeline bar, Auto Schedule toggle, Uses row, Morning Note editor top |
| 25 | [25_settings_morning_note_and_images.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/25_settings_morning_note_and_images.png) | Clean Light | Daily Schedule -> Morning Note & Images | 60/500 char editors, `{words}/{end}` chips, 3-col images grid + `Check images` + Shuffle |
| 26 | [26_settings_reliability_sheet.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/26_settings_reliability_sheet.png) | Clean Light | Keep Alarms Reliable Sheet | 3 permission rows (`OK`/`Fix`) + OEM Autostart notice + `Got it` |
| 27 | [27_morning_note_slide_text.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/27_morning_note_slide_text.png) | Clean Light | Morning Note Slide 1 (Text) | Centered card w/ date + `Daily Schedule` badge + dots + `Next >` |
| 28 | [28_morning_note_slide_image.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/28_morning_note_slide_image.png) | Clean Light | Morning Note Slide 2 (Image) | Framed image + caption bar + expand icon + `< Back` / `Next >` |
| 29 | [29_settings_themes.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/29_settings_themes.png) | Clean Light | Settings -> App Themes | Theme preview cards (`Clean Light`..`Sunset` visible) w/ 4 swatch dots |
| 30 | [30_settings_data_backup.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/30_settings_data_backup.png) | Clean Light | Settings -> Data & Backup | Local Storage card, Include images checkbox, 3-col Export/Import/Add Text |
| 31 | [31_settings_bulk_modal.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/31_settings_bulk_modal.png) | Clean Light | BulkAddModal (`variant="modal"`) | Top icon header + `Add to Section` + `WORDS LIST` + dynamic `Add Words to <Section>` |
| 32 | [32_settings_device_battery.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/32_settings_device_battery.png) | Clean Light | Settings -> Device & Battery | Notifications, Exact Alarms (`OK`), Battery Unrestricted `[Configure]` |
| 33 | [33_header_offline_state.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/33_header_offline_state.png) | Clean Light | Header Offline + Inline Error | Gray `Offline` chip in header + `"Backend unavailable. Please try again. [Retry]"` |
| 34 | [34_native_popup_front_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/34_native_popup_front_clean_light.png) | Clean Light | Native `VocoQuizDialogActivity` (Front) | Heads-up strict notification above scrim; `2 left`; book icon used for dismiss `X`! |
| 35 | [35_native_popup_back_clean_light.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/35_native_popup_back_clean_light.png) | Clean Light | Native `VocoQuizDialogActivity` (Back) | English + Hindi (`शांत और स्थिर`) + Example box; live Story Reader visible behind scrim |
| 36 | [36_native_popup_amoled.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/36_native_popup_amoled.png) | AMOLED | Native `VocoQuizDialogActivity` (AMOLED) | `#050508` outer / `#101015` inner card / `#A855F7` button (`VocoTheme.java`) |
| 37 | [37_native_notification_shade.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/37_native_notification_shade.png) | System | Android Notification Shade | Grouped strict summary (`2 unsolved - 2 shown`) expanded to strict word alerts |
| 38 | [38_add_words_midnight.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/38_add_words_midnight.png) | Midnight Dark | Add Words (`#121318` / `#1B1D25`) | Clean charcoal dark surfaces, muted `#8875F5` accents |
| 39 | [39_saved_words_midnight.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/39_saved_words_midnight.png) | Midnight Dark | Saved Words | Subtle `#2E3341`/`#3E4452` card borders, readable Devanagari |
| 40 | [40_settings_home_midnight.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/40_settings_home_midnight.png) | Midnight Dark | Settings Home | High-contrast white/zinc typography on `#1B1D25` list card |
| 41 | [41_mcq_practice_midnight.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/41_mcq_practice_midnight.png) | Midnight Dark | MCQ Practice (Question) | Floating `#1B1D25` modal on `dark:bg-black/85` blurred scrim |
| 42 | [42_add_words_amoled.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/42_add_words_amoled.png) | AMOLED | Add Words (`#000000` / `#A855F7`) | True `#000000` background with `#2A2A34` border strokes |
| 43 | [43_saved_words_amoled.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/43_saved_words_amoled.png) | AMOLED | Saved Words | True black cards; bottom nav purple badge & pill accent |
| 44 | [44_settings_home_amoled.png](file:///d:/VOCO%20APP/my-vocabulary-web/design-audit/screenshots/44_settings_home_amoled.png) | AMOLED | Settings Home | Crisp pure-black surface with hairline dividers |

---

## 13. Unknowns / Could Not Determine
- **Isolated Full-Opacity Story Reader Tooltip Screenshot (`19_story_reader_tooltip.png`):** Could not isolate the Story Reader in a standalone opaque screenshot during the cooldown window (`fetch` preflight / Render rate limit kept `"Create another story in 01:37"` active, and Capacitor's bridge replaced `window.fetch`). Behavior is still verified directly from `StoryModal.tsx` source code and visibly confirmed behind the transparent scrim in screenshots `35` & `36`.
- **Other 5 Pastel Themes (`Rose`, `Nature`, `Ocean`, `Sunset`, `Lavender`) & Morning Image Lightbox (`MorningImageLightbox.tsx`) Runtime Screenshots:** Not separately screenshotted; CSS tokens & hex values were inspected directly in `src/services/theme.ts` and `VocoTheme.java`, and JSX/layout inspected in `MorningImageLightbox.tsx`.
- **Android Hardware Back Button Behavior on Non-`BottomSheet` Fullscreen Overlays (`MorningNoteScreen`, `PracticeFlashcardScreen`, `QuizScreen`, `StoryModal`):** `EditWordModal`, `BulkAddModal`, and inline `WordList` portals were confirmed to lack `popstate` listeners; whether Capacitor's default back handler exits the app on those screens when open was **UNKNOWN** (not runtime-tested).

---

## 14. One-Page Executive Summary (Design Quick-Reference)

- **Stack & Shell:** React + Tailwind CSS (custom `2xl=16px`, `3xl=20px` radii override!) inside a locked `100dvh` mobile shell with `--sat/--sab` safe-area insets + Android `AppCompatActivity` flashcard overlay (`VocoQuizDialogActivity`).
- **Fonts:** `Inter` (`index.html`) + OS system fallback for Hindi Devanagari.
- **Themes:** 8 themes (`clean-light`, `midnight`, `rose`, `nature`, `ocean`, `sunset`, `lavender`, `amoled`) driven by 15 `--voco-*` CSS variables + `dark` class + `VocoTheme.java`.
- **Golden Pattern Already Present:** `BottomSheet.tsx` handles theme vars, backdrop dim/blur, Escape key, body overflow lock, and Android `popstate` cleanly — **migrate `EditWordModal`, `BulkAddModal`, `StoryModal`, and `WordList` sheets onto it**.
- **Top 5 High-Impact UI Fixes for Future Redesigns:**
  1. Replace hardcoded `slate/zinc/indigo/#6554F5` in `EditWordModal`, `WordList` cards, `BackupControls` tiles, `QuizScreen`, `StoryModal`, and `BottomNav` with semantic CSS variables (including `--voco-success/danger/warning/info`).
  2. Eliminate Web-to-Native hex drift between `theme.ts` and `VocoTheme.java` (`nature`, `sunset`, `lavender`, `amoled`, `midnight`).
  3. Fix native `btn_dismiss_x` drawable (currently uses open-book `ic_stat_voco` icon!) and add TTS pronunciation inside `VocoQuizDialogActivity`.
  4. Raise sub-44px hit targets across word-card icons (`26–30px`), `EditWordModal` `X` (`24px`), `BackupControls` banner `X` (`18px`), `ReliabilityBottomSheet` `"Fix"` / `"Open App Settings"` (`16–24px`), interval chips (`36px`), and `btn_dismiss_x` (`28dp`).
  5. Separate **Color Theme** from **Structural Style Packs** (`--voco-radius-*`, `--voco-border-width`, `--voco-shadow-*`, `--voco-font-*`) while strictly preserving IndexedDB schemas, `VocoNotificationScheduler` contracts, `data-testid` hooks, and `VocoTheme.java` layout IDs.
