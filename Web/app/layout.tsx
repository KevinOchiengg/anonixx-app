import type { Metadata, Viewport } from "next";
import { Fraunces } from "next/font/google";
import "./globals.css";
import "./app.css";
import "./parity.css";
import "./compose.css";
import "./profile.css";
import "./unlock.css";
import "./call.css";
import "./feedparity.css";
import "./discover.css";
import "./room.css";
import "./confession.css";
import "./rooms.css";
import "./messenger.css";
import "./activity.css";
import "./seo.css";
import { SITE_URL } from "@/lib/api";
import { AuthProvider } from "@/lib/auth";
import { ConfirmProvider } from "@/lib/confirm";
import { AdultsOnlyWall } from "@/components/AgeQuestion";
import OfflineBar from "@/components/OfflineBar";
import ServerDown from "@/components/ServerDown";
import VisitTracker from "@/components/VisitTracker";
import CookieBanner from "@/components/CookieBanner";
import ScrollMemory from "@/components/ScrollMemory";
import IncomingCall from "@/components/LazyIncomingCall";
import KeyboardViewport from "@/components/KeyboardViewport";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Anonixx: Anonymous Confessions, Dating & Live Chats",
    template: "%s | Anonixx",
  },
  description:
    "Say what you can't say out loud. Read real anonymous confessions, meet people who get it, join Lives, and talk only when you both say yes. 18+.",
  applicationName: "Anonixx",
  openGraph: {
    siteName: "Anonixx", type: "website", locale: "en_US",
    images: [{ url: "/og", width: 1200, height: 630, alt: "Anonixx: anonymous confessions, dating and connections." }],
  },
  twitter: { card: "summary_large_image", images: ["/og"] },
  icons: { icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/icon.png", type: "image/png" }], apple: "/icon.png" },
  robots: { index: true, follow: true },
  // Google Search Console HTML-tag verification, if that method is used instead of DNS.
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } }
    : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0f18",
  // Android Chrome: the keyboard shrinks the page, so inputs stay above it.
  interactiveWidget: "resizes-content",
};

// Brand serif (same face as the app's display font): caption hooks, text-only
// confessions, compose. Exposed as --font-serif.
const serif = Fraunces({ subsets: ["latin"], style: ["italic"], weight: ["400", "600"], variable: "--font-serif", display: "swap" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={serif.variable}>
      <body>
        <AuthProvider>
          <ConfirmProvider>
            <AdultsOnlyWall>{children}</AdultsOnlyWall>
            <IncomingCall />
          </ConfirmProvider>
        </AuthProvider>
        <OfflineBar />
        <ServerDown />
        <VisitTracker />
        <CookieBanner />
        <ScrollMemory />
        <KeyboardViewport />
      </body>
    </html>
  );
}
