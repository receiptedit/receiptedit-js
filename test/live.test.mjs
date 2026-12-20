// Live tests against a running ReceiptEdit server.
//   RECEIPTEDIT_BASE_URL   default http://localhost:3074
//   RECEIPTEDIT_TEST_KEY or RECEIPTEDIT_TEST_KEY_FILE  key for the document tests (skipped without one)
// The document tests make 4 documents, 1 XRechnung XML and 1 refused request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ReceiptEdit, ReceiptEditError } from '../dist/index.mjs';

const baseUrl = process.env.RECEIPTEDIT_BASE_URL || 'http://localhost:3074';
const key = process.env.RECEIPTEDIT_TEST_KEY || (process.env.RECEIPTEDIT_TEST_KEY_FILE ? readFileSync(process.env.RECEIPTEDIT_TEST_KEY_FILE, 'utf8').trim() : '');
const noKey = key ? false : 'set RECEIPTEDIT_TEST_KEY or RECEIPTEDIT_TEST_KEY_FILE';

const free = new ReceiptEdit({ baseUrl, apiKey: '' });
const client = new ReceiptEdit({ baseUrl, apiKey: key });
const today = new Date().toISOString().slice(0, 10);

const invoice = {
  number: 'INV-SDK-JS-1',
  date: today,
  seller: { name: 'Northwind Studio', address: '12 Market Street\nPortland, OR 97205', email: 'billing@northwind.example' },
  buyer: { name: 'Contoso Ltd' },
  items: [
    { description: 'Website design', quantity: 1, unit_price: 1200 },
    { description: 'Hosting (12 months)', quantity: 12, unit_price: 15 },
  ],
  tax_rate: 8.25,
  tax_label: 'Sales tax',
};

const receipt = {
  number: 'R-SDK-JS-1',
  date: today,
  time: '14:05',
  seller: { name: 'Elm Street Bakehouse', address: '5 Elm Street\nAustin, TX 78701' },
  items: [{ description: 'Sourdough loaf', quantity: 2, unit_price: 6.5 }, { description: 'Latte', unit_price: 4.75 }],
  tax_rate: 8.25,
  payment_method: 'Card',
  format: 'png',
};

test('layouts', async () => {
  const layouts = await free.layouts();
  assert.deepEqual(layouts.invoice.map(l => l.id), ['classic', 'modern']);
  assert.ok(layouts.receipt.some(l => l.id === 'thermal'));
  assert.ok(layouts.languages.some(l => l.code === 'de'));
});

test('sales tax list and one state by slug, name and code', async () => {
  const all = await free.salesTax.list();
  assert.equal(all.total_states, 50);
  assert.equal(all.states.length, 50);
  const ca = await free.salesTax.get('california');
  assert.equal(ca.state_code, 'CA');
  assert.equal(ca.state_sales_tax_pct, 7.25);
  assert.equal((await free.salesTax.get('New York')).slug, 'new-york');
  assert.equal((await free.salesTax.get('TX')).state, 'Texas');
  await assert.rejects(free.salesTax.get('atlantis'), err => err instanceof ReceiptEditError && err.status === 404 && err.code === 'STATE_NOT_FOUND');
});

test('invoice and receipt totals need no key', async () => {
  const totals = await free.invoices.totals(invoice);
  assert.equal(totals.totals.subtotal, 1380);
  assert.equal(totals.totals.tax, 113.85);
  assert.equal(totals.totals.total, 1493.85);
  const r = await free.receipts.totals(receipt);
  assert.equal(r.totals.subtotal, 17.75);
  await assert.rejects(free.invoices.totals({ ...invoice, items: [{ description: 'x', unit_price: 'ten' }] }),
    err => err.status === 400 && err.code === 'INVALID_INPUT' && err.field === 'items[0].unit_price');
});

test('a wrong key is refused with INVALID_KEY', async () => {
  const bad = new ReceiptEdit({ baseUrl, apiKey: 're_live_' + 'x'.repeat(32) });
  await assert.rejects(bad.invoices.create(invoice), err => err.status === 401 && err.code === 'INVALID_KEY');
});

test('invoice PDF', { skip: noKey }, async () => {
  const result = await client.invoices.create(invoice);
  assert.equal(result.contentType, 'application/pdf');
  assert.equal(new TextDecoder().decode(result.data.slice(0, 5)), '%PDF-');
  assert.match(result.documentId, /^[0-9a-f-]{36}$/);
  assert.equal(result.total, '1493.85 USD');
  assert.equal(typeof result.remainingMonth, 'number');
  assert.equal(result.replayed, false);
});

test('repeating an Idempotency-Key returns the same document', { skip: noKey }, async () => {
  const idempotencyKey = `sdk-js-${Date.now()}`;
  const first = await client.invoices.createLink(invoice, { idempotencyKey });
  assert.match(first.download_url, /^https?:\/\//);
  assert.equal(first.totals.total, 1493.85);
  const again = await client.invoices.createLink(invoice, { idempotencyKey });
  assert.equal(again.document_id, first.document_id);
  assert.equal(again.replayed, true);
});

test('receipt PNG', { skip: noKey }, async () => {
  const result = await client.receipts.create(receipt);
  assert.equal(result.contentType, 'image/png');
  assert.deepEqual([...result.data.slice(1, 4)], [0x50, 0x4e, 0x47]);
  assert.equal(result.total, '19.21 USD');
});

const xrechnung = {
  language: 'de', currency: 'EUR', number: 'RE-SDK-JS-1', date: today, tax_rate: 19, tax_label: 'USt.',
  seller: { name: 'Lindenhof Druckerei GmbH', street: 'Lindenstrasse 4', postal_code: '10969', city: 'Berlin', country: 'DE', tax_id: 'DE123456789',
    contact_name: 'Rechnungsstelle', phone: '+49 30 1234567', email: 'rechnung@lindenhof.example' },
  buyer: { name: 'Stadtwerke Musterstadt', street: 'Am Markt 1', postal_code: '12345', city: 'Musterstadt', country: 'DE', email: 'eingang@stadtwerke.example' },
  items: [{ description: 'Broschueren A5, 500 Stueck', quantity: 1, unit: 'pcs', unit_price: 420 }, { description: 'Satz und Gestaltung', quantity: 3, unit: 'hour', unit_price: 65 }],
  einvoice: { format: 'xrechnung', buyer_reference: '991-01234-56', payment: { iban: 'DE02 1203 0000 0000 2020 51', account_name: 'Lindenhof Druckerei GmbH' } },
};

test('ZIP sales tax, including ZIP+4 and an unknown ZIP', async () => {
  const seattle = await free.salesTax.zip('98101');
  assert.equal(seattle.state_code, 'WA');
  assert.equal(typeof seattle.rate_pct, 'number');
  assert.ok(Array.isArray(seattle.rates) && seattle.rates.length > 0);
  assert.ok(['address', 'zip_plus_4', 'zip', 'estimate', 'statewide', 'state_only'].includes(seattle.accuracy));
  assert.equal((await free.salesTax.zip('98101-2034')).state_code, 'WA');
  await assert.rejects(free.salesTax.zip('00000'), err => err.status === 404 && err.code === 'ZIP_NOT_FOUND');
});

test('e-invoice input problems come back as EINVOICE_INPUT (checked on the free totals call)', async () => {
  const ok = await free.invoices.totals(xrechnung);
  assert.equal(ok.totals.total, 731.85);
  const { country, ...seller } = xrechnung.seller;
  await assert.rejects(free.invoices.totals({ ...xrechnung, seller }), err => err.status === 422 && err.code === 'EINVOICE_INPUT' && err.field === 'seller.country');
});

test('validate reports a broken e-invoice', async () => {
  const report = await free.einvoices.validate('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/>');
  assert.equal(report.valid, false);
  assert.equal(report.syntax, 'UBL');
  assert.ok(report.errors.length > 0 && report.errors[0].rule);
});

test('XRechnung comes back as XML and passes validate', { skip: noKey }, async () => {
  const result = await client.invoices.create(xrechnung, { idempotencyKey: `sdk-js-xrechnung-${today}` });
  assert.match(result.contentType, /xml/);
  const xml = new TextDecoder().decode(result.data);
  assert.match(xml, /^<\?xml/);
  assert.match(xml, /991-01234-56/);
  const report = await free.einvoices.validate(result.data);
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test('famous brand names are refused', { skip: noKey }, async () => {
  await assert.rejects(client.receipts.create({ ...receipt, seller: { name: 'Walmart' } }), err => err.status === 422 && err.code === 'BRAND_NOT_ALLOWED' && err.field === 'seller.name');
});
