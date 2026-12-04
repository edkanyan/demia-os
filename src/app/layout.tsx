import { withBase } from "@/lib/base";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "DEMIA OS", template: "%s · DEMIA OS" }, description: "DEMIA company operating system", icons: { icon: withBase("/brand/favicon.svg") }, robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@300;400;500;600;700&family=Noto+Sans+Armenian:wght@300;400;500;600&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
