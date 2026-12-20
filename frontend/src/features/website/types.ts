/** The website builder, as the API describes it. Blocks and their fields come from GET /sites/blocks. */

export interface Block {
  id: string;
  type: string;
  props: Record<string, unknown>;
}
export interface BlockField {
  key: string;
  label: string;
  type: "text" | "textarea" | "image" | "link" | "select" | "toggle" | "number" | "lines" | "color";
  options?: string[];
  help?: string;
}
export interface BlockDef {
  type: string;
  label: string;
  group: string;
  description: string;
  fields: BlockField[];
  defaults: Record<string, unknown>;
}
export interface Theme {
  primary: string;
  background: string;
  text: string;
  font: "system" | "serif" | "rounded" | "bangla";
  radius: number;
}
export interface Named {
  key: string;
  name: string;
  description: string;
}
export interface BuilderKit {
  blocks: BlockDef[];
  /** Fields every block has: background, spacing, which screens. */
  styleFields: BlockField[];
  pageTemplates: Named[];
  templates: (Named & { theme: Theme })[];
}
export interface SitePage {
  id: string;
  path: string;
  title: string;
  blocks: Block[];
  showInNav: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
}
export interface SiteSettings {
  favicon?: string;
  whatsapp?: string;
  messenger?: string;
  chatButton?: boolean;
  chatWidget?: boolean;
  metaPixelId?: string;
  gaId?: string;
}
export interface Site {
  id: string;
  name: string;
  slug: string;
  customDomain: string | null;
  theme: Theme;
  settings: SiteSettings;
  url: string;
  publishedAt: string | null;
  unpublishedChanges: boolean;
  pages: SitePage[];
}
export interface SiteStats {
  days: { day: string; views: number }[];
  views: number;
  pages: { path: string; views: number }[];
  orders: number;
  salesPaisa: number;
  leads: number;
  conversion: number;
}

export const FONTS = [
  ["system", "Clean"],
  ["serif", "Elegant serif"],
  ["rounded", "Friendly rounded"],
  ["bangla", "Bangla first (Hind Siliguri)"],
] as const;

/** What tells two blocks of the same kind apart in the list. */
export const blockHint = (b: Block) => {
  const text = [b.props.heading, b.props.text, b.props.logoText, b.props.sku].find((v) => typeof v === "string" && v.trim());
  return typeof text === "string" ? text : "";
};
export const newBlockId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
