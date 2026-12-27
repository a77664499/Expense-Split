# 更新紀錄 / Changelog

All notable changes to **夾數易 SplitLedger** (`https://a77664499.github.io/Expense-Split/`) are documented in this file.

## Phase 2: Optional Device PIN Lock, Hidden Activities, Privacy Risks & Security Guide (2026-12-27)
- **Optional Device PIN Lock & Encrypted Local Index**: Added `src/sync/devicePrivacy.js` and `PinLockModal.jsx` with a 4–6 digit numeric PIN (`PBKDF2-HMAC-SHA256`, 150,000 iterations + `AES-256-GCM`) that encrypts the saved activity list and room keys in `localStorage` (`splitledger_index_enc_v1`) without storing plaintext PINs. Supports configurable background auto-lock (immediate / 5m / 15m), manual Lock Now, disable-with-PIN, and a Forgot PIN reset-and-wipe escape hatch.
- **Hidden Activities, Privacy Mask & Ephemeral Join**: Added Hide/Unhide controls with a collapsible Hidden Activities drawer, a Lobby Privacy Mask toggle obscuring activity titles and counts, and a "View this session only" checkbox on Join Activity via Link that clears local cache on exit.
- **Expanded Side-Channel Privacy Risks**: Upgraded `ShareModal` with an expandable 4-point leakage risk notice covering relay metadata (IP/timing/size), browser history/cloud sync/clipboard, screenshots/photo cloud backups (especially QR codes), and chat cloud backups/forwarding.
- **Public `SECURITY.md` & Offline Security Guide Modal**: Added bilingual `SECURITY.md` and an offline-readable `SecurityGuideModal` linked beside the public changelog in both the Lobby footer and `SyncStatusModal`, documenting the threat model, CSPRNG 192-bit key generation, `AES-256-GCM`, all 4 Nostr relays, and honest retention limits.

## `b60ff37` — Phase 1: Key Rotation, Encrypted Backups, Masked Audit Diffs & Reduced Warning Fatigue (2026-12-27)
- **Reset Link / Rotate Key**: Added room key rotation inside `ShareModal`. Generates fresh credentials, clones current state (members, expenses, trash, proxies, groups, FX, settled flags, audit history) into a new room, writes a `revokedAt` tombstone to the old room, sends best-effort NIP-09 (`kind: 5`) deletion and zero-data replaceable `kind: 30078` tombstone overwrites to connected relays, clears old local IndexedDB, and locks old-link viewers into read-only mode.
- **Obvious Fake Demo Payment Data**: Replaced realistic phone/PayMe values in `seedDemoActivity` with `DEMO-FPS-0000`, `https://example.com/demo-payme-not-real`, and `demo-alice@example.invalid`, and blocked copying/opening demo payment entries in `ReportTab`.
- **Password-Encrypted JSON Backups**: Added browser-native Web Crypto (`PBKDF2-SHA256`, 250,000 iterations + `AES-256-GCM`) encrypted backup export (`splitledger-encrypted-backup-v1`, `.enc.json`, neutral outer metadata) as the default in `ExportBackupModal`, with plaintext export behind an explicit warning tab and automatic passphrase unlock prompt (`UnlockBackupModal`) on import in `Lobby`.
- **Reduced Confirmation Modal Fatigue**: Streamlined routine reversible edits (create activity, add/edit/soft-delete/restore expense, add/rename member, Adult/Child toggle, quick-select group save/delete, edit activity title/date, and plain-text WhatsApp copy with both checkboxes off) to execute immediately with inline notices/Undo toasts while keeping warning modals on high-risk payment, share/link, export, FX, proxy, settlement, and destructive actions.
- **Masked `old → new` Audit Diffs & Local Timestamps**: Audit entries now record structured `changes` (`old → new`) for FPS/PayMe (partially masked head/tail only — never raw unmasked numbers/URLs), single & batch FX updates, and settlement status transitions, with highlighted badges and local timestamps (`formatLocalDateTime`) in Audit Log and Trash.
- **Zero-Amount Expense Guard & Quarantine**: Added validation blocking zero/negative amounts and foreign expenses that convert to `0` in `ExpenseModal` and `addOrUpdateExpense`, plus `allowInvalidExpenses` quarantining in `buildActivityReport` so anomalous zero-amount items are surfaced in a warning banner instead of crashing the room.

## `aa8ee94` — Security Hardening & Safer Defaults (2026-12-27)
- **WhatsApp summary safe defaults**: Both *Include FPS / PayMe details* and *Attach offline snapshot backup link* are now **unchecked by default**. Enabling either option requires a separate, explicit confirmation warning.
- **Strict Content-Security-Policy (CSP)**: Added production `<meta http-equiv="Content-Security-Policy">` restricting scripts to `'self'` and outbound network connections exclusively to the 4 configured Nostr relays (`wss://relay.damus.io`, `wss://nos.lol`, `wss://relay.primal.net`, `wss://nostr.mom`) and the FX feed (`https://cdn.jsdelivr.net`).
- **Confirmation warning modals across sensitive actions**: Added reusable in-app warning dialogs (`ConfirmWarningModal`) before saving/deleting expenses, modifying or deleting members/FPS/PayMe/FX/proxy/groups, copying links or payment IDs, opening PayMe URLs, marking transfers paid, sharing via WhatsApp, exporting CSV/JSON backups, creating activities, importing backups, or leaving with unsynced changes.
- **Unverified identity & payment-tampering visibility**: Explicitly warns users that *"Who am I?"* is self-selected without authentication and that anyone holding a room link has full edit permissions. Tracks `paymentUpdatedAt` / `paymentUpdatedBy` and highlights `UPDATE_PAYMENT_INFO` events in the audit log; logs `MARK_SETTLED` / `UNMARK_SETTLED` events too.
- **Public build footer link**: Retained the live build SHA in the footer and added a direct link to this public `CHANGELOG.md`.

## `d8c0775` — Join Activity via Link & iOS Safe Area (2026-12-27)
- Added **Join Activity via Link** in the Lobby (supports full URLs, snapshot URLs, bare `#r=...&k=...`, or entire WhatsApp invite messages) for iOS Safari Home Screen PWA users.
- Added a syncing loading state when opening a live link before relay data arrives.
- Fixed iPhone status bar / Dynamic Island top overlap (`env(safe-area-inset-top)`).

## `4c85175` — Collaborative Input & Validation Hardening (2026-12-27)
- Switched FPS/PayMe inputs to controlled draft state with blur-only dirty commits and `https://` normalization / unsafe-scheme rejection (`normalizeSafeHttpUrl`).
- Buffered FX rate inputs (`step="any"`) so clearing and multi-decimal editing work cleanly.
- Changed custom service charge and per-expense FX override inputs to `step="any"` with submit validation.
- Auto-reset stale date filters when deleting the last expense on a filtered date.
- Replaced UTC date fallbacks with local timezone helpers (`getLocalIsoDate`, `formatLocalDate`).
- Added inline member rename (syncs default linked family group names).

## `df42f3d` — Child Tagging & Weight Shortcuts (2026-12-27)
- Mark members as children right when creating a group, or toggle `Adult / Child` anytime in Members.
- Added 1-tap child weight shortcuts (`0× Free`, `0.5×`, `0.7×`, `0.8×`, `1×`, custom decimal) in both Equal and Weights modes (`step="any"`).
- Improved mobile stacking for weight split rows below `520px`.

## `6414606` — Device-Only Auto WhoAmI Prompt (2026-12-27)
- Automatically prompts new devices to pick who they are (stored strictly in per-device `localStorage`, never in the room URL hash).
- Showed `updatedBy` on mobile expense cards and fixed `.mobile-fab` positioning.

## `ebd2e12` — 1-Tap Switch Proxy Payer (2026-12-27)
- Added atomic `transferProxyGroupPayer` with cycle checking and linked family group name updates, plus inline card switch panel and builder quick-swap banner.

## `62329e5` — Versioned Service Worker Cache Busting (2026-12-27)
- Stamped build-versioned cache names into `dist/sw.js` with network-first HTML/manifest handling and visible build SHA in Lobby & Sync Status modal.

## `bb747cb` — Step-1 Family / Quick-Select Groups & Expense Presets (2026-12-27)
- Added group creation during Step 1, quick-select group toggles with full/partial/empty indicators in ExpenseModal, and bilingual quick description preset chips.

## `72cdb2c` — Multi-Person Family Proxy Groups (2026-12-27)
- Upgraded proxy payment rules so one payer can cover multiple family members or children together with automatic billing aggregation.

## `6df9ccd` — Pre-Open Sync Check & In-App Browser Warnings (2026-12-27)
- Added `SyncStatusModal`, relay diagnostics, in-app browser warnings (WhatsApp / WeChat / Instagram / Facebook / LINE), and unsynced leave guards.

## `1a1440f` — Weighted & Exact Split Breakdowns (2026-12-27)
- Added weighted tier previews, live share breakdowns, optional expense remarks, and enhanced CSV output.

## `e97e0f3` — Soft-Delete Trash & WhatsApp Snapshot Backup (2026-12-27)
- Added CRDT-synced soft-delete trash (restore, purge, empty trash), undo toast, and compressed URL snapshot backup support.

## `1e4f813` / `3a550c3` — Initial SplitLedger v2 PWA & GitHub Pages Deploy
- Zero-server, AES-256-GCM end-to-end encrypted, Yjs CRDT collaborative expense-splitting PWA with integer minor-unit math, 14 currencies, bilingual `zh-HK` / `en` UI, Coordinator Hub & Direct Minimal settlement modes, and GitHub Pages auto-deployment.
