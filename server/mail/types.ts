import type { AiChoice } from "../ai/config";

export type MailProvider = "google" | "microsoft";
export type MailCategory = "bill" | "job" | "order" | "security" | "subscription";
export type SubscriptionKind = "renewal" | "trial" | "price" | "receipt" | "ended";
export type SubscriptionPeriod = "week" | "month" | "quarter" | "year";

export interface MailSubscription {
  kind: SubscriptionKind;
  service: string;
  price?: string;
  oldPrice?: string;
  period?: SubscriptionPeriod;
  date?: string;
}

export type OrderStatus = "ordered" | "shipped" | "out" | "delivered";
export type JobStatus = "applied" | "interview" | "offer" | "rejected" | "update";

export interface MailAccount {
  id: string;
  provider: MailProvider;
  email: string;
}

export interface StoredAccount extends MailAccount {
  refreshToken: string;
}

export interface MailStatus {
  providers: Record<MailProvider, { configured: boolean }>;
  ai: MailAiStatus;
  cache: MailCacheSettings;
  accounts: MailAccount[];
}

export interface MailAiStatus {
  provider: AiChoice;
  model: string;
  keyOverride: boolean;
  configured: boolean;
}

export interface MailCacheSettings {
  fetchDays: number;
  retainDays: number;
}

export interface MailDetail {
  label: string;
  value: string;
}

export interface MailExtras {
  amount?: string;
  dueDate?: string;
  company?: string;
  jobStatus?: JobStatus;
  deliveryDate?: string;
  orderStatus?: OrderStatus;
  subscription?: MailSubscription;
}

export interface MailItem extends MailExtras {
  id: string;
  accountId: string;
  provider: MailProvider;
  account: string;
  category: MailCategory;
  confident: boolean;
  classifiedBy: "rules" | "ai";
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  url: string;
  details?: MailDetail[];
  kept?: true;
}

export interface MailTransfer {
  id: string;
  name: string;
  amount: number;
  type: "income" | "expense";
  receivedAt: string;
  currency?: "USD";
  withdrawal?: boolean;
}

export interface MailAccountError {
  accountId: string;
  account: string;
  message: string;
  expired?: boolean;
}

export interface MailDigest {
  generatedAt: string;
  items: MailItem[];
  transfers: MailTransfer[];
  subscriptions: MailItem[];
  errors: MailAccountError[];
}

export interface MailListItem {
  id: string;
  accountId: string;
  account: string;
  provider: MailProvider;
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  url: string;
}

export interface MailMessages {
  items: MailListItem[];
}

export interface FetchedMessage {
  messageId: string;
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  url: string;
  text?: string;
}

export interface MailConfig {
  googleClientId?: string;
  googleClientSecret?: string;
  microsoftClientId?: string;
  microsoftClientSecret?: string;
  redirectUri?: string;
  aiProvider?: string;
  aiModel?: string;
  aiApiKey?: string;
  rootDir?: string;
}
