export default (phase) => ({
  distDir: phase === "phase-development-server" ? ".next-dev" : ".next",
  output: "standalone",
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 2 },
  allowedDevOrigins: [
    "127.0.0.1",
    "localhost",
    "*.run.app",
    "*.preview.chatgpt.site",
  ],
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          "**/.git/**",
          "**/.data/**",
          "**/.next/**",
          "**/.next-dev/**",
          "**/node_modules/.bun/**",
        ],
      };
    }
    return config;
  },
  async rewrites() {
    return ["widget.js", "recorder.js", "v1/token", "v1/ingest"].map(
      (file) => ({ source: "/" + file, destination: "/api/guest/" + file }),
    );
  },
});
