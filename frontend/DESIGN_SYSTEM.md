# Dakghor design system

Version 0.1, 10 Dec 2026. This document was written for the prototype in `frontend/prototype/`. The Next.js app follows it; its tokens live in `frontend/src/app/globals.css`. "Dakghor" (ডাকঘর, post office) is a working name until the team picks one. Every name, number and phone in the prototype is sample data.

- **Prototype:** `frontend/prototype/index.html`. Run it with `python -m http.server 4173 --directory frontend/prototype`, or the `prototype` entry in `.claude/launch.json`.
- **Visual reference:** `frontend/prototype/system.html`, the same tokens and components laid out on one page.
- **Source of truth for tokens:** `frontend/prototype/tokens.css`. This document explains them; when the two disagree, the CSS wins.

---

## 1. The idea

**Correspondence on a desk.** A shop owner's day is letters coming in and parcels going out. The interface is built like good stationery on a felt desk, lit from the left:

- Customer messages arrive as **cotton cards**, with a lit top edge and a soft shadow falling right.
- Replies leave as **ink**: dark bubbles, the same colour as the primary button.
- When something is settled (an order is booked, a parcel is delivered), the word is **pressed into the paper in coral**, like a rubber stamp. Coral is used for nothing else.

That gives the product one memorable object: **the order slip.** The AI replies "অর্ডার কনফার্ম হয়েছে", and a cotton slip with the items, the cash to collect and "Booked" stamped in coral appears in the chat. Everything else stays quiet so that moment reads.

### Principles

1. **The conversation is the product.** The thread gets the warm desk ground; the list and the details panel stay flat paper.
2. **Show what the AI did, in plain words.** Every AI message says "Replied automatically in 1.2 s". Every handoff gives its reason ("complaint about a faulty product"). Nothing happens silently.
3. **Bangla first, not Bangla also.** Bangla, English and Banglish sit side by side in one thread with no layout breakage. Bangla text gets its own font and line height (section 3).
4. **Money is exact.** Prices come from the catalog, are stored as integer paisa, and display as `৳2,450` in tabular figures.
5. **Calm by default.** One accent, used for one meaning. No gradients, no glow, no decorative motion.

---

## 2. Colour

All colours are OKLCH and warm-tinted toward hue 55 (paper). Never use pure white, pure black or a cool grey.

| Token | Value | Role |
| --- | --- | --- |
| `--color-paper` | `oklch(97% 0.006 55)` | App background |
| `--color-paper-2` | `oklch(94.5% 0.007 55)` | Sidebar, wells, hover rows, column backgrounds |
| `--color-paper-3` | `oklch(91.5% 0.009 55)` | Selected tab, avatars, skeletons, switch track |
| `--color-cotton` | `oklch(98.8% 0.0045 80)` | Raised stock: cards, inputs, incoming bubbles, the order slip |
| `--color-desk` | `oklch(94.3% 0.008 64)` | The felt ground under the chat thread and order panel |
| `--color-ink` | `oklch(21% 0.012 38)` | Body text, headings |
| `--color-ink-2` | `oklch(29% 0.013 40)` | Secondary text, human-sent bubbles, chart series |
| `--color-muted` | `oklch(47% 0.013 45)` | Labels, timestamps, help text (4.5:1 on paper) |
| `--color-rule` | `oklch(87% 0.009 55)` | Hairlines between rows and sections |
| `--color-rule-2` | `oklch(81% 0.011 55)` | Input and chip borders, table head rule |
| `--color-board` | `oklch(22% 0.011 40)` | Primary button, outgoing AI bubbles, toasts, the hero figure |
| `--color-board-type` | `oklch(96.5% 0.006 70)` | Text on board |
| `--color-paid` | `oklch(55.5% 0.15 33)` | **Only** the pressed settled stamp: Booked, Delivered |
| `--color-accent-2` | `oklch(54% 0.165 29)` | Attention text: "Waiting for you", "Needs your review", window closed |
| `--color-focus` | `oklch(54% 0.17 30)` | Focus ring |
| `--color-error` | `oklch(52% 0.19 27)` | Field errors |

### Rules

- **Coral is a meaning, not a decoration.** Use it only for settled states and focus. Never as a fill behind text, a button colour, a band or a heading colour.
- **Status is an outline chip in ink**, not a coloured pill. "Pickup booked", "In transit" and "Confirmed" are all ink outlines; only "Delivered" gets the coral stamp.
- **Never signal with red and green alone.** Every status carries a word.
- **Charts** use ink-2 for the series that matters (AI-handled) and rule-2 for context (team-handled). Text never takes the data colour.

---

## 3. Type

| Role | Face | Size and weight |
| --- | --- | --- |
| Interface and headings | General Sans | 400, 500, 600 |
| Bangla text | Hind Siliguri | 400, 500, 600, line-height 1.6 |
| Figures in columns: prices, order numbers, phone numbers, timings | Geist Mono | 400, `tabular-nums` |

- **Scale (ratio 1.2 from 16px):** `--text-xs` 12, `--text-sm` 14, `--text-md` 16, `--text-lg` 19.2, `--text-xl` 23, `--text-2xl` 27.6, `--text-3xl` 33.2px.
- **Headings:** weight 600, tracking −0.03em, sentence case, one colour. Screen titles use `--text-2xl`; panel titles use `--text-lg`.
- **Labels, table heads, tabs and nav:** the body face one step smaller, sentence case, never tracked capitals, never monospace.
- **The taka sign** sits in the body face ahead of the mono figures (`.tk`), because mono fonts draw `৳` poorly.
- **Bangla:** any element holding Bangla gets `lang="bn"`, which switches it to Hind Siliguri at line-height 1.6 so conjuncts and matras never clip. Banglish is `lang="bn-Latn"` and stays in General Sans.
- **Loading:** the local prototype loads General Sans from Fontshare. The hosted claude.ai copy cannot reach Fontshare, so it falls back to Hanken Grotesk, a close Google Fonts grotesk listed second in `--font-display`. In the Next.js app, self-host General Sans with `next/font/local` and load Hind Siliguri and Geist Mono with `next/font/google`.

---

## 4. Space, radius, depth

- **Spacing scale (px):** 2, 4, 8, 12, 16, 24, 40, 64, 96, 144 (`--space-3xs` to `--space-4xl`). Never a raw length where a step exists.
- **Radius:** 8px for cards, slips and buttons (`--radius-card`, `--radius-stock`); 6px for inputs and chips; 14px for chat bubbles, with the tail corner at 4px; 12px for the groove control; full round for counts and the switch.
- **Depth comes from paper, not elevation.** Three recipes only:
  - `--edge-stock`: a lit top edge plus a hairline. Use it on every cotton object.
  - `--cast-stock`: a shadow falling down and right. `--cast-stock-lift` is for hover and floating menus.
  - `--press-groove`: an inset groove for segmented controls, the switch track and the credits meter.
- **Light comes from the left.** Every shadow falls right. Never a glow, never a second light.
- **Textures:** `cotton.svg` and `felt.svg` are generated noise tiles, very faint, used only on cotton and desk surfaces.
- **The surface ladder:** whitespace, then a hairline, then a tinted well, then a card. Never a card inside a card or a bordered box inside a well.

---

## 5. Layout

- **Shell:** a 248px sidebar on `paper-2` holds the twelve modules in five groups (Conversations, Sell, Grow, Understand, Workspace), with the workspace switcher on top and AI credits at the bottom. A 60px top bar holds the search / command palette (Ctrl K), Create and notifications.
- **Inbox (the main screen):** three panes, list 344px, thread fluid, details 320px.
  - At 84rem (1344px) and below, the details panel hides behind a toggle.
  - At 60rem (960px) and below, the sidebar becomes a drawer and the inbox shows one pane at a time (list, then thread, then details), with a back button.
- **Module screens:** 24 to 40px padding, content up to 1320px wide, title and one-line description on the left, actions on the right.
- **Density:** controls are 34 to 38px tall with a 44px hit area (each control's `::before` extends it), and 44px on touch screens. Tables come before cards.

---

## 6. Components

Each one is in `app.css` and on `system.html`. Every interactive one has default, hover, focus, active, disabled, loading, error and success states where they apply.

| Component | Class | Notes |
| --- | --- | --- |
| Primary button | `.btn` | Ink board, pressed 1px on click, 1px lift on hover. One per screen region: Send, Create, Book pickup. |
| Secondary button | `.btn--quiet` | Cotton card with an edge. Reconnect, Export, Generate. |
| Text button | `.btn--plain` | Row actions: Reply, Hide, Mark as lead. |
| Loading button | `[aria-busy="true"]` | Disabled, with a spinner after the label; the width does not jump. |
| Icon button | `.icon-btn` | 38px; always has an `aria-label`. |
| Chip / status | `.chip`, `.chip--ink`, `.chip--warn`, `.chip--quiet` | Outline in ink; warn uses accent-2 for "Needs your review". |
| Quick-action chip | `button.chip` | + Order, + Lead, Tags, Assign; also used for suggested replies. |
| Pressed stamp | `.pressed`, `.pressed--sm` | Coral, tilted, through the `#press` SVG filter. Only for Booked and Delivered. |
| Switch | `.switch` | AI on/off per conversation, and the handoff rules. |
| Groove choice | `.groove` | Two to four options: tone, period. |
| Tabs | `.tab` | List filters. State lives in the URL (`?f=unread`). |
| Input / select / textarea | `.input`, `.select`, `.textarea` | Cotton background, inset focus ring, `aria-invalid` for errors. |
| Conversation row | `.row` | Avatar, name, time, last message, channel, tag, unread count. The selected row becomes a cotton card. |
| Bubbles | `.msg--in`, `.msg--out`, `.msg--human`, `.msg--system` | Incoming on cotton, AI in board ink, human in ink-2, system notes as a centred outline capsule. |
| Order slip | `.slip` | The signature. Items, delivery, total to collect, courier line and the stamp. |
| Composer | `.composer` | Quick actions, the 24-hour window countdown, suggested replies when AI is paused, auto-growing textarea, Send. |
| Details panel | `.details` | Customer, Contact 360 (`<dl class="facts">`), assignee, team note, AI insights. |
| Alert | `.alert` | A channel problem, with one action that fixes it. |
| Toast | `.toast` | Board ink, bottom right, 4 seconds, or 7 seconds with Undo. |
| Command palette | `.palette` | Ctrl K: pages, customers, orders. Arrow keys move, Enter goes, Esc closes. |
| Table | `.table` | Horizontal rules only, mono figures right-aligned. On phones each row restacks into a block. |
| Lead card | `.lead` | Cotton card on a `paper-2` column; stage changes with Undo. |
| Hero figure | `.hero-fig` | One big figure on board, used once on the dashboard. |
| Skeleton | `.skeleton`, `.skel-row` | Same shape as the content that is coming. |
| Empty state | `.empty` | What is empty, why it matters, one action. |

### Channel marks

The prototype draws simple monochrome marks for Messenger, Instagram, WhatsApp, Telegram and website chat (`#ch-*` in the sprite). Replace them with each platform's official logo assets, following each platform's brand rules, before launch. Channels are never told apart by colour.

### Icons

A 24px outline set with a 1.6px stroke, round joins and `currentColor`, kept in the sprite in `index.html`. In the Next.js app, use `lucide-react` at `strokeWidth={1.6}`, which matches. Never use emoji as icons.

---

## 7. States every screen must draw

| State | Where it appears in the prototype |
| --- | --- |
| Loading | Every module shows a skeleton on its first visit; "AI is writing" in the thread; Generate insights; Book pickup |
| Empty | Search with no match, a Leads column with no cards, Returned orders, the modules coming later |
| Error | WhatsApp needs reconnecting (alert with Reconnect) |
| AI paused / handed off | Sadia's complaint: a system note with the reason, suggested replies, "Waiting for you" in the list |
| Window closed | Arif on WhatsApp: composer disabled, "Reply window closed, send a template" |
| Undo | Hiding a comment, pausing the AI, moving a lead, adding a lead |

---

## 8. Motion

- Use `transform` and `opacity` only. Durations: 120ms for presses, 220ms for hover and menus, 420ms for a new message arriving and the mobile drawer.
- A new message slides up 6px and fades in. The typing indicator blinks three times and stops.
- Under `prefers-reduced-motion`, everything appears in its end state, and the order slip and stamp lose their tilt.

---

## 9. Voice and copy

- Plain, warm, second person, about the work: "Order 1042 placed", "Waiting for you", "Meta asked us to sign in again 2 hours ago."
- Buttons are verbs: Send, Reconnect WhatsApp, Book Steadfast pickup, Let the AI reply.
- Errors say what happened and what to do. No "Oops", no exclamation marks.
- Never write "Click here", "Seamless", "Powerful" or "Supercharge".
- The AI's own replies follow the workspace's tone (Friendly, Plain or Formal) and the customer's language.

---

## 10. Access

- Text contrast is 4.5:1 or better: muted on paper and board-type on board both pass.
- There is a skip link, landmarks, and labels on every field and icon button. The thread is an `aria-live` region; toasts are `role="status"`.
- The focus ring is a 2px coral outline, inset on inputs, shown at once.
- Hit areas are 44px. The command palette works from the keyboard, and Esc closes menus, the drawer and the palette.

---

## 11. Moving this into the real app (Next.js, Tailwind, shadcn/ui)

1. Copy `tokens.css` into `apps/web/app/globals.css`, unchanged, as the single token source.
2. Map shadcn's variables onto the tokens so the components inherit the theme:

```css
:root {
  --background: var(--color-paper);
  --foreground: var(--color-ink);
  --card: var(--color-cotton);
  --card-foreground: var(--color-print);
  --popover: var(--color-cotton);
  --primary: var(--color-board);
  --primary-foreground: var(--color-board-type);
  --secondary: var(--color-paper-2);
  --muted: var(--color-paper-2);
  --muted-foreground: var(--color-muted);
  --accent: var(--color-paper-3);
  --border: var(--color-rule);
  --input: var(--color-rule-2);
  --ring: var(--color-focus);
  --destructive: var(--color-error);
  --radius: 8px;
}
```

3. In Tailwind's theme, add `paper`, `cotton`, `desk`, `board` and `paid` colours, the spacing scale and the three shadow recipes (`shadow-stock`, `shadow-cast`, `shadow-groove`), so engineers never type a raw value.
4. Build `OrderSlip`, `PressedStamp`, `ChannelMark`, `ConversationRow` and `Bubble` as house components; everything else is a restyled shadcn primitive.
5. Keep `lang` on message text from the API (`message.lang`), so Bangla rendering never depends on guessing.

---

## 12. Open decisions for the team

- The product name and domain (Dakghor is a placeholder).
- Whether dark mode is in v1. If it is, derive it from these tokens; never invert them.
- Official channel logos and brand-rule review for Meta, WhatsApp and Telegram.
- The real pilot figures to replace the sample dashboard once three shops are live.
