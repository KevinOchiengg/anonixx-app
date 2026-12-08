// Shapes and labels for the Ads Manager (backend: Backend/app/api/v1/ad_manager.py).
import type { Interest } from "@/components/ads/AdTargeting";

export type Method = "stripe" | "paystack" | "paypal" | "mpesa" | "bank";

export type Rules = {
  price_per_1000_usd: number;
  min_budget_usd: number;
  categories: { id: string; label: string; individual: boolean }[];
  ctas: string[];
  methods: Method[];
  usd_to_kes: number;
  interests: Interest[];
};

export type Advertiser = {
  id: string; kind: "business" | "individual"; name: string; category: string; country: string | null;
  email: string | null; phone: string | null; website: string | null; reg_number: string | null; logo_url: string | null;
  status: "pending" | "approved" | "rejected"; note: string | null; has_document: boolean; created_at: string | null;
  user_id?: string;
};

export type Payment = {
  id: string; method: Method; usd: number; amount: number | null; currency: string | null;
  status: "pending" | "paid" | "failed" | "cancelled"; invoice: string | null; checkout_url: string | null;
  created_at: string | null; paid_at: string | null;
};

export type Refund = { id: string; usd: number; status: "due" | "refunded"; method: Method; created_at: string | null; refunded_at: string | null };

export type Campaign = {
  id: string; title: string; media_url: string | null; media_type: string | null; cover_url: string | null;
  link_url: string; cta: string; advertiser_name: string | null; advertiser_avatar: string | null;
  countries: string[]; places: string[]; interests: string[]; hours_start: number | null; hours_end: number | null;
  status: "unpaid" | "pending_review" | "approved" | "rejected" | "ended" | "finished";
  active: boolean; review_note: string | null; budget_usd: number; spent_usd: number; rate_usd: number;
  views_cap: number; reached: number; views: number; taps: number; tap_rate: number;
  payment: Payment | null; refund: Refund | null; created_at: string | null;
};

export const METHOD_LABEL: Record<Method, string> = {
  stripe: "Card", paystack: "Card or mobile money", paypal: "PayPal", mpesa: "M-Pesa", bank: "Bank transfer",
};

export const STATUS_LABEL: Record<Campaign["status"], string> = {
  unpaid: "Not paid", pending_review: "In review", approved: "Running", rejected: "Not approved", ended: "Stopped", finished: "Budget used",
};

export const usd = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const reachFor = (budget: number, rate: number) => (rate > 0 ? Math.floor((budget / rate) * 1000) : 0);
