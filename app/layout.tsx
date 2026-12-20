import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "EOD Digest · ReWorks",
  description:
    "A clear end to the workday. Contractor updates, client priorities and next steps.",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
