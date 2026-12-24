import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Budget Planner",
    short_name: "Budget",
    description: "A strict monthly budget that tells you what is safe to spend today.",
    start_url: "/",
    display: "standalone",
    background_color: "#f1f8f4",
    theme_color: "#0d5c43",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
