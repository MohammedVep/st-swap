import type { Metadata } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import "./globals.css";

const body = Barlow({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--body" });
const sign = Barlow_Condensed({ subsets: ["latin"], weight: ["600"], variable: "--sign" });

export const metadata: Metadata = {
  title: "Shift Swap Board",
  description: "Live shift swap requests, checked against the store schedule.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${body.variable} ${sign.variable}`}><body>{children}</body></html>;
}
