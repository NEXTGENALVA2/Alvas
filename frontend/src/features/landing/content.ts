import type { IconName } from "@/components/ui/icon-names";

/** What the public page says. Kept apart from the layout so it can be edited without touching the design. */

export const FACTS = [
  ["24/7", "answers, even at 2 am"],
  ["17", "channels and social platforms"],
  ["10", "couriers and payment gateways"],
  ["1", "place for your whole shop"],
] as const;

export const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "i-inbox", title: "One inbox with AI", text: "Messenger, Instagram, WhatsApp, Telegram and your website chat together. The AI knows your products, prices and stock, and hands over to you when it should." },
  { icon: "i-comment", title: "Comment replies", text: "“Price?” under a post gets a public reply and a private message with the price. Spam is hidden on its own." },
  { icon: "i-truck", title: "Orders and couriers", text: "Steadfast, Pathao, RedX, eCourier and Paperfly. Book with one click, print labels, and follow every parcel and every taka of cash on delivery." },
  { icon: "i-bolt", title: "Automation without code", text: "Welcome messages, after-hours replies, shipping and thank-you messages. Pick a ready rule and switch it on." },
  { icon: "i-calendar", title: "Post planner", text: "Write once, post everywhere: Facebook, Instagram, TikTok, YouTube, X, Pinterest and more. AI writes captions, and you see when your customers are most active." },
  { icon: "i-globe", title: "Your own website", text: "Drag-and-drop shop and landing pages with countdowns, order forms and packages. Orders land in the same list." },
  { icon: "i-register", title: "Point of sale", text: "Sell at the counter with a barcode scanner. Stock stays the same online and in every outlet." },
  { icon: "i-megaphone", title: "Ads manager", text: "See what each ad really earned: spend, orders, returns and profit, not just clicks." },
  { icon: "i-phone", title: "Calls and payments", text: "Call to confirm orders from the browser. Take bKash, SSLCommerz, aamarPay, Stripe and PayPal." },
];

export const STEPS = [
  ["Connect your pages", "Log in with Facebook and pick your page and Instagram. Add WhatsApp, Telegram or your other accounts if you use them."],
  ["Add your products", "Import them from a sheet or type them in. The AI learns prices, sizes and delivery charges from here."],
  ["Let it work", "Customers get answers, orders get made and couriers get booked. You step in only when needed."],
] as const;

export const PLANS = [
  { name: "Starter", taka: 990, for: "One page, getting started", points: ["1 Facebook page and Instagram", "1,000 AI replies", "Orders and 1 courier", "Website on a free address"], action: "Start free" },
  { name: "Growth", taka: 2490, for: "A busy online shop", points: ["3 pages, WhatsApp and Telegram", "5,000 AI replies", "All couriers and gateways", "Automation and post planner", "Your own domain"], action: "Start free", main: true },
  { name: "Business", taka: 5990, for: "Outlets and a team", points: ["Unlimited pages and team members", "20,000 AI replies", "Point of sale, ads manager and calls", "Priority help in Bangla"], action: "Start free" },
];

export const DAY = [
  ["11:42 pm", "A customer asks for a price on Messenger. The AI answers in Bangla, takes the order and asks for the address."],
  ["9:05 am", "Your team sees the night's orders, confirms them, and books every courier in one go."],
  ["1:30 pm", "Someone buys the last piece at your counter. The website and the AI stop selling it the same second."],
  ["6:00 pm", "Your evening post goes out on every page, and the “price?” comments under it answer themselves."],
  ["10:00 pm", "You look at one page: what sold, what came back, what the ads cost, and what is left as profit."],
] as const;

export const QUESTIONS = [
  ["Does the AI understand Bangla and Banglish?", "Yes. It reads Bangla, Banglish and English, and answers in the language the customer used."],
  ["What if the AI doesn't know the answer?", "It passes the chat to you or your team with a notification, and stays quiet in that chat until you hand it back."],
  ["Which couriers work?", "Steadfast, Pathao, RedX, eCourier and Paperfly in Bangladesh, plus any other courier by entering the tracking number yourself."],
  ["Do I need a website already?", "No. You can build one inside Dakghor, or use only the inbox and orders."],
  ["Is my data safe?", "Each shop's data is kept separate, page logins are stored encrypted, and you can export all of it at any time."],
] as const;
