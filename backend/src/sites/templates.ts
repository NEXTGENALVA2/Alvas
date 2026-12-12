import { makeBlock, type Block, type Theme } from "./blocks.ts";

/** Starting points for a new site. Each returns fresh block ids. */
export interface Template {
  key: string;
  name: string;
  description: string;
  theme: Theme;
  pages: (shop: string) => { path: string; title: string; blocks: Block[] }[];
}

const shell = (shop: string, body: Block[], extra: Partial<Record<"announcement", string>> = {}): Block[] => [
  ...(extra.announcement ? [makeBlock("announcement", { text: extra.announcement })] : []),
  makeBlock("header", { logoText: shop }),
  ...body,
  makeBlock("footer", { text: `© ${new Date().getFullYear()} ${shop}` }),
];

export const TEMPLATES: Template[] = [
  {
    key: "gadget",
    name: "Gadget shop",
    description: "Bold banner, product grid, reasons to buy and reviews. Good for electronics and accessories.",
    theme: { primary: "#c4512b", background: "#fbf8f4", text: "#2b2420", font: "system", radius: 12 },
    pages: (shop) => [
      {
        path: "/",
        title: "Home",
        blocks: shell(shop, [makeBlock("hero"), makeBlock("features"), makeBlock("products", { heading: "Best sellers", source: "in stock" }), makeBlock("testimonials"), makeBlock("cta")], { announcement: "Free delivery in Dhaka on orders over ৳2,000" }),
      },
      { path: "/shop", title: "Shop", blocks: shell(shop, [makeBlock("products", { heading: "All products", limit: 40 })]) },
      { path: "/about", title: "About", blocks: shell(shop, [makeBlock("text"), makeBlock("image-text"), makeBlock("faq"), makeBlock("contact", { heading: "Find us" })]) },
    ],
  },
  {
    key: "fashion",
    name: "Fashion boutique",
    description: "Big pictures, centred text and a soft look. Good for clothes, saree, cosmetics.",
    theme: { primary: "#8a4b6f", background: "#fffaf7", text: "#33242c", font: "serif", radius: 2 },
    pages: (shop) => [
      {
        path: "/",
        title: "Home",
        blocks: shell(shop, [
          makeBlock("hero", { heading: "New Eid collection", subheading: "Handpicked fabrics, made in Bangladesh.", layout: "picture behind", align: "center", buttonText: "See the collection" }),
          makeBlock("products", { heading: "New arrivals", columns: "3", limit: 6 }),
          makeBlock("gallery", { heading: "Worn by you" }),
          makeBlock("testimonials"),
        ]),
      },
      { path: "/collection", title: "Collection", blocks: shell(shop, [makeBlock("products", { heading: "The collection", columns: "3", limit: 40 })]) },
      { path: "/contact", title: "Contact", blocks: shell(shop, [makeBlock("contact"), makeBlock("faq")]) },
    ],
  },
  {
    key: "minimal",
    name: "Simple one page",
    description: "Everything on one page: banner, products, questions and contact. Quickest to set up.",
    theme: { primary: "#2b5f4e", background: "#ffffff", text: "#1d2421", font: "rounded", radius: 18 },
    pages: (shop) => [
      {
        path: "/",
        title: "Home",
        blocks: shell(shop, [makeBlock("hero", { layout: "text only", align: "center" }), makeBlock("products"), makeBlock("faq"), makeBlock("contact")]),
      },
    ],
  },
  {
    key: "blank",
    name: "Blank",
    description: "Just a header and footer. Drag in what you need.",
    theme: { primary: "#c4512b", background: "#ffffff", text: "#222222", font: "system", radius: 10 },
    pages: (shop) => [{ path: "/", title: "Home", blocks: shell(shop, []) }],
  },
];

export const templateOf = (key: string) => TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0];
