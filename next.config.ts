import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    agentFeedback: true,
    optimizePackageImports: ["lucide-react"],
  },
  webpack(config) {
    const addTailwindLoader = (rule: unknown): unknown => {
      if (!rule || typeof rule !== "object") return rule;

      const current = rule as {
        test?: unknown;
        oneOf?: unknown[];
        rules?: unknown[];
        use?: unknown;
      };

      if (Array.isArray(current.oneOf)) {
        current.oneOf = current.oneOf.map(addTailwindLoader);
      }
      if (Array.isArray(current.rules)) {
        current.rules = current.rules.map(addTailwindLoader);
      }

      if (
        typeof current.test === "object" &&
        current.test !== null &&
        typeof (current.test as RegExp).test === "function" &&
        /css/i.test((current.test as RegExp).source)
      ) {
        const existingUse: unknown[] = Array.isArray(current.use)
          ? current.use
          : current.use
            ? [current.use]
            : [];
        const alreadyAdded = existingUse.some((entry) =>
          typeof entry === "string"
            ? entry.includes("@tailwindcss/webpack")
            : typeof entry === "object" &&
              entry !== null &&
              "loader" in entry &&
              String(entry.loader).includes("@tailwindcss/webpack")
        );
        if (!alreadyAdded) {
          existingUse.push("@tailwindcss/webpack");
        }
        current.use = existingUse;
      }

      return current;
    };

    config.module ??= { rules: [] };
    config.module.rules = config.module.rules.map(addTailwindLoader);
    return config;
  },
};

export default nextConfig;
