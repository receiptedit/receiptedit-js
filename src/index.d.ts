// Types for the ReceiptEdit API client. Field names follow https://receiptedit.com/api/v1/openapi.json

export type Language = 'en' | 'es' | 'fr' | 'de' | 'pt' | 'it' | 'nl' | 'hi' | 'ar' | 'zh' | 'ja';
export type FileFormat = 'pdf' | 'png';

export interface Party {
  name?: string;
  /** Up to 6 lines, separated by \n. */
  address?: string;
  email?: string;
  phone?: string;
  website?: string;
  /** VAT, GST, EIN or other tax number to print. */
  tax_id?: string;
  /** Street and number. With city, postal_code and country, needed for e-invoices. */
  street?: string;
  city?: string;
  postal_code?: string;
  /** ISO 3166 two-letter code, for example DE. Required on e-invoices. */
  country?: string;
  /** Contact person (XRechnung needs the seller contact name, phone and email). */
  contact_name?: string;
  /** Company register number, for example HRB 12345 B. */
  company_id?: string;
  /** E-invoice address: an email, or a Peppol ID like 0088:5798000000001. */
  electronic_address?: string;
}

export interface Seller extends Party {
  /** Your business. Brand names from the ReceiptEdit catalog are refused with BRAND_NOT_ALLOWED. */
  name: string;
}

export interface Item {
  description: string;
  quantity?: number;
  /** Required except on packing slips. */
  unit_price?: number;
  unit?: string;
  /** This line's tax rate, when lines have different rates. */
  tax_rate?: number;
  /** false leaves this line untaxed. */
  taxable?: boolean;
  discount?: number;
  discount_percent?: number;
  /** E-invoices only: VAT category of this line (S standard; Z, E, AE, K, G or O for 0% lines). */
  tax_category?: VatCategory;
}

export type VatCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O';

export type EInvoiceFormat = 'facturx' | 'zugferd' | 'xrechnung' | 'xrechnung_cii' | 'peppol';

/**
 * Makes an EU e-invoice. facturx and zugferd return a Factur-X / ZUGFeRD PDF with the XML inside;
 * xrechnung, xrechnung_cii and peppol return XML (application/xml).
 */
export interface EInvoiceOptions {
  format: EInvoiceFormat;
  /** BT-10. Required for XRechnung (the Leitweg-ID). Peppol needs this or order_reference. */
  buyer_reference?: string;
  /** Buyer's purchase order number (BT-13). */
  order_reference?: string;
  /** YYYY-MM-DD. Defaults to the invoice date. */
  delivery_date?: string;
  period_start?: string;
  period_end?: string;
  payment?: {
    iban?: string;
    bic?: string;
    account_name?: string;
    /** UNTDID 4461 code: 58 SEPA credit transfer (default with an IBAN), 30 bank transfer, 48 card, 59 SEPA direct debit. */
    means_code?: string;
  };
  /** VAT category for lines without VAT. */
  zero_rate_category?: Exclude<VatCategory, 'S'>;
  /** Why there is no VAT (required for E). */
  exemption_reason?: string;
}

export interface EInvoiceIssue {
  rule?: string;
  message: string;
  /** XPath of the element. */
  location?: string;
  source?: string;
  field?: string;
  [key: string]: unknown;
}

export interface EInvoiceReport {
  valid: boolean;
  format: string;
  syntax: 'UBL' | 'CII' | null;
  document: string | null;
  customization_id: string | null;
  from_pdf: boolean;
  attachment: string | null;
  checks: Array<{ check: string; passed: boolean; errors: number; warnings: number }>;
  errors: EInvoiceIssue[];
  warnings: EInvoiceIssue[];
  rules: string;
  stored: false;
}

export interface TaxLine {
  label: string;
  rate: number;
}

export interface CustomField {
  label: string;
  value: string;
}

export type QrCode = string | { data: string; label?: string };

interface DocumentFields {
  format?: FileFormat;
  language?: Language;
  title?: string;
  number?: string;
  /** YYYY-MM-DD */
  date?: string;
  /** ISO 4217 code, for example USD or EUR. */
  currency?: string;
  /** For example en-US or de-DE. */
  locale?: string;
  seller: Seller;
  buyer?: Party;
  items: Item[];
  tax_rate?: number;
  tax_label?: string;
  /** Several taxes on every line, for example CGST and SGST. Up to 3. */
  taxes?: TaxLine[];
  prices_include_tax?: boolean;
  discount?: number;
  discount_percent?: number;
  shipping?: number;
  amount_paid?: number;
  notes?: string;
  custom_fields?: CustomField[];
  qr_code?: QrCode;
  /** Code 128 barcode text. */
  barcode?: string;
  /** PNG, JPEG or WebP data URL, 300 KB or smaller. */
  logo?: string;
  /** #RRGGBB */
  accent_color?: string;
  /** Set by the client: create() sends "file", createLink() sends "link". */
  output?: 'file' | 'link';
}

export interface InvoiceRequest extends DocumentFields {
  document_type?: 'invoice' | 'quote' | 'estimate' | 'proforma' | 'credit_note' | 'purchase_order' | 'packing_slip';
  layout?: 'classic' | 'modern';
  due_date?: string;
  valid_until?: string;
  ship_to?: Party;
  terms?: string;
  payment_details?: string;
  /** Makes an EU e-invoice (Factur-X, ZUGFeRD, XRechnung or Peppol) instead of a plain PDF. */
  einvoice?: EInvoiceOptions;
}

export interface ReceiptRequest extends DocumentFields {
  document_type?: 'receipt' | 'donation_receipt' | 'rent_receipt';
  layout?: 'thermal' | 'simple';
  /** For example 14:05 */
  time?: string;
  tip?: number;
  payment_method?: string;
}

export interface TotalsSummary {
  document_type: string;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  taxes: Array<{ label: string; rate: number; amount: number; taxable_amount: number }>;
  prices_include_tax: boolean;
  shipping: number;
  tip: number;
  total: number;
  amount_paid: number;
  balance_due: number;
}

export interface Totals {
  document_type: string;
  currency: string;
  totals: TotalsSummary;
  lines: Array<{
    description: string;
    quantity: number;
    unit_price: number;
    discount: number;
    amount: number;
    taxes: Array<{ label: string; rate: number }>;
  }>;
}

export interface DocumentMeta {
  /** X-ReceiptEdit-Document-Id */
  documentId?: string;
  /** X-ReceiptEdit-Total, for example "1514.85 USD" */
  total?: string;
  /** X-RateLimit-Remaining-Month */
  remainingMonth?: number;
  /** true when the answer is a stored copy for a repeated Idempotency-Key. */
  replayed: boolean;
  /** The Idempotency-Key that was sent (yours, or one made by the client). */
  idempotencyKey: string;
}

export interface DocumentFile extends DocumentMeta {
  data: Uint8Array;
  contentType: string;
  fileName?: string;
}

export interface DocumentLink extends DocumentMeta {
  document_id: string;
  /** Works for 24 hours. */
  download_url: string;
  /** Readable PDF copy, when the main file is an XML e-invoice. */
  pdf_download_url?: string;
  einvoice?: { format: string; standard: string; valid: boolean };
  expires_at: string;
  file_name: string;
  format: string;
  totals: TotalsSummary;
  remaining: number;
}

export interface Layout {
  id: string;
  name: string;
  description: string;
}

export interface Layouts {
  invoice: Layout[];
  receipt: Layout[];
  document_types: { invoice: string[]; receipt: string[] };
  languages: Array<{ code: Language; name: string }>;
  docs?: string;
}

export interface SalesTaxStateSummary {
  name: string;
  code: string;
  slug: string;
  state_sales_tax_pct: number;
  avg_combined_sales_tax_pct: number;
  rate_label: string;
  official_source: string;
  endpoint: string;
}

export interface SalesTaxIndex {
  api: string;
  version: string;
  rates_as_of: string;
  total_states: number;
  attribution: string;
  states: SalesTaxStateSummary[];
}

export interface SalesTaxState {
  state: string;
  state_code: string;
  slug: string;
  nickname?: string;
  state_sales_tax_pct: number;
  avg_combined_sales_tax_pct: number;
  rate_label: string;
  rate_note?: string;
  rates_as_of: string;
  average_rate_note?: string;
  grocery_tax_status?: 'exempt' | 'reduced' | 'taxed' | 'conditional' | 'no-state-tax';
  grocery_tax_note?: string;
  grocery_source?: string;
  lodging_taxes: unknown[];
  lodging_tax_status?: string;
  lodging_tax_note?: string;
  lodging_source?: string;
  rate_reference?: string;
  official_source?: string;
  top_cities: unknown[];
  source?: string;
  data_year?: number;
  last_updated?: string;
  attribution: string;
}

export interface ZipSalesTaxRate {
  combined_rate_pct: number;
  state_rate_pct: number;
  county_rate_pct: number | null;
  city_rate_pct: number | null;
  special_rate_pct: number | null;
  /** Illinois: all local taxes together. */
  local_rate_pct?: number;
  jurisdiction: string;
  /** Part of the ZIP (0 to 1) at this rate. */
  share: number | null;
  /** Estimates: part of the ZIP's land area. */
  land_share?: number;
}

export interface ZipSalesTax {
  zip: string;
  state: string;
  state_code: string;
  /** The rate for most of the ZIP (largest share). */
  rate_pct: number;
  /** The state's official rate for the 5-digit ZIP, when the state publishes one. */
  zip5_rate_pct: number | null;
  rates: ZipSalesTaxRate[];
  /** true when parts of the ZIP have different rates. */
  mixed: boolean;
  local_taxes_included: boolean;
  accuracy: 'address' | 'zip_plus_4' | 'zip' | 'estimate' | 'statewide' | 'state_only';
  accuracy_note: string;
  /** Only on state_only answers: the state's average combined rate, as a hint. */
  avg_combined_sales_tax_pct?: number;
  rates_as_of: string;
  note: string;
  sources: string[];
  attribution: string;
}

export interface ClientOptions {
  /** Free key from https://receiptedit.com/account/developer. In Node, RECEIPTEDIT_API_KEY is used when missing. */
  apiKey?: string;
  /** Defaults to https://receiptedit.com */
  baseUrl?: string;
  /** Retries on BUSY, per-minute limits and network errors. Default 2. */
  maxRetries?: number;
  /** Longest wait in seconds before a retry. Default 60. */
  maxRetryDelay?: number;
  /** Milliseconds per attempt. Default 60000. 0 turns it off. */
  timeout?: number;
  fetch?: typeof fetch;
}

export interface RequestOptions {
  signal?: AbortSignal;
  maxRetries?: number;
}

export interface CreateOptions extends RequestOptions {
  /** Any unique value up to 100 characters. The client makes a UUID when you leave it out. */
  idempotencyKey?: string;
}

export interface DocumentsApi<Body> {
  create(body: Body, options?: CreateOptions): Promise<DocumentFile>;
  createLink(body: Body, options?: CreateOptions): Promise<DocumentLink>;
  totals(body: Body, options?: RequestOptions): Promise<Totals>;
}

export interface SalesTaxApi {
  list(options?: RequestOptions): Promise<SalesTaxIndex>;
  /** Slug ("new-york"), name ("New York") or code ("NY"). */
  get(state: string, options?: RequestOptions): Promise<SalesTaxState>;
  /** Combined state and local rate for a US ZIP code, "98101" or "98101-2034". */
  zip(zip: string, options?: RequestOptions): Promise<ZipSalesTax>;
}

export interface ValidateOptions extends RequestOptions {
  /** application/xml or application/pdf. Guessed from the content when left out. */
  contentType?: string;
}

export interface EInvoicesApi {
  /** Checks an e-invoice file (XML text, or XML or PDF bytes) against the official rules. No key needed. */
  validate(file: string | Uint8Array | ArrayBuffer | Blob, options?: ValidateOptions): Promise<EInvoiceReport>;
}

export declare class ReceiptEditError extends Error {
  name: 'ReceiptEditError';
  /** HTTP status, or 0 for network errors and timeouts. */
  status: number;
  /** For example INVALID_INPUT, INVALID_KEY, BRAND_NOT_ALLOWED, EINVOICE_INPUT, EINVOICE_RULES_FAILED, RATE_LIMITED, MONTHLY_LIMIT, BUSY, STATE_NOT_FOUND, ZIP_NOT_FOUND, NETWORK_ERROR, TIMEOUT. */
  code: string;
  /** The input field at fault, for example items[0].unit_price. */
  field?: string;
  /** For EINVOICE_RULES_FAILED: each official rule that failed. */
  details?: EInvoiceIssue[];
  /** Seconds from the Retry-After header. */
  retryAfter?: number;
  body?: unknown;
  constructor(message: string, options?: { status?: number; code?: string; field?: string; details?: EInvoiceIssue[]; retryAfter?: number; body?: unknown; cause?: unknown });
}

export declare class ReceiptEdit {
  constructor(options?: ClientOptions);
  apiKey?: string;
  baseUrl: string;
  maxRetries: number;
  maxRetryDelay: number;
  timeout: number;
  invoices: DocumentsApi<InvoiceRequest>;
  receipts: DocumentsApi<ReceiptRequest>;
  salesTax: SalesTaxApi;
  einvoices: EInvoicesApi;
  layouts(options?: RequestOptions): Promise<Layouts>;
}

export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: 'https://receiptedit.com';
export default ReceiptEdit;
