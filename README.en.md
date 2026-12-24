# Coupang automation for DeepSeek Harness

[한국어](README.md) | [English](README.en.md)

A Windows DeepSeek Harness (DSH) plugin that uses a **站斧 (ZhanFu) store browser** to find an item on Coupang, select its seller option, add it to the cart and go to checkout. A Playwright engine is bundled, so no separate Python runtime or browser binary is needed.

> **Safe by default:** a fresh installation **stops at checkout and does not submit payment**. A real order is created only when you explicitly turn on **Continue to order (bank transfer)** in settings and save it. Submitting an order is a real financial action; read the safety notes below first.

> This is an unofficial project, not affiliated with or endorsed by Coupang or 站斧. You are responsible for checking whether automation is allowed for your account, region and use case and for following applicable terms and laws.

## Features

- **Single run:** enter a store, keyword, product number, item number and quantity. The plugin searches, selects the item, adds it to the cart and moves to checkout.
- **Batch requests:** edit and save multiple requests in a spreadsheet-like table and run them together. Successfully completed rows are skipped on a later run.
- **Daily schedule:** optionally run unfinished requests at a chosen time. Scheduling is off by default.
- **Results and deposit details:** local run history, live logs, screenshots, error hints, CSV export and order/deposit information for bank-transfer orders.
- **Korean, English and Chinese UI:** follows the DSH display language.
- **Local-first:** requests, results and settings stay on your PC. This repository does not contain any private store catalog or real order data.

## Requirements

- Windows 10 or 11
- DeepSeek Harness Desktop, tested with `0.3.0-rc.4` (declared range `^0.3.0-rc.4`)
- 站斧 installed, with a store browser logged in to Coupang
- 站斧 running in WebDriver HTTP mode (default port `12678`)
- Node.js 22.5 or newer only if you run the development tests yourself

## Install

### Install by address (recommended)

You can install directly from the **Add plugin** dialog without cloning or unpacking anything. The address is a Git spec understood by `pnpm`.

1. Open **Plugins** in the DSH left sidebar.
2. Select **Add plugin**.
3. Paste this address into the package field and press **Install**:

   ```text
   github:ydj317/coupang-automation#v1.10.1
   ```

   To follow the latest changes on `main` without pinning a tag, use `github:ydj317/coupang-automation`. A release tag is recommended for a reproducible install.
4. When installation finishes, **Coupang automation** appears in the left sidebar. If it does not, enable the plugin and refresh DSH.

When an agent installs it, call `plugin_manager` `install_bundle` with `target: "github:ydj317/coupang-automation#v1.10.1"`.

> Installing by GitHub address has been verified with pnpm since v1.8.0. v1.10.0 adds automatic store synchronization and automatic/manual updates; v1.10.1 makes store-name search tolerant of hyphens, spacing, underscores and full-width characters.

> **If installation fails with `ERR_PNPM_GIT_RESOLVE_FAILED` and `'git' is not recognized`**, install Git for Windows or use the Git-free tarball address below. Changing `git config` to an SSH URL does not solve the missing `git` executable.

### Install from the release tarball without Git

On a PC without Git or with `git` missing from PATH, paste this address into **Add plugin** instead. It downloads the npm package from GitHub Releases over HTTPS and does not need a `git` executable.

```text
https://github.com/ydj317/coupang-automation/releases/download/v1.10.1/local-coupang-automation-1.10.1.tgz
```

The HTTPS tarball can be installed with pnpm even when `git` is removed from PATH. Keep the default **Registry** selection and press **Install**.

### Install from a local folder (development or local modifications)

```powershell
git clone https://github.com/ydj317/coupang-automation.git
```

1. Open DSH.
2. In **Plugins → Add plugin**, choose the cloned directory (or the extracted folder containing `package.json`).
3. After installation, **Coupang automation** appears in the left sidebar. If it does not, enable the plugin and refresh DSH.

Use this approach when editing the source. When an agent installs it from a folder, call `plugin_manager` `install_bundle` with the absolute directory path. There is no separate `npm install` or build step.

To update, run `git pull` in the cloned directory, then reload the plugin or refresh DSH.

## Before your first run

### 1. Start 站斧 in WebDriver mode

If 站斧 is running in normal mode, the plugin cannot reach its HTTP API. Start it with:

```powershell
& "C:\Program Files\ZhanFu\站斧.exe" --run_type=web_driver --ipc_type=http --httpport=12678
```

You can also use **Settings → 站斧 connection → Restart 站斧**. That button **closes every open 站斧 store browser** and starts 站斧 again in WebDriver mode. Make sure no work is unsaved first. It is disabled while automation is active. If 站斧 is installed elsewhere, change the full path to `站斧.exe` in settings; the file name must remain `站斧.exe`. The default API port is `12678`.

### 2. Provide your own store catalog (optional, recommended)

A real store catalog can contain store IDs, account identifiers and IP addresses, so it is not included in this repository. The plugin reads your own CSV from the first location that exists:

1. The absolute path in the `COUPANG_STORES_CSV` environment variable
2. Otherwise `%USERPROFILE%\.dsh\coupang-automation\stores.csv`
   (when `COUPANG_RUNS_DIR` is set, the `stores.csv` next to that folder)

`data/stores.example.csv` shows the format with entirely fictional stores. Copy it and replace the values, or use an export from 站斧.

```csv
mall_id,mall_name,platform_name,ip_address,mall_account,remark,created_at,updated_at,ip_bound
9000001,demo-store-1,Coupang,,demo-account-1,,2026-01-01,2026-01-01,Y
```

- Required columns: `mall_id`, `mall_name`
- Optional columns: `platform_name`, `ip_address`, `mall_account`, `ip_bound`, `remark`, `created_at`, `updated_at`
- Columns are matched by name, so their order may differ.
- Save as UTF-8; a BOM is accepted.
- The plugin starts normally without a catalog. In that case, **enter the numeric store ID directly**. Store-name search remains empty until a catalog is supplied.
- Restart DSH if changing the environment variable has no effect.

**Never commit or share your store catalog.** The `.gitignore` excludes `data/stores.csv` inside the repository, but keeping the real catalog at the default location outside the repository is safer.

### 3. Log in to Coupang

The 站斧 store browser must already be logged in. The plugin does not bypass login, identity verification or security challenges. Complete them yourself in the store browser.

## Use

1. Open **Coupang automation** in the left sidebar.
2. In **Single test**, choose a store or enter its numeric store ID.
3. Enter a keyword, a product number (4–20 digits), an item number (4–20 digits) and a quantity (1–99).
4. Review the options in **Settings**.

| Option | Default on a fresh install | Meaning |
| --- | --- | --- |
| Human-like browsing | On | Slowly browses search results. |
| Add to cart | On | Adds the selected item to the cart. |
| Go to the checkout page | On | Moves to the checkout page without pressing Pay. |
| **Continue to order (bank transfer)** | **Off** | **When enabled and saved, presses Pay on checkout and creates a real order.** |
| Fast order | On | Only when ordering: skips browsing/detail effects to save time. |
| Concurrency | 2 | Number of stores a request batch runs at once (1–4). |

5. Press **Start run**. Steps, a live log, the final result and screenshots appear in the panel.

On the **Requests** tab you can edit multiple rows, import an Excel (`.xlsx`) or CSV file and run them as a batch. The **Excel upload** dialog offers a template. **Run automatically every day** is opt-in and records the date to avoid running the same schedule twice in one day.

## Automatic verification and recovery

Starting with v1.9.0, a checkout URL alone is no longer accepted as success.

- **Real checkout verification:** the rendered page must show both the `결제하기` (Pay) button and a numeric total (`총 결제금액`). A Coupang notice such as `주문을 진행할 수 없습니다` fails the run with `CHECKOUT_BLOCKED`.
- **Checkout reload recovery:** if the checkout is still loading or temporarily incomplete, the page is reloaded automatically and checked up to two times. If the Pay button and total still cannot be confirmed, the run fails with `CHECKOUT_NOT_READY` instead of reporting success.
- **Existing step recovery:** login retries, error-page refreshes, seller-option research, cart and checkout retries, and the limited payment-maintenance check remain in place.
- **Capture recovery:** when Playwright's normal screenshot times out waiting for webfonts, the plugin captures the same page directly through Chromium CDP and continues. Recovery events are recorded under `recoveries` in the result and in the log.
- **Failure diagnostics:** `error.json` includes a `details` object with checkout state, recent recovery events and saved captures. The DSH failure notice includes the `error.json` path and a compact diagnostic summary.

These are **bounded runtime recovery rules**. The plugin does not autonomously rewrite its own source code or publish a fix. When a DSH agent receives the failure notice, any analysis, code change or rerun follows your DSH permissions and approval policy.

## Automatic ZhanFu store synchronization

Starting with v1.10.0, the plugin reads the store cache that ZhanFu writes on the PC (`%LOCALAPPDATA%\zhanfu\mall_list.json`) and fills store-name search automatically; no CSV is required.

- Starting with v1.10.1, ASCII/full-width hyphens, spaces, underscores and case differences are ignored for store matching. `1000-1`, `1000 - 1`, `１０００－１` and `10001` all find `1000-1`. Batch request store-name resolution uses the same normalization.
- Sync runs at plugin startup, on ZhanFu connection-status checks and on store searches.
- **Settings → Environment → Refresh stores** forces an immediate reload.
- An optional manual CSV is merged with the automatic catalog; manual values win for the same store ID.
- The catalog stays local in plugin memory and is never sent to GitHub or another server.
- If ZhanFu has not logged in or has not written its cache, the count can be zero. Enter a numeric store ID directly or sign in to ZhanFu and press **Refresh stores**.
- Set `ZHANFU_MALL_LIST_FILE` to override the cache path.

## Plugin updates

**Starting with v1.10.0**, the plugin checks the latest stable GitHub release and can update itself. Automatic updates are on by default for new installs.

- Checks run about 15 seconds after startup and every 6 hours thereafter.
- Updates apply only while no automation run or ZhanFu restart is active, and only for official Git or release-tarball installations.
- Only the official release asset `local-coupang-automation-<version>.tgz` is accepted. Drafts and prereleases are ignored.
- In **Settings → Plugin updates**, toggle **Automatic updates**, or press **Check for updates** / **Update now**.
- Local development installs (`link:`) are never overwritten automatically.
- Update checks contact the GitHub Releases API. Store lists, run history and account data are not sent in those requests.

> **Users on v1.9.0 or earlier must update once manually to v1.10.1 or newer**, because v1.9.0 has no updater. From v1.10.0 onward, automatic updates and the manual buttons are available.

## If you enable real ordering

**Continue to order (bank transfer)** is off on a new installation. Turn it on only if you understand the following.

- After you enable and save it, pressing Start run makes the engine **press Pay on the checkout page and create a real order**. The same setting applies to single runs, request batches and scheduled runs.
- Only **bank transfer (virtual account)** is supported. The plugin does not use cards, Coupay, bank transfers from an account, remittance or password entry. You must deposit the money yourself.
- Check the bank, account number, depositor, amount and deposit deadline shown after success, and pay before the deadline. Do not run the same request again after success.
- Item, option, quantity, price, shipping address and payment method are whatever the Coupang page shows. Verify the product and item numbers and the actual total before ordering.
- Coupang page changes or a login/payment confirmation failure can stop the automation. Inspect the result, log and screenshot; do not blindly retry a payment step.
- Automated purchases may not be permitted for every account, region or purpose. Check the applicable terms and laws; use at your own responsibility.

## Data and privacy

The default data folder is `%USERPROFILE%\.dsh\coupang-automation`. If you set `COUPANG_RUNS_DIR`, run artifacts go there and the other data goes to its parent directory. `COUPANG_DB_FILE` overrides the SQLite file path.

| Path | Contents |
| --- | --- |
| `stores.csv` | Optional user-supplied store catalog |
| `coupang.db` | Requests and run results (may include order numbers and deposit account numbers) |
| `settings.json`, `plan.json` | Saved settings and schedule |
| `runs/<run-id>/` | Run configuration, logs, result JSON and PNG screenshots |
| `logs/zhanfu-restart.log` | 站斧 restart diagnostics |

- **Logs, screenshots and the database can contain sensitive data** such as order numbers, deposit accounts, delivery addresses or the logged-in page content. Do not attach them to public issues or share an archive of the data folder.
- The plugin does not send data to an analytics or advertising server. It uses the local 站斧 API, Coupang webpages and local DSH features.
- When a run fails, the plugin may send a notice to the current DSH conversation with the run ID, store, step, error message/hint, log path and screenshot folder to help diagnose the failure. Model processing of that notice follows your DSH configuration and provider policy.
- Use **Results → Delete all** to remove unwanted history. Treat the whole data folder as private when backing up or sharing.

## Troubleshooting

- **站斧 not connected / `ECONNREFUSED`:** verify that 站斧 runs in WebDriver HTTP mode. Restarting it closes every store browser, so save your work first.
- **Store not found:** check `mall_id` and `mall_name` in your CSV or enter a numeric store ID. Without a CSV, name search has no entries.
- **Numeric store name:** name matches take precedence over ID matches. Use distinct store names to avoid ambiguity.
- **Login or identity verification:** finish it in the store browser, then run again.
- **Item not found:** check that the store sells that product and that both numbers are correct.
- **Maintenance screen or `ORDER_NOT_CONFIRMED`:** an order may already exist. Check Results before retrying and never retry blindly, to avoid a duplicate order.
- **Missing template values:** the downloaded Excel template contains format examples, not a real product to order. Replace them with your own verified values.

## Development and verification

```powershell
# from the repository root
npm test
```

The offline tests do not contact Coupang or start 站斧. They verify that the plugin boots without a store catalog, loads and searches a supplied CSV, defaults to checkout-only (`go_order` off), permits ordering only when explicitly enabled, and keeps the required package files and syntax valid. Temporary directories are used; your real data folder is not touched.

**Real ordering, payment and deposits are not part of the automated test suite.** Before enabling ordering on a real account, confirm the actual item, amount and payment screen carefully. Use your own judgement and comply with applicable rules.

### Layout

| Path | Purpose |
| --- | --- |
| `index.js` | DSH host half: API routes, run management, batches, schedule, SSE logs |
| `client.js` | DSH web client half: sidebar panel and UI |
| `db.js` | SQLite storage for requests and results |
| `engine/flow.js` | Coupang search, cart, checkout and optional order engine |
| `engine/zhanfu.js` | 站斧 status and WebDriver restart |
| `engine/localize.js` | Localized logs and error messages |
| `vendor/playwright-core/` | Bundled Playwright library (Apache-2.0, licenses included) |
| `data/stores.example.csv` | Catalog-format example with fictional stores only |
| `test/` | Offline regression tests |
| `testing/` | Test harness with temporary data folders and a loopback server |
| `docs/` | Plugin detail documents |

## License

Original code in this project is released under the [MIT License](LICENSE). `vendor/playwright-core/` is Apache License 2.0 and retains its upstream license and notices. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Safety summary

- Fresh installs stop at checkout; **no payment is submitted by default**.
- Turning on ordering creates real orders. Only bank transfer (virtual account) is supported, and paying the account is your responsibility.
- No store catalog, credentials, order records or cookies are shipped with the repository. Never commit them. Never share local run logs or screenshots without reviewing them for private data.
