import "~/styles/globals.css";

import { type Metadata } from "next";

export const metadata: Metadata = {
  title: "Ishaara AI — Voice-First Hospital Counter",
  description:
    "Real-time voice-to-Indian Sign Language hospital OPD and pharmacy counter assistant.",
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-slate-100 font-sans antialiased">{children}</body>
    </html>
  );
}
