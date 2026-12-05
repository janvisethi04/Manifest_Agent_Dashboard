import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Manifest Agent Dashboard",
  description: "Manifest 2027 admin workspace",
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
