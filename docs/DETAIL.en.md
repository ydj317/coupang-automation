# Coupang automation

A DeepSeek Harness (DSH) plugin for Windows that uses a **站斧 (ZhanFu) store browser** to search Coupang, select a seller option, add it to the cart and proceed to checkout. A Playwright engine is bundled; no separate Python runtime or browser download is needed.

> **Safe default:** a fresh install stops at checkout and does not submit payment. A real order is created only when you explicitly enable **Continue to order (bank transfer)** in settings and save it. Submitting an order has real financial consequences.

> This is an unofficial project, not affiliated with or endorsed by Coupang or 站斧. You are responsible for checking whether automation is allowed for your account and region and for following applicable terms and laws.

## Install

Open DSH's **Plugins → Add plugin**, paste this Git address, and press **Install**:

```text
github:ydj317/coupang-automation#v1.10.1
```

Use `github:ydj317/coupang-automation` to follow `main`. For local source modifications, clone the repository and choose that folder instead.

If Git is missing (`ERR_PNPM_GIT_RESOLVE_FAILED` / `'git' is not recognized`), install Git for Windows or paste the release tarball URL instead:

```text
https://github.com/ydj317/coupang-automation/releases/download/v1.10.1/local-coupang-automation-1.10.1.tgz
```

## Requirements

- Windows 10 or 11
- DeepSeek Harness Desktop, tested with `0.3.0-rc.4` (declared DSH range `^0.3.0-rc.4`)
- 站斧 installed in WebDriver HTTP mode (default port `12678`)
- A 站斧 store browser logged in to Coupang
- Node.js 22.5 or newer only for running the source tests

If 站斧 is in normal mode, start it with the command below or use **Restart 站斧** in the plugin.

```powershell
& "C:\Program Files\ZhanFu\站斧.exe" --run_type=web_driver --ipc_type=http --httpport=12678
```

**Restart 站斧** closes every open store browser. Save your work first; it cannot be used while automation is running. If 站斧 is installed elsewhere, set the full path to `站斧.exe` in settings.

## Your own store catalog

A real store catalog may contain private store IDs, accounts and IP addresses. None is included. The plugin reads your CSV from:

1. the absolute path in the `COUPANG_STORES_CSV` environment variable, or
2. otherwise `%USERPROFILE%\.dsh\coupang-automation\stores.csv` (when `COUPANG_RUNS_DIR` is set, the `stores.csv` next to it).

`data/stores.example.csv` is a fictional format example:

```csv
mall_id,mall_name,platform_name,ip_address,mall_account,remark,created_at,updated_at,ip_bound
9000001,demo-store-1,Coupang,,demo-account-1,,2026-01-01,2026-01-01,Y
```

- Required: `mall_id`, `mall_name`. Optional: `platform_name`, `ip_address`, `mall_account`, `ip_bound`, `remark`, `created_at`, `updated_at`.
- Columns are matched by name and may be reordered. Use UTF-8; a BOM is accepted.
- Without a CSV the plugin still starts, but store-name search is empty. You can enter a **numeric store ID (6–20 digits)** directly.
- A numeric store name is matched by name before ID; distinct names are recommended.
- Restart DSH if changing the environment variable has no effect.

**Never commit or share your store catalog.** Keep the real file outside the repository.

## Use

1. Open **Coupang automation** in the sidebar.
2. In **Single test**, choose a store or enter its store ID.
3. Enter a keyword, product number (4–20 digits), item number (4–20 digits) and quantity (1–99).
4. Review options in **Settings**.
5. Press **Start run** to see live steps, logs, results and screenshots.

| Option | Fresh-install default | Meaning |
| --- | --- | --- |
| Human-like browsing | On | Slowly browses search results. |
| Search result pages | 1 | How many result pages to browse. |
| Add to cart | On | Adds the selected item to the cart. |
| Go to checkout | On | Moves to checkout without pressing Pay. |
| **Continue to order (bank transfer)** | **Off** | **When enabled and saved, creates a real order by pressing Pay.** |
| Fast order | On | When ordering, skips browsing/detail effects and intermediate screenshots. |
| Block product images | Off | Experimental; can be slower. |
| Concurrency | 2 | Number of stores run at once for a batch (1–4). |

The **Requests** tab edits, copies and deletes requests and imports `.xlsx` or CSV files for batch runs. Completed rows are skipped by direct and scheduled runs; failed or unrun rows remain eligible. **Daily automatic run** is off by default.

The **Results** tab shows history, failure hints, order/deposit details and screenshots. It can export CSV or delete history.

## Automatic verification and recovery

- A checkout is successful only when the rendered page shows the Pay (`결제하기`) button and a numeric total. A block notice such as `주문을 진행할 수 없습니다` is reported as `CHECKOUT_BLOCKED`, not success.
- An incomplete checkout is reloaded and checked automatically up to two times. If it still cannot be verified, the run fails as `CHECKOUT_NOT_READY`.
- If a regular Playwright screenshot times out waiting for webfonts, the plugin captures the page directly through Chromium CDP and continues.
- On failure, `error.json` records checkout state, recovery events and saved captures; the DSH notice includes its path and a diagnostic summary.

These are bounded runtime recovery rules. The plugin does not autonomously rewrite and republish its own source code; any AI-driven fix follows your DSH permissions and approval policy.

## Store synchronization and updates

- **Store catalog:** v1.10.0 reads ZhanFu's local `%LOCALAPPDATA%\zhanfu\mall_list.json` cache and fills name search automatically. It syncs at startup, during connection checks and on searches; **Settings → Refresh stores** forces a reload. An optional CSV is merged with manual values taking priority. Store data remains local.
- **Tolerant name search:** v1.10.1 treats `1000-1`, `1000 - 1`, `10001` and full-width `１０００－１` as the same store name. Exact matches rank first.
- **Automatic updates:** about 15 seconds after startup and every six hours, the plugin checks the latest stable official GitHub release. While idle, official Git/tarball installs update automatically from the official release tarball. **Settings → Plugin updates** lets you turn automatic updates off or on.
- **Manual updates:** **Check for updates** and **Update now** live on the same card. Update checks contact the GitHub API only; no store or run data is sent.
- v1.9.0 and earlier have no updater, so updating once manually to v1.10.1 or newer is required.

## If you enable real ordering

- After enabling and saving **Continue to order (bank transfer)**, pressing Start run makes the engine **press Pay and create a real order**. This applies to single runs, batches and scheduled runs.
- Only **bank transfer (virtual account)** is supported. Cards, Coupay, remittance, bank transfers from an account and password entry are not used. You must deposit the money yourself.
- Verify the bank, account number, depositor, amount and deadline displayed after success and deposit on time.
- Do not rerun a successful request; an order may already exist. After a maintenance/confirmation error, check Results for a new order first.
- The item, option, quantity, price, shipping address and payment method are taken from the Coupang page. Check them against what you expect before ordering.
- Coupang changes or login/payment confirmation failures can stop a run. Review the log and screenshot; do not blindly retry a payment.
- Automated purchasing may not be allowed for every account, region or purpose. Check applicable terms and laws.

## What a run does

The engine asks the local 站斧 API to open a store browser and obtain a CDP port, connects with Playwright, checks the Coupang login, searches by keyword, opens the product and seller option, adds it to the cart, adjusts quantity and moves through checkout. Only if ordering is explicitly enabled does it select the supported bank-transfer flow, press Pay, check for the new order and record deposit details.

The plugin never bypasses login, identity verification or security challenges. On failure it attempts to save the log and `99_error.png` screenshot.

## Data and privacy

Default data folder: `%USERPROFILE%\.dsh\coupang-automation`.

- `stores.csv`: optional user-supplied catalog
- `coupang.db`: requests and results, possibly including order and deposit details
- `settings.json`, `plan.json`: settings and schedule
- `runs/<run-id>/`: configuration, log, result JSON and PNG screenshots
- `logs/zhanfu-restart.log`: restart diagnostics

`COUPANG_RUNS_DIR` redirects run artifacts and moves other data to its parent directory; `COUPANG_DB_FILE` overrides the database path.

- **Logs, screenshots and the database can contain order numbers, deposit accounts, shipping addresses or logged-in page content.** Never post them publicly without reviewing them.
- The plugin does not send data to an analytics or advertising server. It uses the local 站斧 API, Coupang webpages and local DSH features.
- On failure the plugin may notify the current DSH conversation with run ID, store, step, error message/hint, log path and screenshot folder. Processing that notification is subject to your DSH configuration and model provider policy.
- Use **Results → Delete all** to remove history. Treat backups and the whole data folder as private.

## Troubleshooting

- **Not connected / `ECONNREFUSED`:** check WebDriver HTTP mode. Restarting 站斧 closes every store browser.
- **Store not found:** check the CSV or enter a numeric store ID. Without a CSV, no store names are searchable.
- **Login or identity verification:** complete it in the store browser, then rerun.
- **Item not found:** confirm that the store sells this product and that both numbers are correct.
- **Maintenance screen / `ORDER_NOT_CONFIRMED`:** check Results for an existing order before retrying. Never create a duplicate.
- **Excel template:** download it from the Excel upload dialog. Its values are format examples, not a real product.

## License

Original plugin code is MIT-licensed. Bundled `vendor/playwright-core` is Apache-2.0 with its license and notices retained.
