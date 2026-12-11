import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles.css";

// app.js conserva temporalmente los flujos de demostración existentes.
// Las integraciones de cuenta y datos reales viven en src/services.
window.L = L;
import("./app.js");
