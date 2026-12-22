import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Academia de Natación",
    short_name: "Natación",
    description:
      "Portal de clientes, reservas de clases y panel administrativo para academias de natación.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0c2d48",
    theme_color: "#0c2d48",
    lang: "es",
    categories: ["sports", "education", "business", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Portal de Clientes",
        short_name: "Mi Portal",
        description: "Consulta tu saldo de clases, calendario y reservas",
        url: "/portal",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Panel Administrador",
        short_name: "Panel",
        description: "Resumen diario de clases, alumnos e ingresos",
        url: "/dashboard",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Horarios y Clases",
        short_name: "Clases",
        description: "Calendario semanal y gestión de horarios",
        url: "/clases",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Pase de Lista",
        short_name: "Asistencia",
        description: "Registrar asistencia y actualizar saldos",
        url: "/asistencia",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
