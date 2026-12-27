# 夾數易 SplitLedger

Zero-server, privacy-first, multi-currency collaborative expense-splitting PWA built for Hong Kong dinners, weekend cross-border trips, and group travel.

## Highlights

- **Zero Server Storage & E2EE**: Room decryption key lives strictly in the URL fragment (`#r=...&k=...`) and never reaches any server. Updates are compressed (`fflate`) and encrypted (`AES-256-GCM`) locally before syncing via public Nostr relays (`kind: 30078`) and same-device `BroadcastChannel`.
- **Conflict-Free Collaboration (CRDT)**: Built on `Yjs` + `y-indexeddb` so multiple friends can edit the same activity simultaneously or offline without overwriting each other's expenses.
- **Exact Minor-Unit Math**: Integer minor-unit accounting (`amountMinor`) with currency-aware decimals (`HKD`, `RMB`, `JPY`, `TWD`, `MOP`, `THB`, `KRW`, `SGD`, `USD`, `GBP`, `EUR`, `AUD`, `MYR`, `CAD`), `+10%` service charge / custom adjustment, per-expense FX override, and exact card-billed base amount override.
- **Proxy Payments & Dual Settlement Modes**: Supports cycle-checked proxy payment rules (e.g., partner/family coverage) and switches between **Coordinator Hub** (default) and **Direct Minimal** transfers.
- **Bilingual UI & Exports**: Instant `中 / EN` toggle (`zh-HK` / `en`), WhatsApp settlement summary (with optional FPS / PayMe info), UTF-8 BOM CSV/Excel report, and `.json` backup export/import.

## Commands

```bash
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest unit tests
npm run build    # Build production bundle into dist/
npm run preview  # Preview production build
```
