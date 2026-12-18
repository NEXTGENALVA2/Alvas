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
  {
    type: "slider",
    label: "Banner slider",
    group: "Media",
    description: "Big pictures that slide by themselves, each with a headline and a button.",
    fields: [
      { key: "slides", label: "Slides", type: "lines", help: "One per line: picture link | headline | button text | button link" },
      { key: "seconds", label: "Seconds per slide", type: "number" },
      { key: "height", label: "Height", type: "select", options: ["short", "medium", "tall"] },
    ],
    defaults: { slides: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=1600 | Winter sale, up to 30% off | Shop now | #products\nhttps://images.unsplash.com/photo-1523275335684-37898b6baf30?w=1600 | New arrivals every week | See what's new | /shop", seconds: 5, height: "medium" },
  },
  {
    type: "countdown",
    label: "Offer countdown",
    group: "Shop",
    description: "A ticking clock to the end of an offer. Creates urgency on landing pages.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "endsAt", label: "Offer ends", type: "text", help: "Date and time, like 2026-12-31 23:59. Leave empty to count down from each visitor's first visit." },
      { key: "hours", label: "Hours (when no end date)", type: "number" },
      { key: "endedText", label: "Text after it ends", type: "text" },
      { key: "buttonText", label: "Button", type: "text" },
      { key: "buttonLink", label: "Button link", type: "link" },
    ],
    defaults: { heading: "Offer ends in", endsAt: "", hours: 24, endedText: "This offer has ended.", buttonText: "Order now", buttonLink: "#order" },
  },
  {
    type: "order-form",
    label: "Order form",
    group: "Shop",
    description: "Order one product right on the page: quantity, name, phone, address. Perfect for landing pages.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "sku", label: "Product SKU", type: "text", help: "Empty = your first product" },
      { key: "note", label: "Line under the heading", type: "text" },
      { key: "buttonText", label: "Button", type: "text" },
      { key: "online", label: "Offer online payment too", type: "toggle" },
    ],
    defaults: { heading: "Order now, pay on delivery", sku: "", note: "Fill in the form and we will call you to confirm.", buttonText: "Confirm order", online: true },
  },
  {
    type: "lead-form",
    label: "Contact form",
    group: "Shop",
    description: "Visitors leave their name and phone. They arrive in Leads so your team can call back.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "text", label: "Text", type: "textarea" },
      { key: "askMessage", label: "Ask for a message", type: "toggle" },
      { key: "buttonText", label: "Button", type: "text" },
      { key: "thanks", label: "Thank-you text", type: "text" },
    ],
    defaults: { heading: "Want us to call you?", text: "Leave your number and we will call you back within the hour.", askMessage: true, buttonText: "Call me back", thanks: "Thanks! We will call you soon." },
  },
  {
    type: "inquiry-form",
    label: "Inquiry form",
    group: "Shop",
    description: "Customers and companies ask for a quote: what they need, how many, by when. Arrives in Inquiries.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "text", label: "Text", type: "textarea" },
      { key: "audience", label: "Who is it for", type: "select", options: ["everyone", "companies", "customers"] },
      { key: "askQuantity", label: "Ask how many", type: "toggle" },
      { key: "askBudget", label: "Ask for a budget", type: "toggle" },
      { key: "askDate", label: "Ask when they need it", type: "toggle" },
      { key: "buttonText", label: "Button", type: "text" },
      { key: "thanks", label: "Thank-you text", type: "text" },
    ],
    defaults: { heading: "Bulk or corporate order?", text: "Tell us what you need and we will send a price within a day.", audience: "everyone", askQuantity: true, askBudget: true, askDate: true, buttonText: "Send inquiry", thanks: "Thanks! We got your inquiry and will reply soon." },
  },
  {
    type: "stats",
    label: "Numbers",
    group: "Content",
    description: "Big numbers that build trust: happy customers, orders delivered, years in business.",
    fields: [{ key: "items", label: "Numbers", type: "lines", help: "One per line: number | label" }],
    defaults: { items: "12,000+ | Happy customers\n64 | Districts we deliver to\n4.9★ | Average rating\n7 days | Easy replacement" },
  },
  {
    type: "steps",
    label: "How to order",
    group: "Content",
    description: "Numbered steps, like how ordering and delivery work.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Steps", type: "lines", help: "One per line: title | text" },
    ],
    defaults: { heading: "How to order", items: "Choose | Pick what you like and press Order now\nConfirm | We call you to confirm the order\nReceive | The courier brings it, you pay on delivery" },
  },
  {
    type: "pricing",
    label: "Packages",
    group: "Shop",
    description: "Two or three offers side by side, like single, combo and family pack.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Packages", type: "lines", help: "One per line: name | price | what's included (comma separated) | button link | best (write best to highlight)" },
      { key: "buttonText", label: "Button", type: "text" },
    ],
    defaults: { heading: "Choose your pack", items: "Single | ৳1,650 | 1 charger, 7-day replacement | #order |\nCombo | ৳2,950 | Charger + cable, free delivery, 7-day replacement | #order | best\nFamily | ৳4,200 | 3 chargers, free delivery | #order |", buttonText: "Order" },
  },
  {
    type: "logos",
    label: "Brand logos",
    group: "Media",
    description: "A row of logos: the brands you sell, couriers you use, payment methods.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "items", label: "Logos", type: "lines", help: "One per line: picture link, or a name to show as text" },
    ],
    defaults: { heading: "We deliver with", items: "Steadfast\nPathao\nRedX\nbKash\nNagad" },
  },
  {
    type: "posts-feed",
    label: "Social posts",
    group: "Media",
    description: "Your latest Facebook and Instagram posts with pictures, straight from the Posts planner.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "limit", label: "How many", type: "number" },
      { key: "pageLink", label: "Follow link", type: "link" },
    ],
    defaults: { heading: "Follow us", limit: 6, pageLink: "" },
  },
  {
    type: "map",
    label: "Map",
    group: "Media",
    description: "A Google map of your shop or office.",
    fields: [
      { key: "heading", label: "Heading", type: "text" },
      { key: "address", label: "Address to show", type: "text" },
      { key: "height", label: "Height", type: "select", options: ["short", "medium", "tall"] },
    ],
    defaults: { heading: "Visit our shop", address: "Motalib Plaza, Dhaka", height: "medium" },
  },
];

export const BLOCK_TYPES = BLOCKS.map((b) => b.type);

/** Style settings every block has. Stored in props with a leading underscore so they never clash with a block's own fields. */
export const STYLE_FIELDS: BlockField[] = [
  { key: "_bg", label: "Background", type: "select", options: ["default", "light", "tint", "dark", "brand"] },
  { key: "_space", label: "Spacing", type: "select", options: ["normal", "compact", "roomy"] },
  { key: "_hide", label: "Show on", type: "select", options: ["all screens", "phones only", "computers only"] },
  { key: "_anchor", label: "Section id", type: "text", help: "Link to it with #id, for example #order" },
];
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
