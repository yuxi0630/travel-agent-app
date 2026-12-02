import type { Metadata } from "next";
import "./styles/globals.css";
import "./styles/workspace.css";
import "./styles/base.css";
import "./styles/home.css";
import "./styles/itinerary.css";
import "./styles/account.css";
export const metadata: Metadata = { icons: { icon: "/icon.svg" }, title: "elsewhere", description: "生活之外，还有世界There's a world beyond the everyday." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}


