import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AudioLines, CircleCheck, LayoutGrid, LogOut, Mail, Users } from "lucide-react";
import { logout } from "./actions";
import logo from "./logo.png";

export const sections = [
  { id: "users", label: "Participants", icon: Users },
  { id: "sessions", label: "All sessions", icon: AudioLines },
  { id: "completed", label: "Completed sessions", icon: CircleCheck },
  { id: "boards", label: "Public boards", icon: LayoutGrid },
] as const;

export default function DashboardShell({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="console-layout">
      <aside className="rail">
        <Link className="rail-brand" href="/" aria-label="Manifest 2027 home">
          <span><Image src={logo} alt="Converse AI" unoptimized loading="eager" /></span>
          <strong>Manifest <em>2027</em></strong>
        </Link>
        <nav aria-label="Dashboard navigation">
          {sections.map(({ id, label, icon: Icon }) => (
            <Link key={id} href={id === "users" ? "/" : "/?view=" + id}
              aria-current={active === id ? "page" : undefined} prefetch={false}>
              <Icon size={18} aria-hidden="true" />{label}
            </Link>
          ))}
          <Link href="/outreach" aria-current={active === "outreach" ? "page" : undefined} prefetch={false}>
            <Mail size={18} aria-hidden="true" />Email Outreach
          </Link>
        </nav>
        <form action={logout}>
          <button type="submit" aria-label="Sign out"><LogOut size={17} /><span>Sign out</span></button>
        </form>
      </aside>
      <main className="work-area">{children}</main>
    </div>
  );
}
