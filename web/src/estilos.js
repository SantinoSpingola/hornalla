import "@fontsource/public-sans/latin-400.css";
import "@fontsource/public-sans/latin-500.css";
import "@fontsource/public-sans/latin-600.css";
import "@fontsource/public-sans/latin-700.css";

// Estilos del sitio. Los dos primeros son los de siempre; extras.css solo suma lo que necesitan los componentes de React Bits.
import "../estilo.css";
import "../sitio.css";
import "./extras.css";
import "./herramienta.css";

// App instalable y disponible sin conexión (service worker). No envía datos.
import "./lib/pwa.js";
