export default {
  output: "standalone",
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 2 },
  allowedDevOrigins: ["127.0.0.1", "localhost", "*.run.app", "*.preview.chatgpt.site"],
  async rewrites() {
    return ["widget.js", "recorder.js", "v1/token", "v1/ingest"].map(
      (file) => ({ source: "/" + file, destination: "/api/guest/" + file }),
    );
  },
};
