# Expense Explorer

A browser-only spending journal. Open the sample, view both months, exclude the Juniper dinner and undo. All sample transactions are fictional. Choose **Use my data** to download the same rows as CSV or preview a statement.

## Imports

Use UTF-8 CSV with a header, comma, semicolon or tab separators, double quotes and doubled interior quotes. Each file covers a single account and currency. Use consistent source and account labels. Select the column mapping, year/month/day, day/month/year or month/day/year with a four-digit year (1900–2099), decimal point or comma, and debit sign. Supply date, description and a signed amount or separate positive debit and credit columns. Optional fields include category, ID, currency, status and type. Use ISO currency codes and the currency's minor-unit precision. Each file is limited to 2 MB, 2,000 records, 64 columns and 300 characters per field. A ledger accepts 10,000 rows and absolute nonzero amounts up to 100 billion minor units per row.

Review the proposed classifications before confirming. Spending is positive and refunds negative. Only posted purchases less identified refunds count. Transfers, card payments, pending, income and unresolved items appear separately. Dates are inclusive. Only confirm coverage for complete statements. Gaps, missing dates or rejected rows leave coverage partial. Recurring estimates match identical merchant names and amounts in the same account and currency 26–35 days apart.

Exact file replays are recognized per account. Bank IDs are scoped to source and account. Changed IDs, overlapping rows without reliable IDs and same-merchant pending/posted pairs within 14 days may need review. Check changed descriptions or longer settlement delays manually. A skipped row stays skipped on replay of that file.

## Bank access

No live Teller control is included. The [authentication](https://www.teller.io/docs/api/authentication/), [environments](https://www.teller.io/docs/guides/environments/) and [Connect](https://www.teller.io/docs/guides/connect/) pages were unreachable during verification. Direct production enrollment, client certificate handling, CORS and read-only transaction retrieval remain unverified. Neither sandbox nor live accounts were connected. No proxy, helper or bank credentials are used.
