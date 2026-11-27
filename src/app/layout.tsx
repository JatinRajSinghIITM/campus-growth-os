import type { Metadata } from "next";
import "./globals.css";
import { AppStateProvider } from "@/components/AppState";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Campus Growth OS — CampusFest attendee growth",
  description: "Growth analytics, campaign management and an embedded AI Growth Analyst for CampusFest attendee growth.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <AppStateProvider>
          <Shell>{children}</Shell>
        </AppStateProvider>
      </body>
    </html>
  );
}
