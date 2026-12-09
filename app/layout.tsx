import type { Metadata, Viewport } from "next";
import { DM_Sans, Roboto } from "next/font/google";
import "./globals.css";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm", display: "swap" });
const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-roboto", display: "swap" });

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Studio CRM | Magic Motion Studio",
  description: "Private lead pipeline, follow-ups, and inbox for Magic Motion Studio.",
  robots: { index: false, follow: false, nocache: true },
  manifest: "/crm-manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MMS CRM",
  },
  icons: {
    icon: "/crm-icon.svg",
    apple: "/crm-icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d0d1e",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-US" className={`${dmSans.variable} ${roboto.variable}`}>
      <body>{children}</body>
    </html>
  );
}
