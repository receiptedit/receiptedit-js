// Compile-only check of the hand-written types (npm run typecheck). Not run.
import ReceiptEdit, { ReceiptEditError, type InvoiceRequest, type DocumentFile, type SalesTaxState } from 'receiptedit';

async function example(): Promise<void> {
  const client = new ReceiptEdit({ apiKey: 're_live_example', baseUrl: 'https://receiptedit.com' });
  const body: InvoiceRequest = {
    seller: { name: 'Northwind Studio' },
    items: [{ description: 'Design', quantity: 2, unit_price: 50 }],
    taxes: [{ label: 'CGST', rate: 9 }, { label: 'SGST', rate: 9 }],
    qr_code: { data: 'upi://pay?pa=northwind@bank', label: 'Pay by UPI' },
  };
  const file: DocumentFile = await client.invoices.create(body, { idempotencyKey: 'order-1' });
  const bytes: Uint8Array = file.data;
  const link = await client.receipts.createLink({ seller: { name: 'Elm Street Bakehouse' }, items: [{ description: 'Latte', unit_price: 4.75 }], tip: 1 });
  const url: string = link.download_url;
  const totals = await client.invoices.totals(body);
  const total: number = totals.totals.total;
  const state: SalesTaxState = await client.salesTax.get('texas');
  const rate: number = state.state_sales_tax_pct;
  const layouts = await client.layouts();
  const ids: string[] = layouts.invoice.map(l => l.id);
  try {
    await client.invoices.create(body);
  } catch (error) {
    if (error instanceof ReceiptEditError) {
      const parts: [number, string, string | undefined] = [error.status, error.code, error.field];
      void parts;
    }
  }
  const zip = await client.salesTax.zip('98101-2034');
  const accuracy: 'address' | 'zip_plus_4' | 'zip' | 'estimate' | 'statewide' | 'state_only' = zip.accuracy;
  const xr: InvoiceRequest = {
    ...body,
    seller: { name: 'Lindenhof Druckerei GmbH', street: 'Lindenstrasse 4', postal_code: '10969', city: 'Berlin', country: 'DE', contact_name: 'Office' },
    items: [{ description: 'Print', unit_price: 420, tax_category: 'S' }],
    einvoice: { format: 'xrechnung', buyer_reference: '991-01234-56', payment: { iban: 'DE02120300000000202051' }, zero_rate_category: 'AE' },
  };
  const report = await client.einvoices.validate((await client.invoices.create(xr)).data);
  const firstRule: string | undefined = report.errors[0]?.rule;
  const pdfLink: string | undefined = (await client.invoices.createLink(xr)).pdf_download_url;
  void [accuracy, firstRule, pdfLink];
  // @ts-expect-error einvoice format must be a known one
  const badFormat: InvoiceRequest = { seller: { name: 'x' }, items: [], einvoice: { format: 'pdf' } };
  void badFormat;
  // @ts-expect-error layout must be classic or modern
  const wrong: InvoiceRequest = { seller: { name: 'x' }, items: [], layout: 'thermal' };
  void [bytes, url, total, rate, ids, wrong];
}
void example;
