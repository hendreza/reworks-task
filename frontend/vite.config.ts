import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: [".."] }, // The six sample rows are read from ../data.
    proxy: {
      // Development stand-in for Caddy: inject the owner configured in backend/.env.example.
      "/api": { target: process.env.REWORKS_API ?? "http://127.0.0.1:8000", headers: { "x-reworks-owner": "local-dev" } },
    },
  },
});
