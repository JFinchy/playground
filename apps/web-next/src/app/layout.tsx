import type { Metadata } from "next";
import "./globals.css";
import { Header } from "../components/Header";
import { CartDrawer } from "../components/CartDrawer";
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
      <body className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
        <PerformanceTracker />
        <Header />
        <main className="flex-1 container mx-auto px-4 py-8">
          {children}
        </main>
        <CartDrawer />
      </body>
    </html>
  );
}
