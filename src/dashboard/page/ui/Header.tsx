import { RANGES } from "../model/range.ts";
import { change, dash, sidebarOpen, theme } from "../state.ts";

function Tabs({ labels, pressed, onSelect }: { labels: string[]; pressed: boolean[]; onSelect: (i: number) => void }) {
  return labels.map((label, i) => (
    <button class="tab" type="button" aria-pressed={pressed[i]} onClick={() => onSelect(i)} key={i}>
      {label}
    </button>
  ));
}

const ICON_SUN = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx={8} cy={8} r={2.8} />
    <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
  </svg>
);

const ICON_MOON = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z" />
  </svg>
);

function ThemeToggle() {
  const light = theme.value === "light";
  const next = light ? "dark" : "light";

  return (
    <button
      class="icon-btn"
      id="theme-toggle"
      type="button"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.dataset.theme = next;

        try {
          localStorage.setItem("claude-cost-theme", next);
        } catch {
          // storage can be blocked on file://
        }

        theme.value = next;
      }}
    >
      {light ? ICON_MOON() : ICON_SUN()}
    </button>
  );
}

export function Header() {
  const { state, n, data } = dash.value;
  const profiles = ["All profiles", ...data.profiles.map((p) => p.name)];
  const single = n.profiles <= 1;

  return (
    <header class="top">
      <a class="wordmark" href="#" aria-label="Claude Cost">
        <span>
          Claude
          <span class="mark-dot">·</span>
          <span class="mark-cost">Cost</span>
        </span>
      </a>

      <nav class="nav" aria-label="Filters">
        <div class="tabs" id="range-tabs" role="group" aria-label="Range">
          <Tabs
            labels={RANGES.map((r) => r.label)}
            pressed={RANGES.map((r) => r.id === state.range)}
            onSelect={(i) => change((f) => ({ ...f, range: RANGES[i].id }))}
          />
        </div>
        <span class="tabs-sep" id="profile-sep" hidden={single} />

        <div class="tabs" id="profile-tabs" role="group" aria-label="Profile" hidden={single}>
          {single ? null : (
            <Tabs
              labels={profiles}
              pressed={profiles.map((_, i) => i - 1 === state.profile)}
              onSelect={(i) => change((f) => ({ ...f, profile: i - 1 }))}
            />
          )}
        </div>
      </nav>

      <div class="actions">
        <button
          class="text-btn filters-btn"
          id="filters-open"
          type="button"
          aria-controls="sidebar"
          onClick={() => {
            sidebarOpen.value = true;
          }}
        >
          Filters
        </button>

        <ThemeToggle />
      </div>
    </header>
  );
}
