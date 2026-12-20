// Retry, idempotency and error tests against a small local mock server. Makes no real documents.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ReceiptEdit, ReceiptEditError } from '../dist/index.mjs';
import cjs from '../dist/index.cjs';

let server;
let baseUrl;
let script = [];
const seen = [];

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const next = script.shift() || { status: 500, json: { error: { code: 'NO_SCRIPT', message: 'no script' } } };
      const headers = { ...(next.headers || {}) };
      if (next.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        res.writeHead(next.status, headers);
        res.end(JSON.stringify(next.json));
      } else {
        res.writeHead(next.status, headers);
        res.end(next.raw || '');
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

function reset(steps) {
  script = steps;
  seen.length = 0;
}

const pdf = { status: 200, raw: '%PDF-1.7 fake', headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="invoice-INV-1.pdf"', 'X-ReceiptEdit-Document-Id': '11111111-2222-4333-8444-555555555555', 'X-ReceiptEdit-Total': '22 USD', 'X-RateLimit-Remaining-Month': '299' } };
const busy = { status: 503, json: { error: { code: 'BUSY', message: 'busy' } }, headers: { 'Retry-After': '0' } };
const perMinute = { status: 429, json: { error: { code: 'RATE_LIMITED', message: 'slow down' } }, headers: { 'Retry-After': '0' } };
const body = { seller: { name: 'Northwind Studio' }, items: [{ description: 'Design', quantity: 1, unit_price: 20 }] };

test('default base URL is production', () => {
  const client = new ReceiptEdit({ apiKey: 're_live_x' });
  assert.equal(client.baseUrl, 'https://receiptedit.com');
});

test('CommonJS build exposes the same classes', () => {
  assert.equal(typeof cjs.ReceiptEdit, 'function');
  assert.equal(typeof cjs.ReceiptEditError, 'function');
  assert.equal(cjs.default, cjs.ReceiptEdit);
});

test('create retries BUSY with the same Idempotency-Key and returns headers', async () => {
  reset([busy, perMinute, pdf]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  const result = await client.invoices.create(body);
  assert.equal(seen.length, 3);
  const keys = new Set(seen.map(s => s.headers['idempotency-key']));
  assert.equal(keys.size, 1, 'every attempt sends the same key');
  assert.match([...keys][0], /^[0-9a-f-]{36}$/);
  assert.equal(result.idempotencyKey, [...keys][0]);
  assert.equal(seen[0].headers.authorization, 'Bearer re_live_test');
  assert.equal(JSON.parse(seen[0].body).output, 'file');
  assert.ok(result.data instanceof Uint8Array);
  assert.equal(new TextDecoder().decode(result.data.slice(0, 5)), '%PDF-');
  assert.equal(result.documentId, '11111111-2222-4333-8444-555555555555');
  assert.equal(result.total, '22 USD');
  assert.equal(result.remainingMonth, 299);
  assert.equal(result.fileName, 'invoice-INV-1.pdf');
});

test('gives up after 2 retries and throws the last error', async () => {
  reset([busy, busy, busy, pdf]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  await assert.rejects(client.receipts.create(body), err => err instanceof ReceiptEditError && err.status === 503 && err.code === 'BUSY');
  assert.equal(seen.length, 3);
  script = [];
});

test('your own Idempotency-Key is used as given', async () => {
  reset([pdf]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  const result = await client.invoices.create(body, { idempotencyKey: 'order-1001' });
  assert.equal(seen[0].headers['idempotency-key'], 'order-1001');
  assert.equal(result.idempotencyKey, 'order-1001');
});

test('monthly limit and input errors are not retried', async () => {
  reset([{ status: 429, json: { error: { code: 'MONTHLY_LIMIT', message: 'used up' } }, headers: { 'Retry-After': '0' } }]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  await assert.rejects(client.invoices.create(body), err => err.code === 'MONTHLY_LIMIT' && err.retryAfter === 0);
  assert.equal(seen.length, 1);
  reset([{ status: 400, json: { error: { code: 'INVALID_INPUT', message: 'bad', field: 'items[0].unit_price' } } }]);
  await assert.rejects(client.invoices.totals(body), err => err.status === 400 && err.field === 'items[0].unit_price');
  assert.equal(seen.length, 1);
});

test('a Retry-After longer than maxRetryDelay is not waited for', async () => {
  reset([{ ...perMinute, headers: { 'Retry-After': '60' } }]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl, maxRetryDelay: 5 });
  await assert.rejects(client.invoices.create(body), err => err.code === 'RATE_LIMITED' && err.retryAfter === 60);
  assert.equal(seen.length, 1);
});

test('createLink sends output link and returns the JSON', async () => {
  reset([{ status: 200, json: { document_id: 'abc', download_url: 'https://example.com/f', expires_at: '2026-12-20T00:00:00Z', file_name: 'r.pdf', format: 'pdf', totals: { total: 5 }, remaining: 10 }, headers: { 'X-RateLimit-Remaining-Month': '10', 'Idempotent-Replayed': 'true' } }]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  const link = await client.receipts.createLink(body);
  assert.equal(JSON.parse(seen[0].body).output, 'link');
  assert.equal(link.download_url, 'https://example.com/f');
  assert.equal(link.remainingMonth, 10);
  assert.equal(link.replayed, true);
});

test('no key: documents fail fast without a request; free endpoints send no Authorization', async () => {
  const saved = process.env.RECEIPTEDIT_API_KEY;
  delete process.env.RECEIPTEDIT_API_KEY;
  try {
    reset([{ status: 200, json: { invoice: [], receipt: [] } }]);
    const client = new ReceiptEdit({ baseUrl });
    await assert.rejects(client.invoices.create(body), err => err.code === 'KEY_REQUIRED');
    await client.layouts();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].headers.authorization, undefined);
  } finally {
    if (saved !== undefined) process.env.RECEIPTEDIT_API_KEY = saved;
  }
});

test('sales tax 404 becomes STATE_NOT_FOUND and names are turned into slugs', async () => {
  reset([{ status: 404, json: { error: 'state_not_found', message: 'Unknown state slug' } }]);
  const client = new ReceiptEdit({ baseUrl });
  await assert.rejects(client.salesTax.get('New Hampshire'), err => err.status === 404 && err.code === 'STATE_NOT_FOUND');
  assert.equal(seen[0].url, '/api/v1/sales-tax/new-hampshire');
});

test('network errors are retried, then thrown as NETWORK_ERROR', async () => {
  let calls = 0;
  const failing = async () => { calls += 1; throw new TypeError('fetch failed'); };
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl, fetch: failing, maxRetryDelay: 0 });
  await assert.rejects(client.salesTax.list(), err => err.code === 'NETWORK_ERROR' && err.status === 0);
  assert.equal(calls, 3);
});

test('ZIP lookups: format check before sending, ZIP_NOT_FOUND on 404', async () => {
  reset([{ status: 404, json: { error: 'zip_not_found', message: 'Send a 5-digit US ZIP code' } }]);
  const client = new ReceiptEdit({ baseUrl });
  await assert.rejects(client.salesTax.zip('9810'), err => err.code === 'INVALID_INPUT' && err.field === 'zip');
  assert.equal(seen.length, 0);
  await assert.rejects(client.salesTax.zip(' 00000 '), err => err.status === 404 && err.code === 'ZIP_NOT_FOUND');
  assert.equal(seen[0].url, '/api/v1/sales-tax/zip/00000');
});

test('einvoices.validate sends the raw file with the right Content-Type', async () => {
  const report = { valid: true, format: 'XRechnung (UBL)', errors: [], warnings: [] };
  reset([{ status: 200, json: report }, { status: 200, json: report }, { status: 200, json: report }]);
  const client = new ReceiptEdit({ baseUrl });
  assert.equal((await client.einvoices.validate('<Invoice/>')).valid, true);
  await client.einvoices.validate(new TextEncoder().encode('%PDF-1.7 fake'));
  await client.einvoices.validate(new Uint8Array([60, 63, 120, 109, 108]).buffer);
  assert.deepEqual(seen.map(s => s.headers['content-type']), ['application/xml', 'application/pdf', 'application/xml']);
  assert.equal(seen[0].body, '<Invoice/>');
  assert.equal(seen[0].headers.authorization, undefined);
});

test('e-invoice rule failures keep error.details', async () => {
  const details = [{ rule: 'BR-DE-15', message: 'Buyer reference is missing' }];
  reset([{ status: 422, json: { error: { code: 'EINVOICE_RULES_FAILED', message: 'rules failed', field: 'einvoice', details } } }]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  await assert.rejects(client.invoices.create(body), err => err.code === 'EINVOICE_RULES_FAILED' && err.details[0].rule === 'BR-DE-15');
  assert.equal(seen.length, 1);
});

test('XML e-invoices come back as bytes with the XML content type', async () => {
  reset([{ status: 200, raw: '<?xml version="1.0"?><Invoice/>', headers: { 'Content-Type': 'application/xml', 'Content-Disposition': 'attachment; filename="RE-1.xml"' } }]);
  const client = new ReceiptEdit({ apiKey: 're_live_test', baseUrl });
  const result = await client.invoices.create({ ...body, einvoice: { format: 'xrechnung' } });
  assert.equal(result.contentType, 'application/xml');
  assert.equal(result.fileName, 'RE-1.xml');
  assert.equal(new TextDecoder().decode(result.data).slice(0, 5), '<?xml');
  assert.equal(JSON.parse(seen[0].body).einvoice.format, 'xrechnung');
});
