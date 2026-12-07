import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jasnyx Market Integrity Agent",
  description: "Evidence-led token, multi-chain wallet and transaction market integrity research.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
