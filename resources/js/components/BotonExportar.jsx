import React, { useState } from "react";
import { descargarExcel, fechaArchivo } from "../utils/excelExport";

/**
 * Botón "Exportar" que descarga en Excel lo que muestra la tabla de la pantalla.
 * `hoja()` arma la hoja ({ nombre, columnas, filas }) en el momento del clic, para que
 * salgan los filtros vigentes. `nombre` es la base del archivo (se le agrega la fecha).
 */
export default function BotonExportar({ hoja, nombre, style, disabled = false }) {
    const [exportando, setExportando] = useState(false);

    const exportar = async () => {
        setExportando(true);
        try {
            await descargarExcel([hoja()], `${nombre}_${fechaArchivo()}`);
        } catch (e) {
            console.error(e);
            alert("No se pudo generar el archivo de Excel.");
        } finally {
            setExportando(false);
        }
    };

    const inactivo = disabled || exportando;
    return (
        <button
            type="button"
            style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "10px 18px",
                background: "var(--white)",
                color: "var(--primary-dark)",
                border: "1.5px solid var(--primary)",
                borderRadius: "var(--radius-sm)",
                fontSize: "0.9rem",
                fontWeight: 700,
                fontFamily: "Nunito,sans-serif",
                whiteSpace: "nowrap",
                cursor: inactivo ? "not-allowed" : "pointer",
                opacity: inactivo ? 0.6 : 1,
                ...style,
            }}
            onClick={exportar}
            disabled={inactivo}
            title="Descargar en Excel los registros de la tabla (con los filtros aplicados)"
        >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            {exportando ? "Exportando…" : "Exportar"}
        </button>
    );
}
