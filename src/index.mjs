// ReceiptEdit API client. Zero dependencies. Works in Node 18+, browsers, Deno, Bun and edge runtimes.
// Docs: https://receiptedit.com/developers

const VERSION = '1.0.0';
const DEFAULT_BASE_URL = 'https://receiptedit.com';

/** Error returned by the API, or a network failure (status 0). */
class ReceiptEditError extends Error {
  constructor(message, { status = 0, code = 'ERROR', field, details, retryAfter, body, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ReceiptEditError';
    this.status = status;
    this.code = code;
    this.field = field;
    this.details = details;
    this.retryAfter = retryAfter;
    this.body = body;
  }
}

function randomUUID() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isNode() {
  return typeof process !== 'undefined' && !!(process.versions && process.versions.node) && typeof window === 'undefined';
}

function envApiKey() {
  try {
    return isNode() && process.env ? process.env.RECEIPTEDIT_API_KEY : undefined;
  } catch {
    return undefined;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfter(value) {
  if (value == null || value === '') return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, (date - Date.now()) / 1000);
}

/** Codes that are safe to retry after waiting Retry-After seconds. */
const RETRYABLE = new Set(['503:BUSY', '429:RATE_LIMITED', '409:IDEMPOTENCY_IN_PROGRESS']);

async function errorFromResponse(response) {
  const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
  let body;
  const text = await response.text().catch(() => '');
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  let code = `HTTP_${response.status}`;
  let message = `Request failed with HTTP ${response.status}`;
  let field;
  let details;
  if (body && typeof body === 'object') {
    if (body.error && typeof body.error === 'object') {
      code = body.error.code || code;
      message = body.error.message || message;
      field = body.error.field;
      details = Array.isArray(body.error.details) ? body.error.details : undefined;
    } else if (typeof body.error === 'string') {
      // Sales tax 404s: { error: "state_not_found" | "zip_not_found", message }
      code = body.error.toUpperCase();
      message = body.message || message;
    }
  }
  return new ReceiptEditError(message, { status: response.status, code, field, details, retryAfter, body });
}

function normalizeState(state) {
  if (typeof state !== 'string' || !state.trim()) throw new ReceiptEditError('state must be a state name, slug or two-letter code, for example "california", "New York" or "TX".', { code: 'INVALID_INPUT', field: 'state' });
  return encodeURIComponent(state.trim().toLowerCase().replace(/[\s_]+/g, '-'));
}

function normalizeZip(zip) {
  const value = String(zip == null ? '' : zip).trim();
  if (!/^\d{5}(-?\d{4})?$/.test(value)) throw new ReceiptEditError('zip must be a 5-digit US ZIP code, for example "98101" or "98101-2034".', { code: 'INVALID_INPUT', field: 'zip' });
  return encodeURIComponent(value);
}

function looksLikePdf(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

class Documents {
  constructor(client, path) {
    this._client = client;
    this._path = path;
  }

  /**
   * Makes the document and returns the file bytes: PDF or PNG, or XML for the xrechnung,
   * xrechnung_cii and peppol e-invoice formats (check contentType).
   * @returns {Promise<{data: Uint8Array, contentType: string, fileName?: string, documentId?: string, total?: string, remainingMonth?: number, replayed: boolean, idempotencyKey: string}>}
   */
  async create(body, options = {}) {
    const payload = { ...body, output: 'file' };
    const { response, idempotencyKey } = await this._client._document(this._path, payload, options);
    const data = new Uint8Array(await response.arrayBuffer());
    const disposition = response.headers.get('content-disposition') || '';
    const match = /filename="([^"]+)"/.exec(disposition);
    return {
      data,
      contentType: response.headers.get('content-type') || 'application/octet-stream',
      fileName: match ? match[1] : undefined,
      ...documentHeaders(response),
      idempotencyKey,
    };
  }

  /** Makes the document and returns JSON with a download_url that works for 24 hours. */
  async createLink(body, options = {}) {
    const payload = { ...body, output: 'link' };
    const { response, idempotencyKey } = await this._client._document(this._path, payload, options);
    const json = await response.json();
    return { ...json, ...documentHeaders(response), idempotencyKey };
  }

  /** Works out the totals without making a file. No key needed and not counted. */
  totals(body, options = {}) {
    return this._client._json('POST', `${this._path}/totals`, body, options);
  }
}

function documentHeaders(response) {
  const remaining = response.headers.get('x-ratelimit-remaining-month');
  return {
    documentId: response.headers.get('x-receiptedit-document-id') || undefined,
    total: response.headers.get('x-receiptedit-total') || undefined,
    remainingMonth: remaining == null || remaining === '' ? undefined : Number(remaining),
    replayed: response.headers.get('idempotent-replayed') === 'true',
  };
}

class SalesTax {
  constructor(client) {
    this._client = client;
  }

  /** All 50 states with base and average combined rates. */
  list(options = {}) {
    return this._client._json('GET', '/api/v1/sales-tax', undefined, options);
  }

  /** One state by slug ("new-york"), name ("New York") or code ("NY"). */
  async get(state, options = {}) {
    return this._client._json('GET', `/api/v1/sales-tax/${normalizeState(state)}`, undefined, options);
  }

  /** Combined state and local rate for a US ZIP code ("98101" or "98101-2034"). */
  async zip(zip, options = {}) {
    return this._client._json('GET', `/api/v1/sales-tax/zip/${normalizeZip(zip)}`, undefined, options);
  }
}

class EInvoices {
  constructor(client) {
    this._client = client;
  }

  /**
   * Checks an XRechnung, Peppol, UBL, CII, Factur-X or ZUGFeRD file against the official rules.
   * file: XML text, or the bytes of an XML or PDF file (Uint8Array, ArrayBuffer, Blob). No key needed. Max 10 MB.
   */
  async validate(file, options = {}) {
    let bytes;
    let contentType = options.contentType;
    if (typeof file === 'string') {
      bytes = new TextEncoder().encode(file);
      contentType = contentType || 'application/xml';
    } else if (typeof Blob !== 'undefined' && file instanceof Blob) {
      bytes = new Uint8Array(await file.arrayBuffer());
      if (!contentType && /pdf|xml/.test(file.type)) contentType = file.type;
    } else if (file instanceof ArrayBuffer) {
      bytes = new Uint8Array(file);
    } else if (ArrayBuffer.isView(file)) {
      bytes = new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
    } else {
      throw new ReceiptEditError('file must be XML text, a Uint8Array, an ArrayBuffer or a Blob.', { code: 'INVALID_INPUT', field: 'file' });
    }
    contentType = contentType || (looksLikePdf(bytes) ? 'application/pdf' : 'application/xml');
    const response = await this._client._request('POST', '/api/v1/einvoices/validate', undefined, { ...options, rawBody: bytes, contentType }, false);
    return response.json();
  }
}

class ReceiptEdit {
  /**
   * @param {object} [options]
   * @param {string} [options.apiKey] Free key from https://receiptedit.com/account/developer. In Node, RECEIPTEDIT_API_KEY is used when this is missing.
   * @param {string} [options.baseUrl] Defaults to https://receiptedit.com
   * @param {number} [options.maxRetries] Retries on BUSY, per-minute limits and network errors. Default 2.
   * @param {number} [options.maxRetryDelay] Longest wait in seconds before a retry. Default 60.
   * @param {number} [options.timeout] Milliseconds per attempt. Default 60000.
   * @param {typeof fetch} [options.fetch] Custom fetch.
   */
  constructor(options = {}) {
    this.apiKey = options.apiKey !== undefined ? options.apiKey : envApiKey();
    this.baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.maxRetries = options.maxRetries === undefined ? 2 : Math.max(0, Math.floor(options.maxRetries));
    this.maxRetryDelay = options.maxRetryDelay === undefined ? 60 : options.maxRetryDelay;
    this.timeout = options.timeout === undefined ? 60000 : options.timeout;
    this._fetch = options.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    if (!this._fetch) throw new Error('No fetch found. Use Node 18 or newer, or pass options.fetch.');
    this.invoices = new Documents(this, '/api/v1/invoices');
    this.receipts = new Documents(this, '/api/v1/receipts');
    this.salesTax = new SalesTax(this);
    this.einvoices = new EInvoices(this);
  }

  /** Invoice and receipt layouts, document types and languages. No key needed. */
  layouts(options = {}) {
    return this._json('GET', '/api/v1/layouts', undefined, options);
  }

  async _json(method, path, body, options) {
    const response = await this._request(method, path, body, options, false);
    return response.json();
  }

  async _document(path, body, options) {
    if (!this.apiKey) {
      throw new ReceiptEditError('An API key is needed to make documents. Get a free key at https://receiptedit.com/account/developer.', { status: 401, code: 'KEY_REQUIRED' });
    }
    // One key for every attempt of this call, so a retry never makes a second document.
    const idempotencyKey = options.idempotencyKey || randomUUID();
    const response = await this._request('POST', path, body, { ...options, idempotencyKey }, true);
    return { response, idempotencyKey };
  }

  async _request(method, path, body, options = {}, auth) {
    const headers = { Accept: 'application/json, application/pdf, image/png, application/xml' };
    if (options.rawBody !== undefined) headers['Content-Type'] = options.contentType || 'application/octet-stream';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth) headers.Authorization = `Bearer ${this.apiKey}`;
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
    // Browsers would send a CORS preflight for extra headers, so only Node gets a User-Agent.
    if (isNode()) headers['User-Agent'] = `receiptedit-js/${VERSION}`;
    const init = { method, headers, body: options.rawBody !== undefined ? options.rawBody : body === undefined ? undefined : JSON.stringify(body) };
    const url = `${this.baseUrl}${path}`;
    const maxRetries = options.maxRetries === undefined ? this.maxRetries : options.maxRetries;

    for (let attempt = 0; ; attempt += 1) {
      const controller = new AbortController();
      const outer = options.signal;
      const forward = () => controller.abort(outer.reason);
      if (outer) {
        if (outer.aborted) controller.abort(outer.reason);
        else outer.addEventListener('abort', forward, { once: true });
      }
      const timer = this.timeout ? setTimeout(() => controller.abort(new ReceiptEditError(`No answer within ${this.timeout} ms`, { code: 'TIMEOUT' })), this.timeout) : undefined;
      let response;
      try {
        response = await this._fetch(url, { ...init, signal: controller.signal });
      } catch (cause) {
        if (outer && outer.aborted) throw cause;
        const error = cause instanceof ReceiptEditError ? cause : new ReceiptEditError(`Network error: ${cause && cause.message ? cause.message : cause}`, { code: 'NETWORK_ERROR', cause });
        if (attempt < maxRetries) {
          await sleep(Math.min(1000 * 2 ** attempt, this.maxRetryDelay * 1000), outer);
          continue;
        }
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
        if (outer) outer.removeEventListener('abort', forward);
      }
      if (response.ok) return response;
      const error = await errorFromResponse(response);
      const wait = error.retryAfter === undefined ? 1 : error.retryAfter;
      if (attempt < maxRetries && RETRYABLE.has(`${error.status}:${error.code}`) && wait <= this.maxRetryDelay) {
        await sleep(wait * 1000, outer);
        continue;
      }
      throw error;
    }
  }
}

export { ReceiptEdit, ReceiptEditError, VERSION, DEFAULT_BASE_URL };
export default ReceiptEdit;
