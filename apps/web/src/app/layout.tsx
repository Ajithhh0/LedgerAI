import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

// latin-ext carries the ₹ sign.
const anek = Anek_Latin({ variable: "--font-anek", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { default: "Budget Planner", template: "%s · Budget Planner" },
  description: "A strict monthly budget that tells you what is safe to spend today.",
  appleWebApp: { capable: true, title: "Budget", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0d111b" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${anek.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
