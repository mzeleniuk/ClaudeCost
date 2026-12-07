import { useLayoutEffect } from "preact/hooks";

import { sidebarOpen } from "../state.ts";
import { Agents } from "./Agents.tsx";
import { Daily } from "./Daily.tsx";
import { Footer } from "./Footer.tsx";
import { Header } from "./Header.tsx";
import { Heat } from "./Heat.tsx";
import { Kpis } from "./Kpis.tsx";
import { Monthly } from "./Monthly.tsx";
import { Rankings } from "./Rankings.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Tokens } from "./Tokens.tsx";
import { onTipKey, Tooltip } from "./tooltip.tsx";

function Feed() {
  return (
    <main class="feed" id="feed">
      <Kpis />
      <Daily />
      <Monthly />
      <Rankings />
      <Heat />
      <Tokens />
      <Agents />
    </main>
  );
}

export function App() {
  // Escape closes both the tooltip and the sidebar.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      onTipKey(e);
      if (e.key === "Escape") sidebarOpen.value = false;
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Header />

      <div class="layout">
        <Feed />
        <Sidebar />
      </div>

      <Footer />
      <Tooltip />
    </>
  );
}
