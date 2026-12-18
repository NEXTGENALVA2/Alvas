/**
 * Renders a page with every block type (live and preview), a product page with reviews and the inquiry page,
 * in each checkout variant, then syntax-checks every inline <script>. The storefront's cart, checkout,
 * inquiry and review forms live in those scripts as strings, so the TypeScript compiler can't see their errors.
 *
 *   npx tsx scripts/check-site-scripts.ts
 */
import { BLOCKS, DEFAULT_THEME, makeBlock } from "../src/sites/blocks.ts";
import { renderInquiryPage, renderPage, renderProductPage, type ProductLite, type RenderCtx } from "../src/sites/render.ts";

const product: ProductLite = {
  id: "p1", sku: "PB-20K", name: "Power bank 20000mAh", description: "Charges a phone four times.", pricePaisa: 245000, stock: 12, images: ["https://example.com/a.jpg"],
  variants: [{ id: "v1", name: "Black", pricePaisa: null, stock: 4 }],
  reviews: [{ name: "Shirin", rating: 5, text: "Good \"quote\" and 'apostrophe' </script> test", reply: "Thanks", verified: true, createdAt: new Date() }],
  rating: { average: 5, count: 1 },
};
const blocks = BLOCKS.map((b) => makeBlock(b.type));
let failures = 0, checked = 0;

function check(label: string, html: string) {
  const re = /(<script[^>]*>)([\s\S]*?)<\/script>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (/\bsrc=|json/.test(m[1])) continue;
    checked++;
    try {
      new Function(m[2]);
    } catch (e) {
      failures++;
      const line = m[2].split("\n").find((l) => { try { new Function(l); return false; } catch { return true; } });
      console.log(`FAIL ${label}: ${(e as Error).message}\n  ${line?.slice(0, 200) ?? ""}`);
    }
  }
}

for (const mode of ["live", "preview"] as const) {
  for (const checkout of [
    { cod: true, online: true, askEmail: false, paused: false, pausedMessage: "" },
    { cod: false, online: true, askEmail: true, paused: true, pausedMessage: "Closed for Eid 'til Sunday" },
  ]) {
    const ctx: RenderCtx = {
      siteName: "Test \"Shop\"", slug: "test", theme: DEFAULT_THEME, currency: "BDT", products: [product], nav: [{ title: "Home", path: "/" }],
      basePath: "/s/test", mode, currentPath: "/", posts: [], widgetKey: "wk_test", checkout, reviewsEnabled: true,
    };
    const tag = `${mode}${checkout.askEmail ? "+email+paused" : ""}`;
    check(`page with every block (${tag})`, renderPage({ title: "All blocks", blocks }, ctx));
    check(`product page (${tag})`, renderProductPage(product, blocks, ctx));
    check(`inquiry page (${tag})`, renderInquiryPage(blocks, ctx));
  }
}
console.log(`${checked} inline scripts checked across ${BLOCKS.length} block types, ${failures} failed`);
process.exit(failures ? 1 : 0);
