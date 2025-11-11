import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Quiniela Stats",
  description: "Análisis estadístico de la Quiniela",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <nav className="border-b border-neutral-800 bg-neutral-950">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
            <a href="/" className="text-sm font-semibold text-neutral-200 hover:text-fuchsia-400">Dashboard</a>
            <a href="/generator" className="text-sm font-semibold text-neutral-200 hover:text-purple-400">Generador</a>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
