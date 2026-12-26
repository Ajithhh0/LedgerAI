import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Budget Planner",
    short_name: "Budget",
    description: "A strict monthly budget that tells you what is safe to spend today.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f6fb",
    theme_color: "#1a44cd",
    // Raise the version when an icon changes: the service worker keeps each address for good.
    icons: [
      { src: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
