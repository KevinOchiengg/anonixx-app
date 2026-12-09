"use client";
import dynamic from "next/dynamic";
import { useAuth } from "@/lib/auth";

const IncomingCall = dynamic(() => import("./IncomingCall"), { ssr: false });

/** Calls only reach members, so guests never download the call screen or the socket client. */
export default function LazyIncomingCall() {
  const { user } = useAuth();
  return user ? <IncomingCall /> : null;
}
