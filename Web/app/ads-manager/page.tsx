import { Suspense } from "react";
import type { Metadata } from "next";
import AdsManager from "@/components/adsmanager/AdsManager";

export const metadata: Metadata = {
  title: "Advertise",
  description: "Advertise on Anonixx. Reach people at night, when they're paying attention. Pay per 1,000 people reached.",
};

export default function Page() {
  return <Suspense><AdsManager /></Suspense>;
}
