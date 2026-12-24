import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        display: ["var(--font-display)", "var(--font-sans)", "system-ui", "sans-serif"],
      },
      colors: {
        canvas: {
          DEFAULT: "#F7F5F0",
          subtle: "#EFECE4",
          card: "#FFFFFF",
          line: "#E5E0D5",
        },
        ink: {
          DEFAULT: "#1B201E",
          secondary: "#525855",
          muted: "#7B827E",
        },
        brand: {
          50: "#EAF3F0",
          100: "#D2E6DF",
          200: "#A7CFC2",
          500: "#187965",
          600: "#0F5C4D",
          700: "#0B473B",
          800: "#08362D",
          900: "#062720",
        },
        clay: {
          50: "#FCF1EC",
          100: "#F7DDD1",
          500: "#D96B43",
          600: "#C05630",
          700: "#9B4323",
        },
      },
      boxShadow: {
        soft: "0 1px 3px rgba(27, 32, 30, 0.04), 0 6px 16px rgba(27, 32, 30, 0.04)",
        lift: "0 4px 12px rgba(15, 92, 77, 0.08), 0 12px 28px rgba(27, 32, 30, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
