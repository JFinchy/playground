import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Header } from "../components/Header";
import { PerformanceTracker } from "../components/PerformanceTracker";

export const metadata: Metadata = {
  title: "TechStore Next.js",
  description: "A playground for Next.js features",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${GeistSans.variable} ${GeistMono.variable} antialiased min-h-screen bg-gray-50 font-sans text-gray-800`}>
        <PerformanceTracker />
        <Header />
        <main className="max-w-7xl mx-auto p-4 py-6">
          {children}
        </main>
      </body>
    </html>
  );
}
