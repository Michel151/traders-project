import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import Nav from "@/components/Nav";
import SmartAlertsEngine from "@/components/signals/SmartAlertsEngine";
import PlanTracker from "@/components/journal/PlanTracker";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TradeDesk",
  description: "Live charts, trading journal, screener, signals and news analysis",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-zinc-950 text-zinc-100">
        <Suspense fallback={<div className="h-[45px] border-b border-zinc-800" />}>
          <Nav />
        </Suspense>
        {children}
        <SmartAlertsEngine />
        <PlanTracker />
      </body>
    </html>
  );
}
