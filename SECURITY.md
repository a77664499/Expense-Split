# 安全與私隱說明 / Security & Threat Model

本文件透明交代 **夾數易 SplitLedger**（`https://a77664499.github.io/Expense-Split/`）嘅實際加密設計、威脅模型、中繼站運作方式同資料保留限制，所有細節均對應現有原始碼。

This document explains the actual cryptography, threat model, relay behavior, and data retention limits of **SplitLedger** (`https://a77664499.github.io/Expense-Split/`), matching the live codebase.

---

## 1. 威脅模型 / Threat Model

### 我哋防到嘅風險 / What SplitLedger Protects Against
- **零中央伺服器資料外洩**：靜態前端部署於 GitHub Pages，冇後端資料庫、冇用戶帳號密碼庫，託管商唔會收到你的帳目。
- **中繼站窺探帳目內容**：所有同步封包喺離開瀏覽器前先經 `AES-256-GCM` 端對端加密；公開 Nostr 中繼站只見到密文。
- **網址 `#` 鎖匙唔經 HTTP 傳送**：加密金鑰放喺 URL fragment（`#r=...&k=...`），瀏覽器標準唔會將 `#` 後嘅內容發送畀 GitHub Pages。
- **嚴格 CSP 與本機防誤操作**：`index.html` 強制 `script-src 'self'` 並鎖定連線目標；高風險操作（改收款資料、分享連結、換金鑰、匯出、刪成員、改匯率）均設有警告彈窗及局部遮罩審計差異紀錄（`old → new`）。

### 我哋防唔到嘅風險 / What SplitLedger Cannot Protect Against
- **持連結者權限完全對等**：冇中央認證伺服器，任何擁有 `#r=...&k=...` 連結嘅人技術上都可以修改開支、更改任何人嘅 FPS / PayMe、標記已找數或再轉發連結（甚至繞過前端警告）。
- **「你係邊位？」並無密碼學驗證**：操作人名稱只由裝置自行揀選，審計紀錄入面嘅名字唔能夠證明真實身份。**轉錢前請務必直接同收款人核對 FPS / PayMe 資料。**
- **已載入資料無法遠端收回**：即使使用「重設連結／更換金鑰」，舊連結持有人早前已經緩存於本機、匯出或截圖嘅舊紀錄無法遠端刪除。
- **連線 Metadata 與裝置失陷**：公開中繼站仍會見到 IP、連線時間、密文大細與匿名活動公鑰；如果手機本身中毒、解鎖交咗畀人、或瀏覽器擴充功能有惡意程式，前端加密無法阻止讀取。

---

## 2. 金鑰產生與加密設計 / Key Generation & Cryptography

All cryptographic operations use standard browser Web Crypto API (`globalThis.crypto.subtle` / `crypto.getRandomValues`) with zero custom ciphers:

| 用途 / Purpose | 演算法與參數 / Algorithm & Parameters |
|---|---|
| 活動房間憑證 (`src/sync/crypto.js`) | `crypto.getRandomValues` 產生 **64-bit `roomId`**（8 bytes hex）+ **192-bit `secretKey`**（24 bytes Base64URL） |
| 金鑰派生（域分離） | `SHA-256("aes:" + roomId + ":" + secretKey)` → **AES-256-GCM** 金鑰；`SHA-256("nostr:" + ...)` → 活動專用匿名 Nostr 簽名金鑰；`SHA-256("tag:" + ...)` → `roomTag` |
| 同步封包加密 | `fflate` 壓縮 Yjs 狀態後以 **AES-256-GCM** 加密，每次更新獨立隨機 **12-byte IV**（格式 `v1:<base64url>`） |
| 密碼加密 JSON 備份 (`.enc.json`) | **PBKDF2-HMAC-SHA256**（**250,000 次迭代**、隨機 16-byte salt）+ **AES-256-GCM**（12-byte IV）；外層唔含活動名或成員名 |
| 可選本機 PIN 鎖 (`src/sync/devicePrivacy.js`) | **PBKDF2-HMAC-SHA256**（**150,000 次迭代**、隨機 16-byte salt）產生驗證雜湊 + **AES-256-GCM** 金鑰加密 `localStorage` 內嘅活動清單及房間金鑰（唔存明文 PIN） |

> **本機 PIN 鎖範圍說明 / Device PIN Lock Scope**：PIN 鎖可防止旁人隨手打開 App 或查看 `localStorage` 清單，亦配合「隱藏活動」同「私隱遮罩」使用；但瀏覽器底層 `y-indexeddb`（IndexedDB）資料仍由系統層級（例如 iPhone Face ID / 鎖屏密碼 / 磁碟加密）保護，PIN 鎖唔取代裝置密碼。

---

## 3. 中繼站運作與資料保留期 / Nostr Relays & Data Retention

SplitLedger connects exclusively to the following 4 public Nostr relays (pinned in our `Content-Security-Policy` `connect-src`):

- `wss://relay.damus.io`
- `wss://nos.lol`
- `wss://relay.primal.net`
- `wss://nostr.mom`

- **事件格式**：採用 NIP-78 可替換事件（`kind: 30078`），`d`-tag 為 `<roomTag>:<deviceId>`，同一部裝置新更新會盡力覆蓋舊密文，減少歷史堆積。
- **重設連結／換金鑰**：新房產生全新 `roomId` + `secretKey`；舊房會寫入 `revokedAt` 停用標記，並盡力發送 NIP-09 刪除請求（`kind: 5`）及零帳目停用標記覆蓋已知 `d`-tag。
- **資料保留期（重要）**：公開免費中繼站**沒有固定保留期保證亦冇 SLA**。它們可能保留密文數日、數月甚至長期保存，亦可能隨時清除舊資料或忽略 NIP-09 刪除請求。**真正可靠嘅主資料永遠係你本機裝置 IndexedDB 同你自己保存嘅密碼加密 JSON 備份。**

---

## 4. 四大旁路洩露風險 / Operational Leakage Risks

1. **中繼站 Metadata（Relay Metadata）**：中繼站雖然解唔開帳目內容，但睇得到你嘅 **IP 位址**、上線及更新時間、密文大細、以及匿名房間公鑰／活躍裝置數。
2. **瀏覽器紀錄與雲端同步（Browser History & Cloud Sync）**：完整活動網址包含 `#r=...&k=...`，有機會自動存入瀏覽器 History、書籤、iCloud Safari / Chrome 雲端同步或系統剪貼簿紀錄。請勿喺公用電腦打開活動連結。
3. **截圖與相簿備份（Screenshots & Photo Cloud Backup）**：分享視窗嘅 QR Code 直接內含開鎖金鑰；截圖後如自動同步至 iCloud Photos / Google Photos，任何可存取相簿嘅人都可掃碼入房。
4. **聊天備份與轉發（Chat Cloud Backups & Forwarding）**：喺 WhatsApp / Telegram 谷貼出活動連結、快照連結或 FPS/PayMe 文字後，會留喺聊天雲端備份；任何人轉發訊息即等同交出存取權限。

---

## 5. Content-Security-Policy (CSP)

Production builds (`dist/index.html`) enforce a `<meta http-equiv="Content-Security-Policy">` restricting:
- `script-src 'self'` (no `'unsafe-inline'`, no `'unsafe-eval'`)
- `connect-src 'self'` plus the 4 Nostr relays listed above and `https://cdn.jsdelivr.net` (FX reference rates)
- `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`

*Note*: Because GitHub Pages does not support custom HTTP response headers, `<meta>` CSP cannot enforce `frame-ancestors`, and `style-src` retains `'unsafe-inline'` for React inline styles.

---

## 6. 建議安全使用習慣 / Safe Usage Checklist

- 只將活動連結發俾信任嘅朋友；如果有誤傳或成員退出，立即去「分享」→「重設連結／更換金鑰」。
- 過數前直接同收款人核對 FPS / PayMe 資料，留意結算列同 Audit Log（局部遮罩 `old → new`）嘅改動提醒。
- WhatsApp 結算預設唔勾選收款資料同快照連結，如要長期保存帳目，建議用「密碼加密備份 (`.enc.json`)」。
- 喺公用或借用裝置打開連結時，可勾選「僅今次檢視（唔儲存到本機清單）」，並喺個人手機視需要開啟本機 PIN 鎖。
