export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#060B14",
        side: "#090F1C",
        card: "#0F1726",
        raised: "#152033",
        elevated: "#1A2840",
        line: "rgba(148,163,184,0.12)",
        cyan: "#22D3EE",
        blue: "#3B82F6",
        violet: "#8B5CF6",
        ok: "#22C55E",
        warn: "#F59E0B",
        bad: "#EF4444",
        text: "#F1F5F9",
        muted: "#94A3B8",
      },
      fontFamily: {
        sans: ["'IBM Plex Sans'", "system-ui", "-apple-system", "sans-serif"],
        display: ["Sora", "'IBM Plex Sans'", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.55)",
        "card-hover": "0 1px 0 0 rgba(34,211,238,0.10) inset, 0 12px 32px -10px rgba(0,0,0,0.65), 0 0 20px rgba(34,211,238,0.08)",
        "btn-primary": "0 1px 0 0 rgba(255,255,255,0.28) inset, 0 4px 16px -4px rgba(34,211,238,0.40)",
      },
    },
  },
  plugins: [],
};
