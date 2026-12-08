import type { Metadata } from "next";
import Studio from "@/components/admin/studio/Studio";

export const metadata: Metadata = { title: "Post a drop", robots: { index: false } };

export default function Page() {
  return <Studio />;
}
