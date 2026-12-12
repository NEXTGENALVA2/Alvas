/**
 * Building blocks of the website builder. The editor is drawn from these definitions (GET /sites/blocks),
 * and render.ts turns each block into HTML. To add a block: define it here and add a case in render.ts.
 */
export type FieldType = "text" | "textarea" | "image" | "link" | "select" | "toggle" | "number" | "lines" | "color";

export interface BlockField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  help?: string;
}

export interface BlockDef {
  type: string;
  label: string;
  group: "Layout" | "Content" | "Shop" | "Media";
  description: string;
  fields: BlockField[];
  defaults: Record<string, unknown>;
}

export interface Block {
  id: string;
  type: string;
  props: Record<string, unknown>;
}

export const BLOCKS: BlockDef[] = [
  {
    type: "announcement",
    label: "Announcement bar",
    group: "Layout",
    description: "A thin strip on top: free delivery, an offer, a phone number.",
    fields: [{ key: "text", label: "Text", type: "text" }],
    defaults: { text: "Free delivery in Dhaka on orders over ৳2,000" },
  },
  {
    type: "header",
    label: "Header and menu",
    group: "Layout",
    description: "Logo, the menu of your pages, and the cart button.",
    fields: [
      { key: "logoText", label: "Shop name", type: "text" },
      { key: "logoImage", label: "Logo image", type: "image", help: "Leave empty to show the name" },
      { key: "showCart", label: "Show cart", type: "toggle" },
      { key: "sticky", label: "Stay on top while scrolling", type: "toggle" },
    ],
    defaults: { logoText: "My shop", logoImage: "", showCart: true, sticky: true },
  },
  {
    type: "hero",
    label: "Big banner",
    group: "Content",
    description: "The first thing visitors see: a headline, a line of text, a button and a picture.",
    fields: [
      { key: "heading", label: "Headline", type: "text" },
      { key: "subheading", label: "Text", type: "textarea" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "buttonLink", label: "Button link", type: "link", help: "A page like /shop, or #products to scroll" },
      { key: "image", label: "Picture", type: "image" },
      { key: "layout", label: "Layout", type: "select", options: ["picture right", "picture behind", "text only"] },
      { key: "align", label: "Text alignment", type: "select", options: ["left", "center"] },
    ],
    defaults: { heading: "Gadgets that just work", subheading: "Original products, cash on delivery anywhere in Bangladesh.", buttonText: "Shop now", buttonLink: "#products", image: "", layout: "picture right", align: "left" },
  },
  {
    type: "products",
    label: "Product grid",
    group: "Shop",
    description: "Your products, live from the catalog, with Add to cart. Prices and stock stay up to date.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "source", label: "Which products", type: "select", options: ["all", "in stock", "chosen SKUs"] },
      { key: "skus", label: "SKUs", type: "text", help: "Comma separated, when Which products is chosen SKUs" },
      { key: "limit", label: "How many", type: "number" },
      { key: "columns", label: "Columns", type: "select", options: ["2", "3", "4"] },
    ],
    defaults: { heading: "Our products", source: "all", skus: "", limit: 8, columns: "4" },
  },
  {
    type: "product-highlight",
    label: "Featured product",
    group: "Shop",
    description: "One product, big, with its description and a buy button.",
    fields: [
      { key: "sku", label: "SKU", type: "text" },
      { key: "badge", label: "Badge", type: "text", help: "e.g. Best seller" },
    ],
    defaults: { sku: "", badge: "Best seller" },
  },
  {
    type: "text",
    label: "Text",
    group: "Content",
    description: "A heading and paragraphs.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "body", label: "Text", type: "textarea", help: "Leave an empty line between paragraphs" },
      { key: "align", label: "Alignment", type: "select", options: ["left", "center"] },
    ],
    defaults: { heading: "About us", body: "We are a small shop in Dhaka selling original gadgets since 2019.", align: "left" },
  },
  {
    type: "image-text",
    label: "Picture with text",
    group: "Content",
    description: "A picture beside a heading, text and a button.",
    fields: [
      { key: "image", label: "Picture", type: "image" },
      { key: "heading", label: "Heading", type: "text" },
      { key: "body", label: "Text", type: "textarea" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "buttonLink", label: "Button link", type: "link" },
      { key: "imageSide", label: "Picture on the", type: "select", options: ["left", "right"] },
    ],
    defaults: { image: "", heading: "Checked before it ships", body: "Every parcel is opened, tested and packed by our team.", buttonText: "", buttonLink: "", imageSide: "left" },
  },
  {
    type: "features",
    label: "Reasons to buy",
    group: "Content",
    description: "Three or four short promises: delivery, warranty, payment.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Items", type: "lines", help: "One per line: Title | short text" },
    ],
    defaults: { heading: "", items: "Cash on delivery | Pay when the parcel arrives\nFast delivery | 1 to 2 days in Dhaka, 2 to 3 outside\n7-day replacement | Faulty? We swap it, no questions\nOriginal products | Straight from the importer" },
  },
  {
    type: "testimonials",
    label: "Customer reviews",
    group: "Content",
    description: "What customers say about you.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Reviews", type: "lines", help: "One per line: what they said | their name" },
    ],
    defaults: { heading: "What customers say", items: "Delivered next day, well packed. | Nusrat, Mirpur\nThe power bank charges my phone 4 times! | Tanvir, Chattogram\nPolite on the phone and fast on Messenger. | Farzana, Sylhet" },
  },
  {
    type: "faq",
    label: "Questions and answers",
    group: "Content",
    description: "Answers to what customers ask most.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Questions", type: "lines", help: "One per line: question | answer" },
    ],
    defaults: { heading: "Questions", items: "How long does delivery take? | 1 to 2 days in Dhaka, 2 to 3 days outside.\nCan I pay cash? | Yes, cash on delivery everywhere in Bangladesh.\nIs there a warranty? | 7-day replacement on every product, longer on some." },
  },
  {
    type: "gallery",
    label: "Picture gallery",
    group: "Media",
    description: "A grid of pictures.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "images", label: "Pictures", type: "lines", help: "One picture link per line" },
    ],
    defaults: { heading: "", images: "" },
  },
  {
    type: "video",
    label: "Video",
    group: "Media",
    description: "A YouTube or Facebook video.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "url", label: "Video link", type: "link", help: "A YouTube link" },
    ],
    defaults: { heading: "", url: "" },
  },
  {
    type: "cta",
    label: "Call to action",
    group: "Content",
    description: "A coloured band with one message and one button.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "text", label: "Text", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "buttonLink", label: "Button link", type: "link" },
    ],
    defaults: { heading: "Questions before you buy?", text: "Message us, we answer in a minute.", buttonText: "Chat with us", buttonLink: "#contact" },
  },
  {
    type: "contact",
    label: "Contact",
    group: "Content",
    description: "Phone, WhatsApp, address and email, with click-to-call.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "phone", label: "Phone", type: "text" },
      { key: "whatsapp", label: "WhatsApp number", type: "text", help: "With country code, e.g. 8801700000000" },
      { key: "email", label: "Email", type: "text" },
      { key: "address", label: "Address", type: "textarea" },
      { key: "mapLink", label: "Map link", type: "link" },
    ],
    defaults: { heading: "Contact us", phone: "", whatsapp: "", email: "", address: "", mapLink: "" },
  },
  {
    type: "spacer",
    label: "Space",
    group: "Layout",
    description: "Empty space between blocks.",
    fields: [{ key: "size", label: "Size", type: "select", options: ["small", "medium", "large"] }],
    defaults: { size: "medium" },
  },
  {
    type: "footer",
    label: "Footer",
    group: "Layout",
    description: "The bottom of every page: links, social pages, copyright.",
    fields: [
      { key: "text", label: "Text", type: "text" },
      { key: "facebook", label: "Facebook page", type: "link" },
      { key: "instagram", label: "Instagram", type: "link" },
      { key: "showPages", label: "Show page links", type: "toggle" },
    ],
    defaults: { text: "© My shop. All rights reserved.", facebook: "", instagram: "", showPages: true },
  },
];

export const BLOCK_TYPES = BLOCKS.map((b) => b.type);
export const blockDef = (type: string) => BLOCKS.find((b) => b.type === type);

let counter = 0;
export const newBlockId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;
export const makeBlock = (type: string, props: Record<string, unknown> = {}): Block => ({ id: newBlockId(), type, props: { ...(blockDef(type)?.defaults ?? {}), ...props } });

export interface Theme {
  primary: string;
  background: string;
  text: string;
  font: "system" | "serif" | "rounded" | "bangla";
  radius: number;
}
export const DEFAULT_THEME: Theme = { primary: "#c4512b", background: "#fbf8f4", text: "#2b2420", font: "system", radius: 12 };
