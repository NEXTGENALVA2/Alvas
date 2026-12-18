/**
 * Printable invoices and shipping labels in the sizes shops actually use:
 *   a4, a5           invoice on office paper
 *   pos80, pos58     receipt on a thermal roll printer
 *   label4x6, label3x2  sticker for the parcel, with a barcode the courier can scan
 * One HTML page holds every selected order, one per printed page; the browser prints it.
 */
import { formatMoney } from "../lib/money.ts";
import type { OrderFull } from "./orders.ts";
import type { Settings } from "./settings.ts";
import { PRINT_SIZES } from "./settings.ts";

export type PrintSize = (typeof PRINT_SIZES)[number];

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// ---------- Code 128 (set B) as SVG ----------
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

export function code128(text: string, height = 48): string {
  const clean = [...text].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126).join("") || "0";
  const codes = [104, ...[...clean].map((c) => c.charCodeAt(0) - 32)];
  const check = codes.reduce((sum, c, i) => sum + c * (i === 0 ? 1 : i), 0) % 103;
  const all = [...codes, check, 106];
  let x = 10;
  const bars: string[] = [];
  for (const c of all) {
    const p = PATTERNS[c];
    for (let i = 0; i < p.length; i++) {
      const w = Number(p[i]);
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="${height}"/>`);
      x += w;
    }
  }
  const width = x + 10;
  return `<svg class="bc" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${esc(clean)}"><g fill="#000">${bars.join("")}</g></svg>`;
}

const PAGE: Record<PrintSize, { page: string; width: string; font: string; pad: string }> = {
  a4: { page: "A4", width: "180mm", font: "12px", pad: "15mm" },
  a5: { page: "A5", width: "128mm", font: "11px", pad: "10mm" },
  pos80: { page: "80mm auto", width: "72mm", font: "11px", pad: "3mm" },
  pos58: { page: "58mm auto", width: "50mm", font: "10px", pad: "2mm" },
  label4x6: { page: "4in 6in", width: "3.8in", font: "12px", pad: "0.1in" },
  label3x2: { page: "3in 2in", width: "2.85in", font: "9px", pad: "0.06in" },
};

export const SIZE_LABELS: Record<PrintSize, string> = {
  a4: "A4 invoice",
  a5: "A5 invoice",
  pos80: "Receipt 80 mm",
  pos58: "Receipt 58 mm",
  label4x6: "Shipping label 4×6 in",
  label3x2: "Small label 3×2 in",
};

interface Shop {
  name: string;
  place: string | null;
  currency: string;
}

function invoice(o: OrderFull, shop: Shop, s: Settings["print"], size: PrintSize) {
  const M = (v: number) => formatMoney(v, shop.currency);
  const narrow = size === "pos80" || size === "pos58";
  const due = Math.max(0, o.totalPaisa - o.paidPaisa);
  const rows = o.items
    .map((i) => (narrow ? `<tr><td colspan="2">${esc(i.name)}</td></tr><tr><td>${i.quantity} × ${s.showPrices ? M(i.unitPricePaisa) : ""}</td><td class="r">${s.showPrices ? M(i.unitPricePaisa * i.quantity) : ""}</td></tr>` : `<tr><td>${esc(i.name)}</td><td class="r">${i.quantity}</td>${s.showPrices ? `<td class="r">${M(i.unitPricePaisa)}</td><td class="r">${M(i.unitPricePaisa * i.quantity)}</td>` : ""}</tr>`))
    .join("");
  const cols = narrow ? 2 : s.showPrices ? 4 : 2;
  const line = (label: string, v: string, cls = "") => `<tr class="${cls}"><td colspan="${cols - 1}">${label}</td><td class="r">${v}</td></tr>`;
  return `<section class="sheet">
    <header>${s.showLogo && s.logoUrl ? `<img class="logo" src="${esc(s.logoUrl)}" alt="">` : ""}<div><h1>${esc(shop.name)}</h1>${shop.place ? `<p>${esc(shop.place)}</p>` : ""}</div>
      <div class="meta"><strong>Invoice #${o.number}</strong><br>${new Date(o.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</div></header>
    <div class="to"><strong>${esc(o.customerName)}</strong><br>${esc(o.phone ?? "")}<br>${esc(o.address)}</div>
    <table><thead>${narrow ? "" : `<tr><th>Item</th><th class="r">Qty</th>${s.showPrices ? `<th class="r">Price</th><th class="r">Total</th>` : ""}</tr>`}</thead><tbody>${rows}</tbody>
    ${s.showPrices ? `<tfoot>${line("Subtotal", M(o.subtotalPaisa))}${o.deliveryChargePaisa ? line("Delivery", M(o.deliveryChargePaisa)) : ""}${o.discountPaisa ? line("Discount", "−" + M(o.discountPaisa)) : ""}${o.taxPaisa ? line("VAT", M(o.taxPaisa)) : ""}
      ${line("Total", M(o.totalPaisa), "tot")}${o.paidPaisa ? line("Paid", M(o.paidPaisa)) : ""}${line(o.paymentMode === "COD" && due ? "Cash to collect" : "Due", M(due), "tot")}</tfoot>` : ""}</table>
    ${o.trackingCode ? `<p class="small">Courier: ${esc(o.courierProvider ?? "")} · ${esc(o.trackingCode)}</p>` : ""}
    ${s.showBarcode ? `<div class="bcw">${code128(String(o.number), narrow ? 36 : 44)}<span>${o.number}</span></div>` : ""}
    ${s.footer ? `<p class="foot">${esc(s.footer)}</p>` : ""}
  </section>`;
}

function label(o: OrderFull, shop: Shop, s: Settings["print"], size: PrintSize) {
  const M = (v: number) => formatMoney(v, shop.currency);
  const due = Math.max(0, o.totalPaisa - o.paidPaisa);
  const small = size === "label3x2";
  const code = o.trackingCode || String(o.number);
  return `<section class="sheet label">
    <div class="from"><span class="small">From</span> <strong>${esc(shop.name)}</strong>${shop.place && !small ? ` · ${esc(shop.place)}` : ""}</div>
    <div class="to"><span class="small">To</span><br><strong class="big">${esc(o.customerName)}</strong><br><strong>${esc(o.phone ?? "")}</strong><br>${esc(o.address)}</div>
    <div class="row"><div><span class="small">Order</span><br><strong>#${o.number}</strong></div><div class="r"><span class="small">${due ? "Collect" : "Paid"}</span><br><strong class="big">${due ? M(due) : "Prepaid"}</strong></div></div>
    ${small ? "" : `<div class="items small">${o.items.map((i) => `${i.quantity} × ${esc(i.name)}`).join(", ")}</div>`}
    <div class="bcw">${code128(code, small ? 34 : 60)}<span>${esc(code)}${o.courierProvider ? ` · ${esc(o.courierProvider)}` : ""}</span></div>
  </section>`;
}

export function printHtml(orders: OrderFull[], shop: Shop, s: Settings["print"], size: PrintSize, autoPrint = true) {
  const p = PAGE[size];
  const isLabel = size.startsWith("label");
  const body = orders.map((o) => (isLabel ? label(o, shop, s, size) : invoice(o, shop, s, size))).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${orders.length === 1 ? `${isLabel ? "Label" : "Invoice"} ${orders[0].number}` : `${orders.length} orders`} · ${SIZE_LABELS[size]}</title>
<style>
@page{size:${p.page};margin:0}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,"Noto Sans Bengali",sans-serif;color:#111;font-size:${p.font};background:#eee}
.sheet{width:${p.width};margin:12px auto;padding:${p.pad};background:#fff;page-break-after:always;break-after:page}
.sheet:last-child{page-break-after:auto;break-after:auto}
header{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:6px}
h1{font-size:1.4em;margin:0}header p{margin:2px 0 0}.logo{max-height:40px;max-width:90px}.meta{text-align:right}
.to{margin:6px 0}table{width:100%;border-collapse:collapse}th,td{padding:3px 2px;text-align:left;vertical-align:top}thead th{border-bottom:1px solid #000}
tfoot td{border-top:1px dashed #999}.tot td{font-weight:700}.r{text-align:right}.small{font-size:.85em;color:#444}.foot{text-align:center;margin-top:8px}
.bcw{text-align:center;margin-top:8px}.bc{width:100%;height:auto;max-height:70px;display:block}.bcw span{font-family:monospace;letter-spacing:1px}
.label{border:1px solid #000}.label .from{border-bottom:1px solid #000;padding-bottom:4px}.label .big{font-size:1.25em}.label .row{display:flex;justify-content:space-between;border-top:1px solid #000;border-bottom:1px solid #000;padding:4px 0;margin:4px 0}
.label .items{margin:4px 0}
${size === "pos80" || size === "pos58" ? "header{flex-direction:column;align-items:center;text-align:center}.meta{text-align:center}" : ""}
@media print{body{background:#fff}.sheet{margin:0}}
</style></head><body>${body}${autoPrint ? "<script>window.onload=function(){window.print()}</script>" : ""}</body></html>`;
}
