# Expense Explorer

A browser-only spending journal. Open the sample, view both months, exclude the Juniper dinner and undo. All sample transactions are fictional. Choose **Use my data** to download the same rows as CSV or preview a statement.

## Imports

Use UTF-8 CSV with a header, comma, semicolon or tab separators, double quotes and doubled interior quotes. Each file covers a single account and currency. Use consistent source and account labels. Select the column mapping, year/month/day, day/month/year or month/day/year with a four-digit year (1900–2099), decimal point or comma, and debit sign. Supply date, description and a signed amount or separate positive debit and credit columns. Optional fields include category, ID, currency, status and type. Use ISO currency codes and the currency's minor-unit precision. Each file is limited to 2 MB, 2,000 records, 64 columns and 300 characters per field. A ledger accepts 10,000 rows and absolute nonzero amounts up to 100 billion minor units per row.

Review the proposed classifications before confirming. Spending is positive and refunds negative. Only posted purchases less identified refunds count. Transfers, card payments, pending, income and unresolved items appear separately. Dates are inclusive. Only confirm coverage for complete statements. Gaps, missing dates or rejected rows leave coverage partial. Recurring estimates match identical merchant names and amounts in the same account and currency 26–35 days apart.

Exact file replays are recognized per account. Bank IDs are scoped to source and account. Changed IDs, overlapping rows without reliable IDs and same-merchant pending/posted pairs within 14 days may need review. Check changed descriptions or longer settlement delays manually. **Skip exact matches** applies only to one-to-one matches with prior files. Zero-value lines are ignored. Debit sales and credit returns are counted as purchases and refunds respectively.

To change a classification, open **View transactions** and choose **Review** on the row. To fix a date format, column mapping or statement range, choose the same CSV and account, then **Correct this import**. An ordinary replay keeps all prior decisions. A correction previews the file again and asks you to resolve overlaps before replacing its rows and coverage. Cancel leaves the ledger untouched. Resolve all rejected rows before replacing an import.

## Bank access

No live Teller control is included. The [authentication](https://www.teller.io/docs/api/authentication/), [environments](https://www.teller.io/docs/guides/environments/) and [Connect](https://www.teller.io/docs/guides/connect/) pages were unreachable during verification. Direct production enrollment, client certificate handling, CORS and read-only transaction retrieval remain unverified. Neither sandbox nor live accounts were connected. No proxy, helper or bank credentials are used.

## Questions and disclosure

**Built-in calculations** are local shortcuts. Use the visible prompts, enter a shortcut name, or try “What about groceries?” in the sample. The initial arrow also runs “What if I skip that dinner?” without sending anything. Use filters on your own ledger to set inclusive dates, a comparison, account, category and merchant. Merchant searches match any description containing the search text, ignoring case. Check the included names in the receipt. Exclusions only affect the view. Undo or reset to restore rows.

Open **Settings** under the question field. A model interprets your question as a read-only operation. The browser validates the operation, performs the calculation, and renders the scope and receipt. Check the scope, since models can misunderstand a question. Recurring candidates are estimates. Imported descriptions are rendered as text. Neither raw responses nor model-calculated amounts are displayed.

- **Local** accepts HTTP or HTTPS on localhost, 127.0.0.1 or [::1], with an optional port and /v1. Enter the running server's model ID. Test connection requests /v1/models. Questions POST to /v1/chat/completions with no authentication. Configure the server to permit only a trusted app origin. Browser CORS, local network permissions or mixed-content rules can block requests. Leave browser protections enabled and use built-in mode if unavailable. Check your model server's logging and forwarding policy.
- **OpenRouter** requires your model ID and key. Review each request before sending. The JSON preview contains the question, date context, model and interpretation instructions. Anything you type may go to OpenRouter and a downstream model provider and may incur costs. The key goes in the authorization header to OpenRouter only. There is no automatic retry or provider fallback. Cancelling after a request has left the browser cannot recall it or reverse a charge.

## Device privacy

By default imports and keys live in the current tab. **Save on device** stores one ledger in IndexedDB using Web Crypto AES-256-GCM, a fresh 96-bit IV per write, and a non-exportable key derived by PBKDF2-SHA-256 with 600,000 iterations and a random 128-bit salt. Choose a strong unique passphrase. The passphrase and derived key are never written by the app. Saving an OpenRouter key requires a separate checkbox in an unlocked ledger. Uncheck and apply to remove its saved copy. The active provider resets on reload.

Lock after use. Reload and five minutes of inactivity lock saved ledgers. A browser can delay timers in background tabs. Other open tabs receive lock and deletion notifications where BroadcastChannel is available. A revision check prevents stale writes even without notifications. Close all tabs on shared devices. Erase removes this app's saved record, not original exports, browser backups, other apps or data already sent. Clearing site data, browser eviction and lost passphrases can permanently lose access. Retain source files securely.

The app loads local assets and has no telemetry. Paths on the portfolio share one security origin. Other same-origin scripts can access stored ciphertext and a compromised page, extension, browser or device can expose unlocked data. For sensitive use, serve only the built files on a dedicated HTTPS origin or isolated localhost port, with no unrelated scripts or service workers. Use a trusted browser profile.

## Build and verify

Use Node 24, npm and Chrome. From the repository root, serve the committed production page in isolation with the following commands on macOS or Linux.

```sh
demo=$(mktemp -d)
mkdir -p "$demo/projects/expense-explorer"
cp -R projects/expense-explorer/index.html projects/expense-explorer/assets "$demo/projects/expense-explorer/"
python3 -m http.server 8787 --bind 127.0.0.1 --directory "$demo"
```

Open [the demo](http://127.0.0.1:8787/projects/expense-explorer/). The sample works without a key, including transaction review and follow-ups after static files load. Refresh requires the static host. Opening the page via file URL is unsupported.

Run the following from the repository root to rebuild and test.

```sh
(cd projects/expense-explorer && npm ci && npm run lint && npm run build)
tools=$(mktemp -d)
npm install --prefix "$tools" --no-save playwright-core
NODE_PATH="$tools/node_modules" node --test tests/expense.cjs tests/homepage.cjs
```

The build type-checks, uses `index.html.source`, publishes the generated entry and local assets under the portfolio subpath and restores the old entry on failure. The sample download comes directly from the fixture. Browser tests use fictional statements and intercepted model responses. These checks do not establish live inference or live bank support.
