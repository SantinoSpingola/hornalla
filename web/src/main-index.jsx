import { createRoot } from "react-dom/client";
import "./estilos.js";
import Landing from "./pages/Landing.jsx";
import { esAppInstalada } from "./lib/util.js";

// Instalada como app, Hornalla es la herramienta: la landing es para quien llega desde la web.
if (esAppInstalada()) location.replace("herramienta.html");
else createRoot(document.getElementById("root")).render(<Landing />);
