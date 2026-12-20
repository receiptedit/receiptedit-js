# receiptedit

Official JavaScript and TypeScript client for the free [ReceiptEdit API](https://receiptedit.com/developers).

- Make invoices, quotes, estimates, proforma invoices, credit notes, purchase orders, packing slips and receipts as PDF or PNG, in 11 languages.
- Work out document totals (no key needed).
- Make EU e-invoices: Factur-X, ZUGFeRD, XRechnung (UBL or CII) and Peppol BIS Billing 3.0, checked against the official rules.
- Check any e-invoice file against the official rules (no key needed).
- Look up 2026 US sales tax rates by state or by ZIP code (no key needed).

Zero runtime dependencies. ESM and CommonJS. Types included. Works in Node 18 or newer, Deno, Bun, browsers and edge runtimes (keep your API key on the server; in the browser use only the no-key calls).

## Install

```sh
npm install receiptedit
```

## Get a key

Making documents needs a free key from https://receiptedit.com/account/developer (300 documents a month, 10 a minute). Totals, layouts and sales tax need no key and do not count.

## Make an invoice PDF

```js
import { writeFile } from 'node:fs/promises';
import { ReceiptEdit } from 'receiptedit';

const client = new ReceiptEdit({ apiKey: process.env.RECEIPTEDIT_API_KEY });

const invoice = await client.invoices.create({
  number: 'INV-1001',
  date: '2026-12-19',
  due_date: '2027-01-18',
  seller: { name: 'Northwind Studio', address: '12 Market Street\nPortland, OR 97205', email: 'billing@northwind.example' },
  buyer: { name: 'Contoso Ltd', address: '400 Pine Avenue\nSeattle, WA 98101' },
  items: [
    { description: 'Website design', quantity: 1, unit_price: 1200 },
    { description: 'Hosting (12 months)', quantity: 12, unit_price: 15 },
  ],
  tax_rate: 8.25,
  tax_label: 'Sales tax',
  notes: 'Thank you for your business.',
});

await writeFile('invoice.pdf', invoice.data);
console.log(invoice.documentId, invoice.total, invoice.remainingMonth);
```

`create()` returns:

| Field | Meaning |
| --- | --- |
| `data` | The file as a `Uint8Array` |
| `contentType` | `application/pdf` or `image/png` |
| `fileName` | Suggested file name |
| `documentId` | ID stamped into the file |
| `total` | Document total and currency, for example `"1493.85 USD"` |
| `remainingMonth` | Documents left this month |
| `replayed` | `true` when the answer is a stored copy for a repeated Idempotency-Key |
| `idempotencyKey` | The key that was sent |

In the browser, turn the bytes into a download with `new Blob([invoice.data], { type: invoice.contentType })`.

## Get a download link instead of the file

```js
const link = await client.receipts.createLink({
  seller: { name: 'Elm Street Bakehouse', address: '5 Elm Street\nAustin, TX 78701' },
  items: [{ description: 'Sourdough loaf', quantity: 2, unit_price: 6.5 }, { description: 'Latte', unit_price: 4.75 }],
  tax_rate: 8.25,
  payment_method: 'Card',
});
console.log(link.download_url); // works for 24 hours
```

## Totals without a file (no key)

```js
const { totals } = await new ReceiptEdit().invoices.totals({
  seller: { name: 'Northwind Studio' },
  items: [{ description: 'Consulting', quantity: 3, unit_price: 85 }],
  tax_rate: 8.25,
});
console.log(totals.subtotal, totals.tax, totals.total);
```

## Sales tax (no key)

```js
const client = new ReceiptEdit();
const all = await client.salesTax.list();        // all 50 states
const ny = await client.salesTax.get('New York'); // slug, name or two-letter code
console.log(ny.state_sales_tax_pct, ny.avg_combined_sales_tax_pct);
```

### By ZIP code (no key)

```js
const zip = await client.salesTax.zip('98101'); // or '98101-2034'
console.log(zip.rate_pct, zip.accuracy, zip.mixed);
for (const rate of zip.rates) console.log(rate.jurisdiction, rate.combined_rate_pct, rate.share);
```

`rate_pct` is the rate for most of the ZIP. When parts of a ZIP have different rates, `mixed` is `true` and `rates` lists each one with its `share`. `accuracy` says how exact the answer is (`address`, `zip_plus_4`, `zip`, `estimate`, `statewide` or `state_only`). An unknown ZIP throws `ZIP_NOT_FOUND`.

Sales tax data is free for any use with a visible link to ReceiptEdit (https://receiptedit.com).

## Layouts, document types and languages (no key)

```js
const { invoice, receipt, document_types, languages } = await client.layouts();
```

## More document options

Every field from the [OpenAPI file](https://receiptedit.com/api/v1/openapi.json) works, and the TypeScript types list them all. A few examples:

```js
// GST invoice with CGST and SGST, prices include tax, in Hindi labels
await client.invoices.create({
  language: 'hi', currency: 'INR', locale: 'en-IN',
  seller: { name: 'Northwind Studio', tax_id: '27ABCDE1234F1Z5' },
  items: [{ description: 'Design work', quantity: 1, unit_price: 11800 }],
  taxes: [{ label: 'CGST', rate: 9 }, { label: 'SGST', rate: 9 }],
  prices_include_tax: true,
  qr_code: { data: 'upi://pay?pa=northwind@bank&am=11800', label: 'Pay by UPI' },
});

// A quote in the modern layout as PNG
await client.invoices.create({ document_type: 'quote', layout: 'modern', format: 'png', valid_until: '2027-01-31', seller: { name: 'Northwind Studio' }, items: [{ description: 'Logo design', unit_price: 450 }] });
```

## EU e-invoices

Add an `einvoice` object to an invoice. `facturx` and `zugferd` return a Factur-X / ZUGFeRD PDF with the XML inside. `xrechnung`, `xrechnung_cii` and `peppol` return XML (`contentType` is `application/xml`). E-invoices need net prices, one VAT rate per line, a number, a date, and the seller and buyer country; parties can use `street`, `postal_code`, `city`, `country`, `contact_name`, `company_id` and `electronic_address`.

```js
const xml = await client.invoices.create({
  language: 'de', currency: 'EUR', number: 'RE-2026-0042', date: '2026-12-19', tax_rate: 19, tax_label: 'USt.',
  seller: { name: 'Lindenhof Druckerei GmbH', street: 'Lindenstrasse 4', postal_code: '10969', city: 'Berlin', country: 'DE',
            tax_id: 'DE123456789', contact_name: 'Rechnungsstelle', phone: '+49 30 1234567', email: 'rechnung@lindenhof.example' },
  buyer: { name: 'Stadtwerke Musterstadt', street: 'Am Markt 1', postal_code: '12345', city: 'Musterstadt', country: 'DE' },
  items: [{ description: 'Broschueren A5, 500 Stueck', quantity: 1, unit: 'pcs', unit_price: 420 }],
  einvoice: { format: 'xrechnung', buyer_reference: '991-01234-56', payment: { iban: 'DE02 1203 0000 0000 2020 51' } },
});
await writeFile('RE-2026-0042.xml', xml.data);
```

With `createLink()` the answer also has `pdf_download_url` (a readable PDF copy of an XML e-invoice) and `einvoice: { format, standard, valid }`.

Every file is checked before it is returned. Missing input throws `EINVOICE_INPUT` (with `field`); a failed official rule throws `EINVOICE_RULES_FAILED` with the rules in `error.details`:

```js
try {
  await client.invoices.create(body);
} catch (error) {
  if (error.code === 'EINVOICE_RULES_FAILED') for (const issue of error.details) console.log(issue.rule, issue.message);
}
```

Tip: `invoices.totals()` runs the same input checks for free, so you can test an e-invoice body without using your monthly allowance.

### Check an e-invoice file (no key)

```js
const report = await client.einvoices.validate(await readFile('invoice.xml', 'utf8')); // XML text, or XML or PDF bytes
console.log(report.valid, report.format);
for (const issue of report.errors) console.log(issue.rule, issue.message);
```

Up to 10 MB, 20 checks a minute. Nothing is stored.

## Retries and safe repeats

The client retries up to 2 times when the API answers `503 BUSY`, `429 RATE_LIMITED` (the per-minute limit) or `409 IDEMPOTENCY_IN_PROGRESS`, waiting the number of seconds in `Retry-After`. It also retries network errors. It does not retry the monthly limit or input errors.

Every `create()` and `createLink()` call sends an `Idempotency-Key`. If you do not pass one, the client makes a random UUID and uses it for every attempt of that call, so a retry never makes a second document. Pass your own key (for example your order number) to make repeats safe across processes:

```js
await client.invoices.create(body, { idempotencyKey: `order-${order.id}` });
```

The same key with the same body returns the same document for 24 hours and does not count again. The same key with a different body is refused with `IDEMPOTENCY_KEY_REUSED`.

## Errors

Failed calls throw `ReceiptEditError`:

```js
import { ReceiptEditError } from 'receiptedit';

try {
  await client.invoices.create(body);
} catch (error) {
  if (error instanceof ReceiptEditError) {
    console.log(error.status, error.code, error.field, error.message, error.retryAfter, error.details);
  }
}
```

Common codes: `INVALID_INPUT` (400, `field` names the field), `EINVOICE_INPUT` and `EINVOICE_RULES_FAILED` (422, the second with `details`), `KEY_REQUIRED` and `INVALID_KEY` (401), `KEY_BLOCKED` (403), `BRAND_NOT_ALLOWED` (422, the API makes documents for your own business only), `IDEMPOTENCY_KEY_REUSED` (422), `RATE_LIMITED` and `MONTHLY_LIMIT` (429), `BUSY` (503), `STATE_NOT_FOUND` and `ZIP_NOT_FOUND` (404), and `NETWORK_ERROR` or `TIMEOUT` (status 0).

## Options

```js
new ReceiptEdit({
  apiKey: 're_live_...',          // in Node, RECEIPTEDIT_API_KEY is used when this is missing
  baseUrl: 'https://receiptedit.com',
  maxRetries: 2,
  maxRetryDelay: 60,              // seconds; a longer Retry-After is not waited for
  timeout: 60000,                 // milliseconds per attempt
  fetch: customFetch,             // optional
});
```

Each call also takes `{ signal, maxRetries }`.

## CommonJS

```js
const { ReceiptEdit } = require('receiptedit');
```

## Links

- Docs: https://receiptedit.com/developers
- OpenAPI: https://receiptedit.com/api/v1/openapi.json
- Postman collection: https://receiptedit.com/api/v1/postman.json
- Support: hello@receiptedit.com

## License

MIT
