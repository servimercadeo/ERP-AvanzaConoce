import React, { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounce } from "../hooks/useDebounce";
import api from "../api/axios";
import { useAcciones } from "../hooks/useAcciones";
import {
    IconSearch,
    IconEye,
    IconEdit,
    IconTrash,
    IconClose,
    IconEmptySearch,
    IconLoading,
    IconLayers,
    IconCalendar,
    IconWarning,
    IconFile,
} from "../components/Icons";
import SelectBuscable from "../components/SelectBuscable";
import { agruparPedidosImportados, contratoVigenteDe, estadoEnPedidosAutomaticos, inventariosPermitidos, mismaTalla, opcionesEstadoPedido, proyectoInventarioDe } from "../utils/dotacion";

const POR_PAGINA = 8;
const ESTADOS = ["Pendiente", "Activo", "Completado", "Cancelado"];

function parseDateLocal(str) {
    return new Date(String(str).split("T")[0] + "T00:00:00");
}
function fmtDateCron(d) {
    return d.toLocaleDateString("es-CO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
}
function computeCronDates(fechaEntrega, cicloMeses) {
    const n = Number(cicloMeses) || 4;
    const entrega = parseDateLocal(fechaEntrega);
    const inicio = new Date(entrega);
    inicio.setMonth(inicio.getMonth() - n);
    const corte = new Date(inicio);
    corte.setMonth(corte.getMonth() + Math.floor(n / 2));
    return { inicio, corte, entrega };
}
const ESTADO_LABEL = {
    Pendiente: "Pendiente",
    Activo: "En proceso",
    Completado: "Completado",
    Cancelado: "Cancelado",
};

const dateOnly = (v) => (v ? String(v).split("T")[0] : "");

const EMPTY_FORM = {
    empleado_id: "",
    contrato_id: "",
    // Sede de la que salen las prendas: obligatoria al crear el pedido a mano.
    sede_id: "",
    estado: "Activo",
    fecha_pedido: new Date().toISOString().split("T")[0],
    notas: "",
    items: [],
};

// ── Selector de empleado con búsqueda ──────────────────────────────────────
function EmpleadoSearchSelect({ empleados, value, onChange, disabled, error }) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);

    const selected = empleados.find((e) => String(e.id) === String(value));

    const filtered = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) return empleados.slice(0, 60);
        return empleados
            .filter((e) => {
                const txt =
                    `${e.nombres} ${e.apellidos} ${e.cedula}`.toLowerCase();
                return words.every((w) => txt.includes(w));
            })
            .slice(0, 60);
    }, [query, empleados]);

    useEffect(() => {
        const h = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setOpen(false);
                setQuery("");
            }
        };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, []);

    return (
        <div ref={wrapRef} style={{ position: "relative" }}>
            <input
                style={{
                    ...S.input,
                    ...(error ? S.inputErr : {}),
                    ...(disabled ? S.inputDisabled : {}),
                }}
                value={
                    open
                        ? query
                        : selected
                          ? `${selected.nombres} ${selected.apellidos} (${selected.cedula})`
                          : ""
                }
                placeholder="Buscar empleado…"
                onChange={(e) => {
                    setQuery(e.target.value);
                    setOpen(true);
                    if (!e.target.value) onChange("");
                }}
                onFocus={() => {
                    if (!disabled) setOpen(true);
                }}
                disabled={disabled}
            />
            {open && !disabled && (
                <div style={S.dropdown}>
                    {filtered.length === 0 ? (
                        <div style={S.dropdownEmpty}>Sin resultados</div>
                    ) : (
                        filtered.map((e) => (
                            <div
                                key={e.id}
                                style={{
                                    ...S.dropdownItem,
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 10,
                                    background:
                                        String(e.id) === String(value)
                                            ? "#e8f8f5"
                                            : "var(--white)",
                                }}
                                onMouseDown={() => {
                                    onChange(e.id);
                                    setOpen(false);
                                    setQuery("");
                                }}
                                onMouseEnter={(ev) =>
                                    (ev.currentTarget.style.background =
                                        "#f0f9f7")
                                }
                                onMouseLeave={(ev) =>
                                    (ev.currentTarget.style.background =
                                        String(e.id) === String(value)
                                            ? "#e8f8f5"
                                            : "var(--white)")
                                }
                            >
                                <div
                                    style={{
                                        width: 32,
                                        height: 32,
                                        borderRadius: "50%",
                                        background: "var(--primary)",
                                        color: "#fff",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        fontWeight: 800,
                                        fontSize: "0.85rem",
                                        flexShrink: 0,
                                        overflow: "hidden",
                                        position: "relative",
                                    }}
                                >
                                    {(e.nombres || "?").charAt(0).toUpperCase()}
                                    {e.fotografia && (
                                        <img
                                            src={`/storage/${e.fotografia}`}
                                            alt=""
                                            style={{
                                                position: "absolute",
                                                inset: 0,
                                                width: "100%",
                                                height: "100%",
                                                objectFit: "cover",
                                                borderRadius: "50%",
                                            }}
                                            onError={(ev) => {
                                                ev.currentTarget.style.display =
                                                    "none";
                                            }}
                                        />
                                    )}
                                </div>
                                <div>
                                    <div
                                        style={{
                                            fontWeight: 700,
                                            fontSize: "0.9rem",
                                        }}
                                    >
                                        {e.nombres} {e.apellidos}
                                    </div>
                                    <div
                                        style={{
                                            fontSize: "0.78rem",
                                            color: "var(--text-muted)",
                                        }}
                                    >
                                        C.C. {e.cedula}
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            )}
            {error && <span style={S.err}>{error}</span>}
        </div>
    );
}

// ── Selector de item de inventario ─────────────────────────────────────────
// Mapea la prenda del ítem a la talla correspondiente del empleado
function tallaPorPrenda(prenda, tallasEmpleado) {
    if (!tallasEmpleado) return null;
    const txt = (prenda ?? "").toLowerCase();
    if (/polo|camisa|camiseta|chaqueta|blusa|buzo|sudadera|chaleco/.test(txt))
        return tallasEmpleado.talla_camisa || null;
    if (/pantalon|jean|short|bermuda|licra/.test(txt))
        return tallasEmpleado.talla_pantalon || null;
    if (/zapato|tenis|bota|calzado|zapatilla/.test(txt))
        return tallasEmpleado.talla_zapatos || null;
    return null;
}

// Vuelve a resolver una prenda de un pedido anterior contra el inventario ACTUAL:
// mismo proyecto/prenda/género, pero con la talla VIGENTE del empleado
// (no la que tenía congelada el pedido viejo, por si cambió de talla) y apuntando a
// un id de inventario_dotacion que exista hoy. Devuelve null si ya no hay coincidencia
// (ítem descontinuado, por ejemplo).
function resolverItemRenovacion(invOriginal, tallasEmpleado, inventarioFlat) {
    if (!invOriginal) return null;
    const tallaActual =
        tallaPorPrenda(invOriginal.prenda, tallasEmpleado) || invOriginal.talla;
    return (
        inventarioFlat.find(
            (i) =>
                i.proyecto === invOriginal.proyecto &&
                i.prenda === invOriginal.prenda &&
                i.genero === invOriginal.genero &&
                mismaTalla(tallaActual, i.talla),
        ) ?? null
    );
}

function InventarioItemSelect({
    inventarioFlat,
    value,
    onChange,
    disabled,
    generoEmpleado,
    tallasEmpleado,
    proyecto,
    sedeId,
    soloSede = null,
    incluirOtroGenero = false,
}) {
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [rect, setRect] = useState(null);
    const wrapRef = useRef(null);
    const inputRef = useRef(null);

    const selected = inventarioFlat.find((i) => String(i.id) === String(value));

    const filtered = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        // Sin proyecto (empleado sin contrato) no se ofrece nada: nunca la dotación de todos.
        if (!proyecto) return [];
        const permitidos = inventariosPermitidos(proyecto);
        let base = inventarioFlat.filter((i) => i.cantidad > 0 && permitidos.includes(i.proyecto));
        // Solo la sede del pedido (la dotación administrativa sale siempre de la sede central).
        if (soloSede) {
            base = base.filter((i) => i.proyecto === "SYM ADMINISTRATIVO" || String(i.sede_id) === String(soloSede));
        }

        // Género del empleado ("Otro" o sin registrar: ambos). Las prendas N/A sirven a cualquiera.
        // Con incluirOtroGenero se ofrecen también las del otro género, como excepción.
        const generoFijo =
            generoEmpleado && ["masculino", "femenino"].includes(generoEmpleado.toLowerCase())
                ? generoEmpleado.toLowerCase()
                : null;
        const esOtroGenero = (i) => generoFijo && i.genero !== "N/A" && i.genero?.toLowerCase() !== generoFijo;
        if (generoFijo && !incluirOtroGenero) {
            base = base.filter((i) => !esOtroGenero(i));
        }

        // Filtro talla: para cada ítem, buscar la talla que le corresponde según la prenda.
        // En prendas del otro género no se filtra: la talla no equivale (una XXXL de mujer
        // puede ser una XL de hombre), así que se muestran todas y se elige a mano.
        if (tallasEmpleado) {
            base = base.filter((i) => {
                if (esOtroGenero(i)) return true;
                const tallaEsperada = tallaPorPrenda(i.prenda, tallasEmpleado);
                if (!tallaEsperada) return true; // sin mapeo conocido → mostrar siempre
                return mismaTalla(tallaEsperada, i.talla);
            });
        }

        // La sede del contrato primero; la misma prenda en otras sedes queda después.
        base = [...base].sort(
            (a, b) => (String(b.sede_id) === String(sedeId)) - (String(a.sede_id) === String(sedeId)),
        );

        if (!words.length) return base.slice(0, 80);
        return base
            .filter((i) => {
                const txt = `${i.prenda} ${i.genero} ${i.talla} ${i.sede_nombre ?? ""}`.toLowerCase();
                return words.every((w) => txt.includes(w));
            })
            .slice(0, 80);
    }, [query, inventarioFlat, generoEmpleado, tallasEmpleado, proyecto, sedeId, soloSede, incluirOtroGenero]);

    useEffect(() => {
        const h = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setOpen(false);
                setQuery("");
            }
        };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, []);

    const handleOpen = () => {
        if (disabled) return;
        if (inputRef.current) {
            setRect(inputRef.current.getBoundingClientRect());
        }
        setOpen(true);
    };

    const label = selected
        ? `${selected.prenda} · ${selected.genero} · T:${selected.talla}` +
          `${selected.sede_nombre ? ` · ${selected.sede_nombre}` : ""} (${selected.cantidad} disp.)`
        : "";

    const dropdown =
        open &&
        !disabled &&
        rect &&
        createPortal(
            <div
                style={{
                    position: "fixed",
                    top: rect.bottom + 2,
                    left: rect.left,
                    width: rect.width,
                    background: "var(--white)",
                    border: "1.5px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
                    zIndex: 99999,
                    maxHeight: 280,
                    overflowY: "auto",
                }}
            >
                {filtered.length === 0 ? (
                    <div style={{ ...S.dropdownEmpty, padding: '14px 16px', lineHeight: 1.5 }}>
                        {proyecto
                            ? <>Sin dotación para <strong>{proyecto}</strong>. Agrega items en <em>Inventario de dotación</em>.</>
                            : 'El empleado no tiene contrato, o su contrato no tiene proyecto asignado (revísalo en Contratos): no se le puede asignar dotación.'}
                    </div>
                ) : (
                    filtered.map((i) => (
                        <div
                            key={i.id}
                            style={{
                                ...S.dropdownItem,
                                background:
                                    String(i.id) === String(value)
                                        ? "#e8f8f5"
                                        : "var(--white)",
                            }}
                            onMouseDown={() => {
                                onChange(i);
                                setOpen(false);
                                setQuery("");
                            }}
                            onMouseEnter={(ev) =>
                                (ev.currentTarget.style.background = "#f0f9f7")
                            }
                            onMouseLeave={(ev) =>
                                (ev.currentTarget.style.background =
                                    String(i.id) === String(value)
                                        ? "#e8f8f5"
                                        : "var(--white)")
                            }
                        >
                            <span style={{ fontWeight: 700 }}>
                                {i.prenda}
                            </span>
                            <span
                                style={{
                                    color: "var(--text-muted)",
                                    fontSize: "0.8rem",
                                    marginLeft: 6,
                                }}
                            >
                                {i.genero} · T:{i.talla}
                                {i.sede_nombre ? ` · ${i.sede_nombre}` : ""}
                            </span>
                            {incluirOtroGenero && generoEmpleado && i.genero !== "N/A" &&
                                ["masculino", "femenino"].includes(generoEmpleado.toLowerCase()) &&
                                i.genero?.toLowerCase() !== generoEmpleado.toLowerCase() && (
                                <span
                                    style={{
                                        marginLeft: 6,
                                        fontSize: "0.68rem",
                                        fontWeight: 700,
                                        color: "#8b267a",
                                        background: "#fce8f5",
                                        borderRadius: 10,
                                        padding: "1px 7px",
                                    }}
                                >
                                    Otro género
                                </span>
                            )}
                            <span
                                style={{
                                    marginLeft: "auto",
                                    fontSize: "0.75rem",
                                    fontWeight: 700,
                                    color:
                                        i.cantidad <= 3 ? "#c0392b" : "#0d6e5a",
                                    background:
                                        i.cantidad <= 3 ? "#fce8e8" : "#e0f7f4",
                                    borderRadius: 10,
                                    padding: "1px 7px",
                                }}
                            >
                                {i.cantidad} disp.
                            </span>
                        </div>
                    ))
                )}
            </div>,
            document.body,
        );

    return (
        <div
            ref={wrapRef}
            style={{ position: "relative", flex: 1, minWidth: 0 }}
        >
            <input
                ref={inputRef}
                style={{ ...S.input, ...(disabled ? S.inputDisabled : {}) }}
                value={open ? query : label}
                placeholder="Buscar prenda…"
                onChange={(e) => {
                    setQuery(e.target.value);
                    handleOpen();
                    if (!e.target.value) onChange(null);
                }}
                onFocus={handleOpen}
                disabled={disabled}
            />
            {dropdown}
        </div>
    );
}

// ── Modal crear / editar / ver ─────────────────────────────────────────────
function Modal({
    open,
    onClose,
    onSave,
    initial,
    title,
    empleados,
    contratos,
    inventarioFlat,
    cronogramas = [],
    readOnly,
    queryClient,
}) {
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState({});
    const [activeTab, setActive] = useState("info");
    const [saving, setSaving] = useState(false);
    const [pedidoPrevio, setPedidoPrevio] = useState(null);
    const [loadingHistorial, setLoadingHistorial] = useState(false);
    // Excepción de esta entrega: ofrecer también prendas del otro género (p. ej. camisa
    // de hombre a una empleada cuando no hay de mujer). No se guarda en el empleado.
    const [incluirOtroGenero, setIncluirOtroGenero] = useState(false);
    const [tallasEdit, setTallasEdit] = useState({
        talla_camisa: "",
        talla_pantalon: "",
        talla_zapatos: "",
    });
    const [tallasOrig, setTallasOrig] = useState({
        talla_camisa: "",
        talla_pantalon: "",
        talla_zapatos: "",
    });

    const isNuevo = !initial?.id;

    useEffect(() => {
        if (open) {
            setForm({
                ...initial,
                fecha_pedido: dateOnly(initial.fecha_pedido),
                items: initial.items || [],
            });
            setErrors({});
            setActive("info");
            setIncluirOtroGenero(false);
            setSaving(false);
            setPedidoPrevio(null);
            const emp = empleados.find(
                (e) => String(e.id) === String(initial.empleado_id),
            );
            const t = {
                talla_camisa: emp?.talla_camisa ?? "",
                talla_pantalon: emp?.talla_pantalon ?? "",
                talla_zapatos: emp?.talla_zapatos ?? "",
            };
            setTallasEdit(t);
            setTallasOrig(t);
        }
    }, [initial, open]);

    const set = (k) => (v) =>
        setForm((f) => ({
            f,
            [k]: v,
        }));
    const setEv = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const addItem = () =>
        setForm((f) => ({
            ...f,
            items: [
                ...f.items,
                { inventario_dotacion_id: "", cantidad: 1, _inv: null },
            ],
        }));

    const removeItem = (idx) =>
        setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));

    const updateItemInv = (idx, inv) =>
        setForm((f) => ({
            ...f,
            items: f.items.map((it, i) =>
                i === idx
                    ? {
                          ...it,
                          inventario_dotacion_id: inv ? inv.id : "",
                          _inv: inv,
                      }
                    : it,
            ),
        }));

    const updateItemCantidad = (idx, val) =>
        setForm((f) => ({
            ...f,
            items: f.items.map((it, i) =>
                i === idx ? { ...it, cantidad: Number(val) } : it,
            ),
        }));

    // Inventario disponible ajustado: para items de edición, sumamos de vuelta lo que ya tenía asignado
    // para mostrar el stock real disponible en el selector
    const inventarioAjustado = useMemo(() => {
        if (initial?.id && initial.estado === "Activo") {
            // sumamos lo que el pedido actual ya tenía asignado
            const mapa = {};
            (initial.items || []).forEach((it) => {
                const id = it.inventario_dotacion_id ?? it.inventario?.id;
                if (id) mapa[id] = (mapa[id] || 0) + it.cantidad;
            });
            return inventarioFlat.map((i) => ({
                ...i,
                cantidad: i.cantidad + (mapa[i.id] || 0),
            }));
        }
        return inventarioFlat;
    }, [inventarioFlat, initial]);

    const validate = () => {
        const e = {};
        if (!form.empleado_id) e.empleado_id = "Requerido";
        if (!form.fecha_pedido) e.fecha_pedido = "Requerido";
        if (isNuevo && !form.sede_id) e.sede_id = "Requerido";
        form.items.forEach((it, idx) => {
            const inv = inventarioFlat.find((i) => String(i.id) === String(it.inventario_dotacion_id)) ?? it._inv;
            const nueva = !(initial.items ?? []).some(
                (o) => String(o.inventario_dotacion_id ?? o.inventario?.id) === String(it.inventario_dotacion_id),
            );
            if (nueva && !esDeLaSede(inv)) e[`item_${idx}_inv`] = "Esta prenda no es de la sede del pedido";
        });
        if (form.estado === "Activo") {
            form.items.forEach((it, idx) => {
                if (!it.inventario_dotacion_id)
                    e[`item_${idx}_inv`] = "Selecciona una prenda";
                if (!it.cantidad || it.cantidad < 1)
                    e[`item_${idx}_cant`] = "Mín. 1";
                const inv = inventarioAjustado.find(
                    (i) => String(i.id) === String(it.inventario_dotacion_id),
                );
                // Lo que ya está por comprar no se exige en stock.
                const maximo = inv ? inv.cantidad + (it.cantidad_por_comprar ?? 0) : 0;
                if (inv && it.cantidad > maximo)
                    e[`item_${idx}_cant`] = `Máx. disponible: ${maximo}`;
            });
        }
        return e;
    };

    const handleSave = async () => {
        const e = validate();
        if (Object.keys(e).length) {
            setErrors(e);
            return;
        }
        setSaving(true);
        try {
            // Siempre sincronizar tallas al guardar: así users y respuestas_ingresos quedan consistentes
            if (form.empleado_id) {
                await api.patch(
                    `/empleados/${form.empleado_id}/tallas`,
                    tallasEdit,
                );
                if (queryClient) {
                    queryClient.setQueryData(["empleados"], (prev = []) =>
                        prev.map((emp) =>
                            String(emp.id) === String(form.empleado_id)
                                ? { ...emp, ...tallasEdit }
                                : emp,
                        ),
                    );
                }
                setTallasOrig({ ...tallasEdit });
            }
            await onSave(form);
        } catch {
            /* el padre muestra el toast de error */
        } finally {
            setSaving(false);
        }
    };

    const contratosFiltrados = contratos.filter(
        (c) => String(c.empleado_id) === String(form.empleado_id),
    );

    const contratoPedido =
        contratosFiltrados.find((c) => String(c.id) === String(form.contrato_id)) ??
        contratoVigenteDe(contratos, form.empleado_id);
    const proyectoEmpleado = contratoPedido?.cliente_proyecto ?? null;
    const proyectoInventarioEmpleado = proyectoInventarioDe(proyectoEmpleado);
    const sedeContratoId = contratoPedido?.sede_id ?? null;

    // Sedes del proyecto del empleado (las de su inventario de dotación).
    const { data: sedesProyecto = [], isLoading: cargandoSedes } = useQuery({
        queryKey: ["dotacion-sedes", proyectoInventarioEmpleado],
        queryFn: () =>
            api
                .get("/inventario-dotacion/sedes", { params: { proyecto: proyectoInventarioEmpleado } })
                .then((r) => r.data),
        enabled: open && !!proyectoInventarioEmpleado,
        staleTime: 5 * 60 * 1000,
    });
    // Existencias de cada sede para este proyecto, para mostrarlas y proponer una.
    // (Lo administrativo de un empleado de otro proyecto sale de la sede central: no cuenta.)
    const { stockPorSede, sedesConInventario } = useMemo(() => {
        const permitidos = inventariosPermitidos(proyectoInventarioEmpleado);
        const m = {};
        const sedes = new Map();
        inventarioFlat.forEach((i) => {
            const cuenta = i.proyecto === proyectoInventarioEmpleado || (permitidos.includes(i.proyecto) && i.proyecto !== "SYM ADMINISTRATIVO");
            if (cuenta && i.sede_id) {
                m[i.sede_id] = (m[i.sede_id] ?? 0) + (i.cantidad > 0 ? i.cantidad : 0);
                sedes.set(String(i.sede_id), { id: i.sede_id, nombre: i.sede_nombre ?? `Sede ${i.sede_id}` });
            }
        });
        return { stockPorSede: m, sedesConInventario: [...sedes.values()] };
    }, [inventarioFlat, proyectoInventarioEmpleado]);
    const opcionesSede = useMemo(() => {
        // Las sedes del proyecto y, además, las que tienen su inventario aunque no estén ligadas
        // al proyecto en Parámetros: sin estas no se podría elegir la bodega.
        const lista = [...sedesProyecto];
        sedesConInventario.forEach((x) => {
            if (!lista.some((y) => String(y.id) === String(x.id))) lista.push(x);
        });
        // Un pedido viejo puede tener una sede que ya no está ligada al proyecto: se muestra igual.
        if (form.sede_id && !lista.some((x) => String(x.id) === String(form.sede_id)) && form.sede) {
            lista.push(form.sede);
        }
        return lista;
    }, [sedesProyecto, form.sede_id, form.sede]);
    // Al crear: la sede del contrato si tiene dotación; si no, la que más tenga (la bodega).
    useEffect(() => {
        if (!open || !isNuevo || form.sede_id || !opcionesSede.length) return;
        const conStock = opcionesSede.filter((x) => (stockPorSede[x.id] ?? 0) > 0);
        const propuesta =
            conStock.find((x) => String(x.id) === String(sedeContratoId)) ??
            [...conStock].sort((a, b) => (stockPorSede[b.id] ?? 0) - (stockPorSede[a.id] ?? 0))[0];
        if (propuesta) setForm((f) => ({ ...f, sede_id: String(propuesta.id) }));
    }, [open, isNuevo, form.sede_id, opcionesSede, stockPorSede, sedeContratoId]);
    const esDeLaSede = (inv) =>
        !form.sede_id || !inv || inv.proyecto === "SYM ADMINISTRATIVO" || String(inv.sede_id) === String(form.sede_id);

    const generoEmpleado = useMemo(() => {
        const emp = empleados.find(
            (e) => String(e.id) === String(form.empleado_id),
        );
        const g = emp?.genero ?? null;
        const validos = ["masculino", "femenino", "otro"];
        return g && validos.includes(g.toLowerCase()) ? g : null;
    }, [empleados, form.empleado_id]);

    const tallasEmpleado = useMemo(() => {
        if (!form.empleado_id) return null;
        const t = {
            talla_camisa: tallasEdit.talla_camisa,
            talla_pantalon: tallasEdit.talla_pantalon,
            talla_zapatos: tallasEdit.talla_zapatos,
        };
        return t.talla_camisa || t.talla_pantalon || t.talla_zapatos ? t : null;
    }, [form.empleado_id, tallasEdit]);

    const cronogramaInfo = useMemo(() => {
        if (!form.contrato_id) return null;
        const contrato = contratos.find(
            (c) => String(c.id) === String(form.contrato_id),
        );
        if (!contrato?.cliente_proyecto) return null;
        const cron = cronogramas.find(
            (c) => c.proyecto?.nombre === contrato.cliente_proyecto,
        );
        if (!cron?.fecha_entrega) return null;
        const { inicio, corte, entrega } = computeCronDates(
            cron.fecha_entrega,
            cron.ciclo_meses,
        );
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const locked = today >= corte;
        return {
            nombre: contrato.cliente_proyecto,
            inicio,
            corte,
            entrega,
            cicloMeses: cron.ciclo_meses,
            locked,
        };
    }, [form.contrato_id, contratos, cronogramas]);

    if (!open) return null;

    return (
        <div style={S.overlay}>
            <div
                style={{ ...S.modal, maxWidth: "min(1400px, 96vw)" }}
                onClick={(e) => e.stopPropagation()}
            >
                <div style={S.modalHeader}>
                    <span style={S.modalTitle}>{title}</span>
                    <button style={S.closeBtn} onClick={onClose}>
                        <IconClose size={14} />
                    </button>
                </div>

                <div style={S.tabBar}>
                    {[
                        ["info", "Información"],
                        ["items", "Items de Dotación"],
                    ].map(([key, lbl]) => (
                        <button
                            key={key}
                            style={activeTab === key ? S.tabActive : S.tab}
                            onClick={() => setActive(key)}
                        >
                            {lbl}
                            {key === "items" && form.items.length > 0 && (
                                <span style={S.tabBadge}>
                                    {form.items.length}
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                <div style={S.modalBody}>
                    {activeTab === "info" && (
                        <>
                            <div className="form-grid" style={S.grid2}>
                                <div style={S.formGroup}>
                                    <label style={S.label}>Empleado *</label>
                                    <EmpleadoSearchSelect
                                        empleados={empleados}
                                        value={form.empleado_id}
                                        onChange={async (v) => {
                                            const contrato = contratoVigenteDe(contratos, v);
                                            setForm((f) => ({
                                                ...f,
                                                empleado_id: v,
                                                contrato_id: contrato?.id ?? "",
                                                sede_id: "",
                                                items: [],
                                            }));
                                            // Sincronizar tallas con el nuevo empleado
                                            const emp = empleados.find(
                                                (e) =>
                                                    String(e.id) === String(v),
                                            );
                                            const t = {
                                                talla_camisa:
                                                    emp?.talla_camisa ?? "",
                                                talla_pantalon:
                                                    emp?.talla_pantalon ?? "",
                                                talla_zapatos:
                                                    emp?.talla_zapatos ?? "",
                                            };
                                            setTallasEdit(t);
                                            setTallasOrig(t);
                                            setPedidoPrevio(null);
                                            if (v && isNuevo) {
                                                setLoadingHistorial(true);
                                                try {
                                                    const { data } =
                                                        await api.get(
                                                            `/pedidos-automaticos/ultimo-empleado/${v}`,
                                                        );
                                                    if (
                                                        data &&
                                                        data.items &&
                                                        data.items.length > 0
                                                    ) {
                                                        // Cada prenda se vuelve a resolver contra el inventario
                                                        // actual (mismo proyecto/prenda/descripción/género) usando
                                                        // la talla VIGENTE del empleado, no la del pedido viejo —
                                                        // son prendas nuevas para renovar la dotación, no las mismas.
                                                        const itemsPreCargados =
                                                            data.items
                                                                .map((it) => {
                                                                    const invActual =
                                                                        resolverItemRenovacion(
                                                                            it.inventario,
                                                                            t,
                                                                            inventarioFlat,
                                                                        );
                                                                    if (
                                                                        !invActual
                                                                    )
                                                                        return null;
                                                                    return {
                                                                        inventario_dotacion_id:
                                                                            invActual.id,
                                                                        cantidad:
                                                                            it.cantidad,
                                                                        _inv: invActual,
                                                                        inventario:
                                                                            invActual,
                                                                    };
                                                                })
                                                                .filter(
                                                                    Boolean,
                                                                );
                                                        if (
                                                            itemsPreCargados.length >
                                                            0
                                                        ) {
                                                            setForm((f) => ({
                                                                ...f,
                                                                items: itemsPreCargados,
                                                            }));
                                                        }
                                                        setPedidoPrevio({
                                                            ...data,
                                                            itemsCargados:
                                                                itemsPreCargados.length,
                                                            itemsOriginales:
                                                                data.items
                                                                    .length,
                                                        });
                                                    }
                                                } catch {
                                                    // silencioso — si falla, el usuario agrega items manualmente
                                                } finally {
                                                    setLoadingHistorial(false);
                                                }
                                            }
                                        }}
                                        disabled={readOnly}
                                        error={errors.empleado_id}
                                    />
                                </div>
                                <div style={S.formGroup}>
                                    <label style={S.label}>
                                        Contrato vinculado
                                    </label>
                                    <div
                                        style={{
                                            ...S.input,
                                            ...S.inputDisabled,
                                            minHeight: 38,
                                            display: "flex",
                                            alignItems: "center",
                                        }}
                                    >
                                        {/* El contrato del que sale la dotación: su proyecto decide qué prendas se ofrecen. */}
                                        {contratoPedido
                                            ? `${contratoPedido.cliente_proyecto || "Sin proyecto"} · ${contratoPedido.empresa ?? "—"} · ${contratoPedido.tipo_contrato ?? "—"} · ${dateOnly(contratoPedido.fecha_ingreso)}`
                                            : "Sin contrato vinculado"}
                                    </div>
                                </div>
                            </div>
                            {cronogramaInfo && (
                                <div
                                    style={{
                                        marginTop: 14,
                                        padding: "12px 16px",
                                        background: cronogramaInfo.locked
                                            ? "#fff8e0"
                                            : "#f0f9f7",
                                        border: `1.5px solid ${cronogramaInfo.locked ? "#f9c74f" : "#a7f3d0"}`,
                                        borderRadius: 8,
                                        fontSize: "0.82rem",
                                        color: cronogramaInfo.locked
                                            ? "#7a5c00"
                                            : "#065f46",
                                    }}
                                >
                                    <div
                                        style={{
                                            fontWeight: 800,
                                            marginBottom: 8,
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 6,
                                        }}
                                    >
                                        {cronogramaInfo.locked ? (
                                            <IconWarning size={14} />
                                        ) : (
                                            <IconCalendar size={14} />
                                        )}{" "}
                                        Cronograma · {cronogramaInfo.nombre}
                                        {cronogramaInfo.locked && (
                                            <span
                                                style={{
                                                    fontWeight: 600,
                                                    fontSize: "0.76rem",
                                                    background: "#fef3c7",
                                                    borderRadius: 10,
                                                    padding: "1px 8px",
                                                    color: "#92400e",
                                                }}
                                            >
                                                Superó punto de corte
                                            </span>
                                        )}
                                    </div>
                                    <div
                                        style={{
                                            display: "grid",
                                            gridTemplateColumns:
                                                "repeat(3, 1fr)",
                                            gap: 8,
                                        }}
                                    >
                                        {[
                                            {
                                                label: "Inicio",
                                                value: fmtDateCron(
                                                    cronogramaInfo.inicio,
                                                ),
                                            },
                                            {
                                                label: "Corte (pedido global)",
                                                value: fmtDateCron(
                                                    cronogramaInfo.corte,
                                                ),
                                                warn: cronogramaInfo.locked,
                                            },
                                            {
                                                label: "Entrega",
                                                value: fmtDateCron(
                                                    cronogramaInfo.entrega,
                                                ),
                                            },
                                        ].map(({ label, value, warn }) => (
                                            <div key={label}>
                                                <div
                                                    style={{
                                                        fontSize: "0.7rem",
                                                        fontWeight: 700,
                                                        textTransform:
                                                            "uppercase",
                                                        letterSpacing: "0.04em",
                                                        opacity: 0.7,
                                                    }}
                                                >
                                                    {label}
                                                </div>
                                                <div
                                                    style={{
                                                        fontWeight: 800,
                                                        fontSize: "0.88rem",
                                                        color: warn
                                                            ? "#b45309"
                                                            : "inherit",
                                                    }}
                                                >
                                                    {value}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="form-grid" style={{ ...S.grid2, marginTop: 16 }}>
                                <div style={S.formGroup}>
                                    <label style={S.label}>
                                        Sede {isNuevo && "*"}
                                    </label>
                                    <SelectBuscable
                                        style={{
                                            ...S.input,
                                            ...(errors.sede_id ? S.inputErr : {}),
                                            ...(readOnly ? S.inputDisabled : {}),
                                        }}
                                        value={form.sede_id ?? ""}
                                        onChange={(e) => {
                                            setForm((f) => ({ ...f, sede_id: e.target.value }));
                                            setErrors((er) => ({ ...er, sede_id: undefined }));
                                        }}
                                        disabled={readOnly || !proyectoInventarioEmpleado}
                                    >
                                        <option value="">
                                            {!form.empleado_id
                                                ? "Primero elige el empleado"
                                                : cargandoSedes
                                                  ? "Cargando sedes…"
                                                  : "Selecciona la sede"}
                                        </option>
                                        {opcionesSede.map((x) => (
                                            <option key={x.id} value={String(x.id)}>
                                                {x.nombre}
                                                {stockPorSede[x.id] !== undefined ? ` (${stockPorSede[x.id]} prendas)` : " (sin inventario)"}
                                            </option>
                                        ))}
                                    </SelectBuscable>
                                    {errors.sede_id && <span style={S.err}>{errors.sede_id}</span>}
                                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                        Las prendas se descuentan del inventario de esta sede.
                                    </span>
                                </div>
                                <div />
                                <div style={S.formGroup}>
                                    <label style={S.label}>
                                        Fecha pedido *
                                    </label>
                                    <input
                                        type="date"
                                        style={{
                                            ...S.input,
                                            ...(errors.fecha_pedido
                                                ? S.inputErr
                                                : {}),
                                            ...(readOnly
                                                ? S.inputDisabled
                                                : {}),
                                        }}
                                        value={form.fecha_pedido}
                                        onChange={setEv("fecha_pedido")}
                                        disabled={readOnly}
                                    />
                                    {errors.fecha_pedido && (
                                        <span style={S.err}>
                                            {errors.fecha_pedido}
                                        </span>
                                    )}
                                </div>
                                <div style={S.formGroup}>
                                    <label style={S.label}>Estado</label>
                                    <SelectBuscable
                                        style={{
                                            ...S.input,
                                            ...(readOnly
                                                ? S.inputDisabled
                                                : {}),
                                        }}
                                        value={form.estado}
                                        onChange={setEv("estado")}
                                        disabled={readOnly}
                                    >
                                        {opcionesEstadoPedido(form.estado, ESTADOS, ESTADO_LABEL).map((o) => (
                                            <option key={o.value} value={o.value}>
                                                {o.label}
                                            </option>
                                        ))}
                                    </SelectBuscable>
                                </div>
                            </div>
                            <div style={{ marginTop: 16 }}>
                                <div style={S.formGroup}>
                                    <label style={S.label}>Notas</label>
                                    <textarea
                                        style={{
                                            ...S.input,
                                            minHeight: 72,
                                            resize: readOnly
                                                ? "none"
                                                : "vertical",
                                            ...(readOnly
                                                ? S.inputDisabled
                                                : {}),
                                        }}
                                        value={form.notas ?? ""}
                                        onChange={setEv("notas")}
                                        disabled={readOnly}
                                    />
                                </div>
                            </div>

                            {pedidoPrevio && isNuevo && !loadingHistorial && (
                                <div
                                    style={{
                                        marginTop: 16,
                                        padding: "12px 16px",
                                        background: "#e8f8f5",
                                        border: "1.5px solid #6fcfbd",
                                        borderRadius: "var(--radius-sm)",
                                        fontSize: "0.85rem",
                                        color: "#0d6e5a",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 10,
                                    }}
                                >
                                    <svg
                                        style={{ flexShrink: 0 }}
                                        width="18"
                                        height="18"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <polyline points="1 4 1 10 7 10" />
                                        <polyline points="23 20 23 14 17 14" />
                                        <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" />
                                    </svg>
                                    <span>
                                        Este empleado ya recibió dotación. Se
                                        pre-cargaron{" "}
                                        <strong>
                                            {pedidoPrevio.itemsCargados} prenda
                                            {pedidoPrevio.itemsCargados !== 1
                                                ? "s"
                                                : ""}
                                        </strong>{" "}
                                        (talla actual, inventario vigente)
                                        desde el pedido{" "}
                                        <strong>#{pedidoPrevio.codigo}</strong>
                                        {pedidoPrevio.itemsCargados <
                                            pedidoPrevio.itemsOriginales && (
                                            <>
                                                {" "}
                                                — {pedidoPrevio.itemsOriginales -
                                                    pedidoPrevio.itemsCargados}{" "}
                                                prenda
                                                {pedidoPrevio.itemsOriginales -
                                                    pedidoPrevio.itemsCargados !==
                                                1
                                                    ? "s"
                                                    : ""}{" "}
                                                de ese pedido ya no está
                                                disponible en inventario
                                            </>
                                        )}
                                        .
                                    </span>
                                </div>
                            )}

                            {/* Tallas del empleado — editables */}
                            {form.empleado_id && (
                                <div
                                    style={{
                                        marginTop: 20,
                                        padding: "14px 16px",
                                        background: "var(--bg)",
                                        border: "1.5px solid var(--border)",
                                        borderRadius: "var(--radius-sm)",
                                    }}
                                >
                                    <div
                                        style={{
                                            fontSize: "0.78rem",
                                            fontWeight: 800,
                                            color: "var(--primary)",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                            marginBottom: 12,
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 8,
                                        }}
                                    >
                                        Tallas del empleado
                                        {!readOnly && (
                                            <span
                                                style={{
                                                    fontWeight: 400,
                                                    fontSize: "0.72rem",
                                                    color: "var(--text-muted)",
                                                    textTransform: "none",
                                                    letterSpacing: 0,
                                                }}
                                            >
                                                (se guardan con el pedido)
                                            </span>
                                        )}
                                    </div>
                                    <div
                                        style={{
                                            display: "grid",
                                            gridTemplateColumns:
                                                "repeat(3, 1fr)",
                                            gap: 12,
                                        }}
                                    >
                                        {[
                                            {
                                                label: "Camisa / Chaqueta",
                                                key: "talla_camisa",
                                            },
                                            {
                                                label: "Pantalón / Jean",
                                                key: "talla_pantalon",
                                            },
                                            {
                                                label: "Zapatos / Tenis",
                                                key: "talla_zapatos",
                                            },
                                        ].map(({ label, key }) => (
                                            <div key={key} style={S.formGroup}>
                                                <label style={S.label}>
                                                    {label}
                                                </label>
                                                {readOnly ? (
                                                    <div
                                                        style={{
                                                            ...S.input,
                                                            ...S.inputDisabled,
                                                            display: "flex",
                                                            alignItems:
                                                                "center",
                                                            fontWeight: 700,
                                                            color: tallasEdit[
                                                                key
                                                            ]
                                                                ? "var(--primary)"
                                                                : "var(--text-muted)",
                                                        }}
                                                    >
                                                        {tallasEdit[key] ||
                                                            "Sin registro"}
                                                    </div>
                                                ) : (
                                                    <input
                                                        style={{
                                                            ...S.input,
                                                            fontWeight: 700,
                                                            color: tallasEdit[
                                                                key
                                                            ]
                                                                ? "var(--primary)"
                                                                : "var(--text)",
                                                        }}
                                                        value={tallasEdit[key]}
                                                        placeholder="Sin registro"
                                                        onChange={(e) =>
                                                            setTallasEdit(
                                                                (t) => ({
                                                                    ...t,
                                                                    [key]: e
                                                                        .target
                                                                        .value,
                                                                }),
                                                            )
                                                        }
                                                    />
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {activeTab === "items" && (
                        <>
                            {contratoPedido && (
                                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: 12 }}>
                                    Dotación del proyecto <strong>{proyectoInventarioEmpleado ?? "—"}</strong>, según
                                    el contrato del empleado (proyecto <strong>{contratoPedido.cliente_proyecto || "sin proyecto"}</strong>,
                                    empresa <strong>{contratoPedido.empresa ?? "—"}</strong>). Si no corresponde, corrige el
                                    contrato en <em>Contratos</em>.
                                </div>
                            )}
                            {proyectoEmpleado && !readOnly && (() => {
                                const hayStock = inventarioAjustado.some(
                                    (i) => inventariosPermitidos(proyectoInventarioEmpleado).includes(i.proyecto) && i.cantidad > 0
                                );
                                return !hayStock ? (
                                    <div style={{
                                        padding: '14px 18px', background: '#fff8e0',
                                        border: '1.5px solid #f9c74f', borderRadius: 8,
                                        fontSize: '0.86rem', color: '#7a5c00', marginBottom: 14,
                                        display: 'flex', alignItems: 'flex-start', gap: 10,
                                    }}>
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                        <div>
                                            No hay dotación en inventario para <strong>{proyectoEmpleado}</strong>.
                                            Ve a <strong>Inventario de dotación</strong> y agrega items para este proyecto antes de crear el pedido.
                                        </div>
                                    </div>
                                ) : null;
                            })()}
                            {form.estado === "Cancelado" && (
                                <div style={S.alertaBanner}>
                                    El pedido está cancelado. Los items fueron
                                    devueltos al inventario.
                                </div>
                            )}
                            {form.estado === "Pendiente" && !readOnly && (
                                <div
                                    style={{
                                        ...S.alertaBanner,
                                        background: "#fff8e0",
                                        color: "#856404",
                                        border: "1px solid #ffd700",
                                    }}
                                >
                                    Estado <strong>Pendiente</strong>: los items
                                    NO descontarán inventario hasta que el
                                    pedido sea <strong>Activo</strong>.
                                </div>
                            )}
                            {loadingHistorial && (
                                <div
                                    style={{
                                        ...S.alertaBanner,
                                        background: "#e8f4ff",
                                        color: "#1a5fa8",
                                        border: "1px solid #b3d4f5",
                                    }}
                                >
                                    Buscando historial de dotación…
                                </div>
                            )}

                            {!readOnly && generoEmpleado &&
                                ["masculino", "femenino"].includes(generoEmpleado.toLowerCase()) && (
                                <label
                                    style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                        marginTop: 12,
                                        fontSize: "0.84rem",
                                        color: "var(--text)",
                                        cursor: "pointer",
                                    }}
                                >
                                    <input
                                        type="checkbox"
                                        checked={incluirOtroGenero}
                                        onChange={(e) => setIncluirOtroGenero(e.target.checked)}
                                    />
                                    <span>
                                        Incluir prendas{" "}
                                        <strong>
                                            {generoEmpleado.toLowerCase() === "femenino" ? "masculinas" : "femeninas"}
                                        </strong>{" "}
                                        <span style={{ color: "var(--text-muted)" }}>
                                            (excepción para esta entrega; se muestran todas sus tallas)
                                        </span>
                                    </span>
                                </label>
                            )}

                            <div style={{ marginTop: 12 }}>
                                {form.items.length === 0 && (
                                    <div
                                        style={{
                                            textAlign: "center",
                                            padding: "28px 16px",
                                            color: "var(--text-muted)",
                                            fontSize: "0.88rem",
                                        }}
                                    >
                                        Sin items asignados.
                                        {!readOnly &&
                                            " Haz clic en «+ Agregar prenda» para comenzar."}
                                    </div>
                                )}
                                {form.items.map((it, idx) => {
                                    const invRow = inventarioAjustado.find(
                                        (i) =>
                                            String(i.id) ===
                                            String(it.inventario_dotacion_id),
                                    );
                                    // Tope = stock real + lo que este mismo pedido ya
                                    // tiene de esa prenda (al guardar se devuelve y se
                                    // vuelve a descontar).
                                    const maxDisp = invRow
                                        ? invRow.cantidad + (it.cantidad_por_comprar ?? 0)
                                        : Infinity;
                                    const stockReal =
                                        inventarioFlat.find(
                                            (i) =>
                                                String(i.id) ===
                                                String(it.inventario_dotacion_id),
                                        )?.cantidad ?? null;
                                    const yaEnPedido =
                                        invRow && stockReal !== null
                                            ? invRow.cantidad - stockReal
                                            : 0;

                                    const displayInv =
                                        it._inv ||
                                        (it.inventario
                                            ? {
                                                  id: it.inventario.id,
                                                  prenda: it.inventario.prenda,
                                                  genero: it.inventario.genero,
                                                  talla: it.inventario.talla,
                                                  cantidad:
                                                      it.inventario.cantidad,
                                              }
                                            : null);

                                    return (
                                        <div
                                            key={idx}
                                            style={{
                                                display: "flex",
                                                gap: 10,
                                                alignItems: "flex-end",
                                                marginBottom: 10,
                                            }}
                                        >
                                            {readOnly ? (
                                                <div
                                                    style={{
                                                        ...S.input,
                                                        flex: 1,
                                                        minWidth: 0,
                                                        background: "var(--bg)",
                                                        color: "var(--text-muted)",
                                                        cursor: "default",
                                                        display: "flex",
                                                        alignItems: "center",
                                                    }}
                                                >
                                                    {displayInv
                                                        ? `${displayInv.prenda} · ${displayInv.genero} · T:${displayInv.talla}`
                                                        : `Item #${it.inventario_dotacion_id}`}
                                                </div>
                                            ) : (
                                                <InventarioItemSelect
                                                    // Stock real del inventario: lo que ya tiene
                                                    // este pedido no se suma a lo disponible.
                                                    inventarioFlat={
                                                        inventarioFlat
                                                    }
                                                    value={
                                                        it.inventario_dotacion_id
                                                    }
                                                    onChange={(inv) =>
                                                        updateItemInv(idx, inv)
                                                    }
                                                    disabled={readOnly}
                                                    generoEmpleado={
                                                        generoEmpleado
                                                    }
                                                    tallasEmpleado={
                                                        tallasEmpleado
                                                    }
                                                    proyecto={proyectoInventarioEmpleado}
                                                    sedeId={form.sede_id || sedeContratoId}
                                                    soloSede={form.sede_id || null}
                                                    incluirOtroGenero={incluirOtroGenero}
                                                />
                                            )}
                                            <div
                                                style={{
                                                    display: "flex",
                                                    flexDirection: "column",
                                                    gap: 4,
                                                    minWidth: 90,
                                                }}
                                            >
                                                <label
                                                    style={{
                                                        ...S.label,
                                                        fontSize: "0.72rem",
                                                    }}
                                                >
                                                    Cantidad
                                                    {it.cantidad_por_comprar > 0 && (
                                                        <span style={{ color: "#92400e", fontWeight: 800 }}>
                                                            {` · ${it.cantidad_por_comprar} por comprar`}
                                                        </span>
                                                    )}
                                                    {invRow && !readOnly
                                                        ? yaEnPedido > 0
                                                            ? ` (máx ${maxDisp}: ${stockReal} en stock + ${yaEnPedido} ya en este pedido)`
                                                            : ` (máx ${maxDisp})`
                                                        : ""}
                                                </label>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={maxDisp}
                                                    style={{
                                                        ...S.input,
                                                        width: 90,
                                                        ...(errors[
                                                            `item_${idx}_cant`
                                                        ]
                                                            ? S.inputErr
                                                            : {}),
                                                        ...(readOnly
                                                            ? S.inputDisabled
                                                            : {}),
                                                    }}
                                                    value={it.cantidad}
                                                    onChange={(e) =>
                                                        updateItemCantidad(
                                                            idx,
                                                            e.target.value,
                                                        )
                                                    }
                                                    disabled={readOnly}
                                                />
                                                {errors[`item_${idx}_cant`] && (
                                                    <span style={S.err}>
                                                        {
                                                            errors[
                                                                `item_${idx}_cant`
                                                            ]
                                                        }
                                                    </span>
                                                )}
                                                {errors[`item_${idx}_inv`] && (
                                                    <span style={S.err}>
                                                        {
                                                            errors[
                                                                `item_${idx}_inv`
                                                            ]
                                                        }
                                                    </span>
                                                )}
                                            </div>
                                            {!readOnly && (
                                                <button
                                                    style={{
                                                        ...S.actionBtn(
                                                            "#fce8e8",
                                                            "#a33",
                                                        ),
                                                        height: 38,
                                                        flexShrink: 0,
                                                    }}
                                                    onClick={() =>
                                                        removeItem(idx)
                                                    }
                                                >
                                                    <IconTrash size={14} />
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}

                                {!readOnly && form.estado !== "Cancelado" && (
                                    <button
                                        style={{
                                            ...S.btnSecondary,
                                            marginTop: 8,
                                            padding: "6px 14px",
                                            fontSize: "0.82rem",
                                        }}
                                        onClick={addItem}
                                    >
                                        + Agregar prenda
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>

                {/* Footer */}
                <div style={S.modalFooter}>
                    {readOnly ? (
                        <button style={S.btnSecondary} onClick={onClose}>
                            Cerrar
                        </button>
                    ) : (
                        <>
                            <button
                                style={S.btnSecondary}
                                onClick={onClose}
                                disabled={saving}
                            >
                                Cancelar
                            </button>
                            <button
                                style={{
                                    ...S.btnPrimary,
                                    opacity: saving ? 0.6 : 1,
                                }}
                                onClick={handleSave}
                                disabled={saving}
                            >
                                {saving ? "Guardando…" : "Guardar"}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

// ─── Importar Excel ───────────────────────────────────────────────────────────
// Plantilla simplificada para pedidos nuevos: solo se pide cédula + prendas.
// El código se genera automático, el estado siempre queda "En proceso", la
// fecha es la del día de la importación, el género se toma del empleado, y
// las notas se agregan luego desde la interfaz (no van en el archivo).
function ImportPedidosModal({ onClose, onImported, empleados, contratos, inventarioFlat }) {
    const [fileName, setFileName] = useState("");
    const [grupos, setGrupos] = useState([]);
    const [error, setError] = useState("");
    const [importing, setImporting] = useState(false);
    const [resultado, setResultado] = useState(null);

    const handleFile = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setError("");
        setGrupos([]);
        setResultado(null);
        setFileName(file.name);

        try {
            const XLSX = await import("xlsx");
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const raw = XLSX.utils.sheet_to_json(ws, { defval: "" });
            if (raw.length === 0) {
                setError("El archivo no tiene filas de datos.");
                return;
            }

            // Un pedido nuevo por cada cédula distinta en el archivo: todas sus
            // filas (prendas) se agrupan en ese único pedido.
            const hoy = new Date().toISOString().split("T")[0];
            setGrupos(
                agruparPedidosImportados(raw, { empleados, contratos, inventarioFlat })
                    .map((g) => ({ ...g, estado: "Activo", fecha_pedido: hoy, notas: "" })),
            );
        } catch {
            setError("No se pudo leer el archivo. Verifica que sea un Excel válido (.xlsx).");
        }
    };

    const gruposValidos = grupos.filter(
        (g) => g.errores.length === 0 && g.items.length > 0,
    );

    const handleDescargarPlantilla = async () => {
        const XLSX = await import("xlsx");
        const rows = [
            {
                Cédula: "1234567890",
                Proyecto: "SYM TIGO EXPRESS",
                Prenda: "Polo Gris Manga Corta",
                Talla: "M",
                Cantidad: 1,
            },
            {
                Cédula: "1234567890",
                Proyecto: "SYM TIGO EXPRESS",
                Prenda: "Pantalon Administrativo",
                Talla: "34",
                Cantidad: 1,
            },
        ];
        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
            { wch: 14 },
            { wch: 18 },
            { wch: 26 },
            { wch: 8 },
            { wch: 10 },
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Pedidos");
        XLSX.writeFile(wb, "Plantilla_Pedidos_Automaticos.xlsx");
    };

    const handleImport = async () => {
        if (gruposValidos.length === 0) return;
        setImporting(true);
        const fallidos = [];
        let creados = 0;
        for (const g of gruposValidos) {
            try {
                await api.post("/pedidos-automaticos", {
                    empleado_id: g.empleado.id,
                    contrato_id: g.contrato_id,
                    // La sede (obligatoria) es la de sus prendas: la que eligió la importación.
                    sede_id:
                        (g.items.map((it) => inventarioFlat.find((i) => i.id === it.inventario_dotacion_id))
                            .find((i) => i && i.proyecto !== "SYM ADMINISTRATIVO") ??
                            inventarioFlat.find((i) => i.id === g.items[0]?.inventario_dotacion_id))?.sede_id ?? null,
                    estado: g.estado,
                    fecha_pedido: g.fecha_pedido,
                    notas: g.notas,
                    items: g.items.map(({ inventario_dotacion_id, cantidad }) => ({
                        inventario_dotacion_id,
                        cantidad,
                    })),
                });
                creados++;
            } catch (e) {
                fallidos.push({
                    cedula: g.cedula,
                    motivo: e?.response?.data?.message ?? "Error al crear el pedido.",
                });
            }
        }
        setImporting(false);
        setResultado({ creados, fallidos });
        onImported();
    };

    return (
        <div style={S.overlay}>
            <div style={{ ...S.modal, maxWidth: "min(1100px, 94vw)" }}>
                <div style={S.modalHeader}>
                    <span style={S.modalTitle}>Importar Excel</span>
                    <button style={S.closeBtn} onClick={onClose}>
                        <IconClose size={14} />
                    </button>
                </div>
                <div style={S.modalBody}>
                    <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 0 }}>
                        Columnas del archivo: <strong>Cédula, Proyecto, Prenda,
                        Talla, Cantidad</strong>. El código se genera automático, el
                        estado queda <strong>En proceso</strong>, la fecha es la de hoy,
                        el género se toma del empleado y las notas se agregan luego
                        desde la interfaz. Las filas con la misma cédula se agrupan en
                        un solo pedido nuevo con varias prendas.
                    </p>
                    <button
                        type="button"
                        onClick={handleDescargarPlantilla}
                        style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            marginBottom: 10,
                            color: "var(--primary)",
                            fontWeight: 700,
                            fontSize: "0.82rem",
                            cursor: "pointer",
                            textDecoration: "underline",
                        }}
                    >
                        Descargar plantilla de ejemplo
                    </button>
                    <label htmlFor="import-pedidos-file" style={S.fileDrop}>
                        <input
                            id="import-pedidos-file"
                            type="file"
                            accept=".xlsx,.xls"
                            onChange={handleFile}
                            style={{ display: "none" }}
                        />
                        <IconFile size={22} />
                        <span style={{ fontWeight: 800, color: "var(--primary)", fontSize: "0.88rem" }}>
                            {fileName ? "Cambiar archivo" : "Seleccionar archivo Excel"}
                        </span>
                        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                            {fileName || ".xlsx o .xls"}
                        </span>
                    </label>

                    {grupos.length > 0 && (
                        <div style={{ marginTop: 10, maxHeight: 260, overflowY: "auto", border: "1.5px solid var(--border)", borderRadius: 8 }}>
                            {grupos.map((g, i) => (
                                <div
                                    key={i}
                                    style={{
                                        padding: "10px 14px",
                                        borderBottom: i < grupos.length - 1 ? "1px solid var(--border)" : "none",
                                        background: g.errores.length === 0 && g.items.length > 0 ? "transparent" : "#fce8e8",
                                    }}
                                >
                                    <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>
                                        {g.cedula} {g.empleado ? `· ${g.empleado.nombres} ${g.empleado.apellidos}` : ""}
                                        {" · "}{ESTADO_LABEL[g.estado] ?? g.estado}{" · "}{g.fecha_pedido}
                                        {" · "}{g.items.length} prenda{g.items.length !== 1 ? "s" : ""}
                                    </div>
                                    {g.items.map((it, j) => (
                                        <div key={j} style={{ fontSize: "0.78rem", color: "var(--text-muted)", paddingLeft: 8 }}>
                                            {it.descripcion}
                                        </div>
                                    ))}
                                    {g.errores.map((e, j) => (
                                        <div key={j} style={{ fontSize: "0.78rem", color: "#c0392b", paddingLeft: 8 }}>
                                            {e}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    )}

                    {resultado && (
                        <div style={{ ...S.alertaBanner, background: "#e0f7f4", color: "#0d6e5a", border: "1px solid #b7e4da", marginTop: 10 }}>
                            {resultado.creados} pedido{resultado.creados !== 1 ? "s" : ""} creado{resultado.creados !== 1 ? "s" : ""}.
                            {resultado.fallidos.length > 0 && (
                                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                                    {resultado.fallidos.map((f, i) => (
                                        <li key={i}>{f.cedula}: {f.motivo}</li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                    {error && <div style={S.alertaBanner}>{error}</div>}
                </div>
                <div style={S.modalFooter}>
                    <button style={S.btnSecondary} onClick={onClose} disabled={importing}>
                        {resultado ? "Cerrar" : "Cancelar"}
                    </button>
                    {!resultado && (
                        <button
                            style={{ ...S.btnPrimary, opacity: importing || gruposValidos.length === 0 ? 0.6 : 1 }}
                            onClick={handleImport}
                            disabled={importing || gruposValidos.length === 0}
                        >
                            {importing
                                ? "Importando…"
                                : `Importar ${gruposValidos.length} pedido${gruposValidos.length !== 1 ? "s" : ""}`}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

export default function PedidosAutomaticosCrud() {
    // Acciones que la matriz de Permisos le deja hacer a este rol aquí (el servidor las vuelve a validar).
    const puede = useAcciones();
    const queryClient = useQueryClient();
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebounce(search, 300);
    const [filtroEstado, setFiltroEstado] = useState("Todos");
    const [filtroProyecto, setFiltroProyecto] = useState("Todos");
    const [filtroRegional, setFiltroRegional] = useState("Todos");
    const [pagina, setPagina] = useState(1);
    const [modalOpen, setModalOpen] = useState(false);
    const [editTarget, setEditTarget] = useState(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [viewTarget, setViewTarget] = useState(null);
    const [toast, setToast] = useState(null);
    const [confirmDelete, setConfirmDelete] = useState(null);
    const [globalModal, setGlobalModal] = useState(false);
    const [globalSaving, setGlobalSaving] = useState(false);
    const [importOpen, setImportOpen] = useState(false);

    const { data: pedidos = [], isLoading } = useQuery({
        queryKey: ["pedidos-automaticos"],
        queryFn: () => api.get("/pedidos-automaticos").then((r) => r.data),
    });
    const { data: empleados = [] } = useQuery({
        // Incluye también empleados con contrato pero sin alta manual todavía en
        // el módulo Empleados: basta con tener contrato para asignarles dotación.
        queryKey: ["empleados", { con_contrato: true }],
        queryFn: () =>
            api
                .get("/empleados", { params: { con_contrato: 1 } })
                .then((r) => r.data),
    });
    // El proyecto del contrato decide qué dotación se ofrece: los contratos se piden siempre
    // frescos (al volver a la pestaña y al abrir el formulario), no de una copia de hace
    // minutos que no ve un cambio hecho en otra pestaña.
    const { data: contratos = [], refetch: refetchContratos } = useQuery({
        queryKey: ["contratos"],
        queryFn: () => api.get("/contratos").then((r) => r.data),
        staleTime: 0,
        refetchOnWindowFocus: true,
    });
    useEffect(() => {
        if (modalOpen) refetchContratos();
    }, [modalOpen, refetchContratos]);
    const { data: catalogos } = useQuery({
        queryKey: ["catalogos"],
        queryFn: () => api.get("/catalogos").then((r) => r.data),
        staleTime: 10 * 60 * 1000,
    });
    const { data: seleccionCatalogos } = useQuery({
        queryKey: ["seleccion-catalogos"],
        queryFn: () => api.get("/seleccion/catalogos").then((r) => r.data),
        staleTime: 10 * 60 * 1000,
    });
    const { data: inventarioFlat = [] } = useQuery({
        queryKey: ["inventario-dotacion-flat"],
        queryFn: () =>
            api.get("/inventario-dotacion?flat=1").then((r) => r.data),
    });
    const { data: cronogramas = [] } = useQuery({
        queryKey: ["cronograma-dotacion"],
        queryFn: () => api.get("/cronograma-dotacion").then((r) => r.data),
        staleTime: 5 * 60 * 1000,
    });

    useEffect(() => {
        setPagina(1);
    }, [debouncedSearch, filtroEstado, filtroProyecto, filtroRegional]);

    useEffect(() => {
        const anyOpen = modalOpen || viewOpen || !!confirmDelete || globalModal || importOpen;
        document.documentElement.style.overflowY = anyOpen ? "hidden" : "";
        document.body.style.overflowY = anyOpen ? "hidden" : "";
        return () => {
            document.documentElement.style.overflowY = "";
            document.body.style.overflowY = "";
        };
    }, [modalOpen, viewOpen, confirmDelete, globalModal, importOpen]);

    const showToast = (msg, error = false) => {
        setToast({ msg, error });
        setTimeout(() => setToast(null), 3500);
    };

    const contratoProyectoMap = useMemo(() => {
        const m = {};
        contratos.forEach((c) => {
            m[String(c.id)] = c.cliente_proyecto ?? "";
        });
        return m;
    }, [contratos]);

    const proyectosUsados = useMemo(
        () => (seleccionCatalogos?.proyectos ?? []).map((p) => p.label),
        [seleccionCatalogos],
    );

    const contratoRegionalMap = useMemo(() => {
        const m = {};
        contratos.forEach((c) => {
            m[String(c.id)] = c.regional
                ? { id: c.regional.id, nombre: c.regional.nombre }
                : null;
        });
        return m;
    }, [contratos]);

    const regionalesUsados = useMemo(
        () => catalogos?.regionales ?? [],
        [catalogos],
    );

    const filtered = useMemo(
        () =>
            pedidos.filter((p) => {
                const q = debouncedSearch.toLowerCase();
                const matchQ =
                    (p.codigo ?? "").toLowerCase().includes(q) ||
                    `${p.empleado?.nombres ?? ""} ${p.empleado?.apellidos ?? ""}`
                        .toLowerCase()
                        .includes(q) ||
                    (p.empleado?.cedula ?? "").includes(q);
                const matchE =
                    filtroEstado === "Todos" || estadoEnPedidosAutomaticos(p.estado) === filtroEstado;
                const proyectoPedido = p.contrato_id
                    ? (contratoProyectoMap[String(p.contrato_id)] ?? "")
                    : "";
                const matchP =
                    filtroProyecto === "Todos" ||
                    proyectoPedido === filtroProyecto;
                const regionalPedidoId = p.contrato_id
                    ? (contratoRegionalMap[String(p.contrato_id)]?.id ?? "")
                    : "";
                const matchR =
                    filtroRegional === "Todos" ||
                    String(regionalPedidoId) === String(filtroRegional);
                return matchQ && matchE && matchP && matchR;
            }),
        [
            pedidos,
            debouncedSearch,
            filtroEstado,
            filtroProyecto,
            filtroRegional,
            contratoProyectoMap,
            contratoRegionalMap,
        ],
    );

    const paginated = useMemo(
        () => filtered.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA),
        [filtered, pagina],
    );
    const totalPaginas = Math.ceil(filtered.length / POR_PAGINA);

    const handleExport = async () => {
        const XLSX = await import("xlsx");
        const rows = [];
        filtered.forEach((p) => {
            const base = {
                Código: p.codigo ?? "",
                Cédula: p.empleado?.cedula ?? "",
                Empleado: `${p.empleado?.nombres ?? ""} ${p.empleado?.apellidos ?? ""}`.trim(),
                Estado: estadoEnPedidosAutomaticos(p.estado) ?? "",
                "Fecha Pedido": dateOnly(p.fecha_pedido),
            };
            const itemRow = (inv, cantidad) => ({
                ...base,
                Proyecto: inv?.proyecto ?? "",
                Prenda: inv?.prenda ?? "",
                Género: inv?.genero ?? "",
                Talla: inv?.talla ?? "",
                Cantidad: cantidad ?? "",
                Notas: p.notas ?? "",
            });
            if (!p.items || p.items.length === 0) {
                rows.push(itemRow(null, ""));
            } else {
                p.items.forEach((it) => rows.push(itemRow(it.inventario, it.cantidad)));
            }
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        ws["!cols"] = [
            { wch: 10 }, { wch: 14 }, { wch: 26 }, { wch: 12 }, { wch: 12 },
            { wch: 18 }, { wch: 28 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 30 },
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Pedidos");

        const fecha = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `Pedidos_Automaticos_${fecha}.xlsx`);
        showToast(`Excel exportado (${rows.length} línea${rows.length !== 1 ? "s" : ""}).`);
    };

    const empleadosConContrato = useMemo(() => {
        const ids = new Set(contratos.map((c) => String(c.empleado_id)));
        return empleados.filter((e) => ids.has(String(e.id)));
    }, [empleados, contratos]);

    const estadosUsados = useMemo(() => {
        const usados = new Set(pedidos.map((p) => estadoEnPedidosAutomaticos(p.estado)).filter(Boolean));
        return ESTADOS.filter((e) => usados.has(e));
    }, [pedidos]);

    const stats = useMemo(
        () => ({
            total: pedidos.length,
            pendientes: pedidos.filter((p) => p.estado === "Pendiente").length,
            enProceso: pedidos.filter((p) => p.estado === "Activo").length,
            completados: pedidos.filter((p) => estadoEnPedidosAutomaticos(p.estado) === "Completado")
                .length,
            cancelados: pedidos.filter((p) => p.estado === "Cancelado").length,
        }),
        [pedidos],
    );

    const filtrosGlobalListos = filtroProyecto !== "Todos";

    // Regional del pedido global: la filtrada o, sin filtro, todas las del proyecto.
    const regionalGlobalNombre =
        filtroRegional !== "Todos"
            ? (regionalesUsados.find(
                  (r) => String(r.id) === String(filtroRegional),
              )?.nombre ?? "")
            : "Todas";

    const pedidosParaGlobal = useMemo(() => {
        if (!filtrosGlobalListos) return [];
        return pedidos.filter((p) => {
            if (p.estado !== "Activo") return false;
            const proyectoPedido = p.contrato_id
                ? (contratoProyectoMap[String(p.contrato_id)] ?? "")
                : "";
            const regionalPedido = p.contrato_id
                ? contratoRegionalMap[String(p.contrato_id)]
                : null;
            const matchRegional =
                filtroRegional === "Todos" ||
                String(regionalPedido?.id ?? "") === String(filtroRegional);
            return proyectoPedido === filtroProyecto && matchRegional;
        });
    }, [
        pedidos,
        filtrosGlobalListos,
        filtroProyecto,
        filtroRegional,
        contratoProyectoMap,
        contratoRegionalMap,
    ]);

    // Pedidos marcados en la ventana del pedido global: al abrirla van todos; el que
    // tenga una novedad se desmarca y sigue En proceso.
    const [seleccionGlobal, setSeleccionGlobal] = useState(() => new Set());
    const abrirGlobal = () => {
        if (!pedidosParaGlobal.length) return;
        setSeleccionGlobal(new Set(pedidosParaGlobal.map((p) => p.id)));
        setGlobalModal(true);
    };
    const toggleGlobal = (id) =>
        setSeleccionGlobal((prev) => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });
    const seleccionadosGlobal = pedidosParaGlobal.filter((p) => seleccionGlobal.has(p.id));
    const todosGlobalMarcados =
        pedidosParaGlobal.length > 0 && seleccionadosGlobal.length === pedidosParaGlobal.length;

    const handleCrearGlobal = async () => {
        if (!seleccionadosGlobal.length) return;
        setGlobalSaving(true);
        try {
            const { data } = await api.post("/pedidos-globales", {
                proyecto: filtroProyecto,
                pedido_ids: seleccionadosGlobal.map((p) => p.id),
                ...(filtroRegional !== "Todos"
                    ? { regional_id: filtroRegional }
                    : {}),
            });
            const idsGlobal = new Set(seleccionadosGlobal.map((p) => p.id));
            queryClient.setQueryData(["pedidos-automaticos"], (prev = []) =>
                prev.map((p) =>
                    idsGlobal.has(p.id) ? { ...p, estado: "Completado" } : p,
                ),
            );
            queryClient.invalidateQueries({ queryKey: ["pedidos-globales"] });
            showToast(
                `Pedido global #${data.global.codigo} creado con ${data.total} pedido${data.total !== 1 ? "s" : ""}.`,
            );
            setGlobalModal(false);
        } catch (err) {
            const msg =
                err?.response?.data?.message ||
                "Error al crear el pedido global.";
            showToast(msg, true);
        } finally {
            setGlobalSaving(false);
        }
    };

    const handleSave = async (form) => {
        try {
            const payload = {
                ...form,
                items: form.items.map(
                    ({ inventario_dotacion_id, cantidad }) => ({
                        inventario_dotacion_id,
                        cantidad: Number(cantidad),
                    }),
                ),
            };
            if (editTarget) {
                const { data } = await api.put(
                    `/pedidos-automaticos/${editTarget.id}`,
                    payload,
                );
                queryClient.setQueryData(["pedidos-automaticos"], (prev = []) =>
                    prev.map((p) => (p.id === editTarget.id ? data : p)),
                );
                queryClient.invalidateQueries({
                    queryKey: ["inventario-dotacion-flat"],
                });
                queryClient.invalidateQueries({
                    queryKey: ["inventario_dotacion"],
                });
                showToast("Pedido actualizado.");
            } else {
                const { data } = await api.post(
                    "/pedidos-automaticos",
                    payload,
                );
                queryClient.setQueryData(
                    ["pedidos-automaticos"],
                    (prev = []) => [data, ...prev],
                );
                queryClient.invalidateQueries({
                    queryKey: ["inventario-dotacion-flat"],
                });
                queryClient.invalidateQueries({
                    queryKey: ["inventario_dotacion"],
                });
                showToast("Pedido creado.");
            }
            setModalOpen(false);
        } catch (err) {
            const msg =
                err?.response?.data?.message || "Error al guardar el pedido.";
            showToast(msg, true);
            throw err;
        }
    };

    const handleDelete = async (pedido) => {
        try {
            await api.delete(`/pedidos-automaticos/${pedido.id}`);
            queryClient.setQueryData(["pedidos-automaticos"], (prev = []) =>
                prev.filter((p) => p.id !== pedido.id),
            );
            queryClient.invalidateQueries({
                queryKey: ["inventario-dotacion-flat"],
            });
            queryClient.invalidateQueries({
                queryKey: ["inventario_dotacion"],
            });
            showToast("Pedido eliminado. Inventario restaurado.");
        } catch {
            showToast("Error al eliminar el pedido.", true);
        } finally {
            setConfirmDelete(null);
        }
    };

    const estadoBadge = (estado) => {
        const map = {
            Pendiente: { bg: "#fff8e0", color: "#856404" },
            Activo: { bg: "#e0f2ff", color: "#1a5fa8" },
            Completado: { bg: "#e0f7f4", color: "#0d6e5a" },
            Cancelado: { bg: "#fce8e8", color: "#a33333" },
        };
        return map[estado] ?? { bg: "#f0f0f0", color: "#555" };
    };

    const buildEditForm = (pedido) => ({
        empleado_id: pedido.empleado_id ?? "",
        contrato_id: pedido.contrato_id ?? "",
        sede_id: pedido.sede_id ?? "",
        sede: pedido.sede ?? null,
        estado: pedido.estado ?? "Pendiente",
        fecha_pedido: dateOnly(pedido.fecha_pedido),
        notas: pedido.notas ?? "",
        items: (pedido.items ?? []).map((it) => ({
            inventario_dotacion_id:
                it.inventario_dotacion_id ?? it.inventario?.id ?? "",
            cantidad: it.cantidad,
            cantidad_por_comprar: it.cantidad_por_comprar ?? 0,
            _inv: it.inventario ?? null,
            inventario: it.inventario ?? null,
        })),
    });

    return (
        <div style={{ width: "100%" }}>
            {toast && (
                <div
                    style={{
                        ...S.toast,
                        background: toast.error ? "#c0392b" : "var(--primary)",
                    }}
                >
                    {toast.msg}
                </div>
            )}

            {/* Stats */}
            <div className="stats-row">
                <div className="stat-card">
                    <div className="stat-num">{stats.total}</div>
                    <div className="stat-label">Total pedidos</div>
                </div>
                <div className="stat-card">
                    <div className="stat-num" style={{ color: "#856404" }}>
                        {stats.pendientes}
                    </div>
                    <div className="stat-label">Pendientes</div>
                </div>
                <div className="stat-card">
                    <div className="stat-num" style={{ color: "#1a5fa8" }}>
                        {stats.enProceso}
                    </div>
                    <div className="stat-label">En proceso</div>
                </div>
                <div className="stat-card">
                    <div className="stat-num" style={{ color: "#0d6e5a" }}>
                        {stats.completados}
                    </div>
                    <div className="stat-label">Completados</div>
                </div>
                <div className="stat-card">
                    <div className="stat-num" style={{ color: "#a33333" }}>
                        {stats.cancelados}
                    </div>
                    <div className="stat-label">Cancelados</div>
                </div>
            </div>

            {/* Toolbar */}
            <div style={S.toolbar}>
                <div style={S.filters}>
                    <div style={S.searchWrap}>
                        <span style={S.searchIcon}>
                            <IconSearch size={15} />
                        </span>
                        <input
                            style={S.searchInput}
                            placeholder="Buscar código, empleado, cédula…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <SelectBuscable
                        style={S.selectFilter}
                        value={filtroEstado}
                        onChange={(e) => setFiltroEstado(e.target.value)}
                    >
                        <option value="Todos">Todos los estados</option>
                        {estadosUsados.map((s) => (
                            <option key={s} value={s}>
                                {ESTADO_LABEL[s] ?? s}
                            </option>
                        ))}
                    </SelectBuscable>
                    {proyectosUsados.length > 0 && (
                        <SelectBuscable
                            style={S.selectFilter}
                            value={filtroProyecto}
                            onChange={(e) => setFiltroProyecto(e.target.value)}
                        >
                            <option value="Todos">Todos los proyectos</option>
                            {proyectosUsados.map((p) => (
                                <option key={p} value={p}>
                                    {p}
                                </option>
                            ))}
                        </SelectBuscable>
                    )}
                    {regionalesUsados.length > 0 && (
                        <SelectBuscable
                            style={S.selectFilter}
                            value={filtroRegional}
                            onChange={(e) => setFiltroRegional(e.target.value)}
                        >
                            <option value="Todos">Todas las regionales</option>
                            {regionalesUsados.map((r) => (
                                <option key={r.id} value={r.id}>
                                    {r.nombre}
                                </option>
                            ))}
                        </SelectBuscable>
                    )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                    {puede.crear && <button
                        style={{
                            padding: "9px 18px",
                            background:
                                pedidosParaGlobal.length > 0
                                    ? "var(--primary)"
                                    : "var(--bg)",
                            color:
                                pedidosParaGlobal.length > 0
                                    ? "#fff"
                                    : "var(--text-muted)",
                            border:
                                pedidosParaGlobal.length > 0
                                    ? "none"
                                    : "1.5px solid var(--border)",
                            borderRadius: "var(--radius-sm)",
                            fontSize: "0.88rem",
                            fontWeight: 700,
                            cursor:
                                pedidosParaGlobal.length > 0
                                    ? "pointer"
                                    : "not-allowed",
                            fontFamily: "Nunito,sans-serif",
                            display: "flex",
                            alignItems: "center",
                            gap: 7,
                        }}
                        onClick={abrirGlobal}
                        title={
                            !filtrosGlobalListos
                                ? "Selecciona un proyecto específico para generar el pedido global"
                                : pedidosParaGlobal.length === 0
                                  ? filtroRegional === "Todos" ? "No hay pedidos en proceso para ese proyecto" : `No hay pedidos en proceso para ese proyecto en ${regionalGlobalNombre || "la regional seleccionada"}`
                                  : ""
                        }
                    >
                        <IconLayers size={16} />
                        Pedido global
                        {pedidosParaGlobal.length > 0 && (
                            <span
                                style={{
                                    background: "rgba(255,255,255,0.25)",
                                    borderRadius: 20,
                                    padding: "1px 8px",
                                    fontSize: "0.78rem",
                                }}
                            >
                                {pedidosParaGlobal.length}
                            </span>
                        )}
                    </button>}
                    {puede.exportar && <button style={S.btnSecondary} onClick={handleExport} disabled={filtered.length === 0}>
                        Exportar Excel
                    </button>}
                    {puede.importar && <button style={S.btnSecondary} onClick={() => setImportOpen(true)}>
                        Importar Excel
                    </button>}
                    {puede.crear && <button
                        className="btn-primary"
                        onClick={() => {
                            setEditTarget(null);
                            setModalOpen(true);
                        }}
                    >
                        + Nuevo pedido
                    </button>}
                </div>
            </div>

            {/* Tabla */}
            <div style={S.tableWrap}>
                {isLoading ? (
                    <div style={S.empty}>
                        <IconLoading size={32} />
                        <p>Cargando pedidos…</p>
                    </div>
                ) : filtered.length === 0 ? (
                    <div style={S.empty}>
                        <IconEmptySearch size={44} />
                        <p>No se encontraron pedidos.</p>
                    </div>
                ) : (
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Código</th>
                                <th>Empleado</th>
                                <th>Fecha</th>
                                <th>Regional</th>
                                <th style={{ textAlign: "center" }}>Items</th>
                                <th>Estado</th>
                                <th style={{ textAlign: "center" }}>
                                    Acciones
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {paginated.map((p) => {
                                const estadoVisible = estadoEnPedidosAutomaticos(p.estado);
                                const badge = estadoBadge(estadoVisible);
                                const empData = empleados.find(
                                    (e) =>
                                        String(e.id) === String(p.empleado_id),
                                );
                                const regionalPedido = p.contrato_id
                                    ? (contratoRegionalMap[
                                          String(p.contrato_id)
                                      ]?.nombre ?? "")
                                    : "";
                                return (
                                    <tr key={p.id}>
                                        <td>
                                            <span
                                                style={{
                                                    fontFamily: "monospace",
                                                    fontWeight: 800,
                                                    fontSize: "0.95rem",
                                                }}
                                            >
                                                #{p.codigo ?? "—"}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={S.avatarCell}>
                                                <div style={S.avatar}>
                                                    {(
                                                        p.empleado?.nombres ||
                                                        "?"
                                                    )
                                                        .charAt(0)
                                                        .toUpperCase()}
                                                    {empData?.fotografia && (
                                                        <img
                                                            src={`/storage/${empData.fotografia}`}
                                                            alt=""
                                                            style={{
                                                                position:
                                                                    "absolute",
                                                                inset: 0,
                                                                width: "100%",
                                                                height: "100%",
                                                                objectFit:
                                                                    "cover",
                                                                borderRadius:
                                                                    "50%",
                                                            }}
                                                            onError={(e) => {
                                                                e.currentTarget.style.display =
                                                                    "none";
                                                            }}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <div
                                                        style={{
                                                            fontWeight: 700,
                                                        }}
                                                    >
                                                        {p.empleado?.nombres}{" "}
                                                        {p.empleado?.apellidos}
                                                    </div>
                                                    <div
                                                        style={{
                                                            fontSize: "0.76rem",
                                                            color: "var(--text-muted)",
                                                        }}
                                                    >
                                                        C.C.{" "}
                                                        {p.empleado?.cedula}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td>
                                            {p.fecha_pedido
                                                ? fmtDateCron(
                                                      parseDateLocal(
                                                          p.fecha_pedido,
                                                      ),
                                                  )
                                                : "—"}
                                        </td>
                                        <td>{regionalPedido || "—"}</td>
                                        <td style={{ textAlign: "center" }}>
                                            <span
                                                style={S.badge(
                                                    "#e8f0ff",
                                                    "#1a4fa8",
                                                )}
                                            >
                                                {(p.items ?? []).length} prenda
                                                {(p.items ?? []).length !== 1
                                                    ? "s"
                                                    : ""}
                                            </span>
                                        </td>
                                        <td>
                                            <span
                                                style={{
                                                    ...S.badge(
                                                        badge.bg,
                                                        badge.color,
                                                    ),
                                                }}
                                            >
                                                {ESTADO_LABEL[estadoVisible] ??
                                                    estadoVisible}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={S.actions}>
                                                <button
                                                    style={S.actionBtn(
                                                        "#e8f0ff",
                                                        "#1a4fa8",
                                                    )}
                                                    title="Ver"
                                                    onClick={() => {
                                                        setViewTarget({
                                                            ...p,
                                                            ...buildEditForm(p),
                                                            id: p.id,
                                                            codigo: p.codigo,
                                                        });
                                                        setViewOpen(true);
                                                    }}
                                                >
                                                    <IconEye />
                                                </button>
                                                {puede.editar && <button
                                                    style={S.actionBtn(
                                                        "#e8f8f5",
                                                        "var(--primary-dark)",
                                                    )}
                                                    title="Editar"
                                                    onClick={() => {
                                                        setEditTarget(p);
                                                        setModalOpen(true);
                                                    }}
                                                >
                                                    <IconEdit />
                                                </button>}
                                                {puede.eliminar && <button
                                                    style={S.actionBtn(
                                                        "#fce8e8",
                                                        "#a33",
                                                    )}
                                                    title="Eliminar"
                                                    onClick={() =>
                                                        setConfirmDelete(p)
                                                    }
                                                >
                                                    <IconTrash size={14} />
                                                </button>}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>

            {!isLoading && filtered.length > POR_PAGINA && (
                <div style={S.paginationBar}>
                    <span style={S.paginationInfo}>
                        Mostrando {(pagina - 1) * POR_PAGINA + 1}–
                        {Math.min(pagina * POR_PAGINA, filtered.length)} de{" "}
                        {filtered.length} pedidos
                    </span>
                    <div style={S.paginationBtns}>
                        <button
                            style={S.pageBtn(pagina === 1, false)}
                            disabled={pagina === 1}
                            onClick={() => setPagina((p) => p - 1)}
                        >
                            ‹
                        </button>
                        {Array.from({ length: totalPaginas }, (_, i) => i + 1)
                            .filter(
                                (p) =>
                                    p === 1 ||
                                    p === totalPaginas ||
                                    Math.abs(p - pagina) <= 1,
                            )
                            .reduce((acc, p, idx, arr) => {
                                if (idx > 0 && p - arr[idx - 1] > 1)
                                    acc.push("…");
                                acc.push(p);
                                return acc;
                            }, [])
                            .map((item, idx) =>
                                item === "…" ? (
                                    <span
                                        key={`e${idx}`}
                                        style={{
                                            padding: "0 4px",
                                            color: "var(--text-muted)",
                                            fontWeight: 700,
                                        }}
                                    >
                                        …
                                    </span>
                                ) : (
                                    <button
                                        key={item}
                                        style={S.pageBtn(
                                            false,
                                            item === pagina,
                                        )}
                                        onClick={() => setPagina(item)}
                                    >
                                        {item}
                                    </button>
                                ),
                            )}
                        <button
                            style={S.pageBtn(pagina === totalPaginas, false)}
                            disabled={pagina === totalPaginas}
                            onClick={() => setPagina((p) => p + 1)}
                        >
                            ›
                        </button>
                    </div>
                </div>
            )}

            {importOpen && (
                <ImportPedidosModal
                    onClose={() => setImportOpen(false)}
                    onImported={() => {
                        queryClient.invalidateQueries({ queryKey: ["pedidos-automaticos"] });
                        queryClient.invalidateQueries({ queryKey: ["inventario-dotacion-flat"] });
                    }}
                    empleados={empleados}
                    contratos={contratos}
                    inventarioFlat={inventarioFlat}
                />
            )}

            {globalModal && (
                <div
                    style={S.overlay}
                >
                    <div
                        style={{ ...S.modal, maxWidth: 620 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={S.modalHeader}>
                            <span style={S.modalTitle}>
                                Generar pedido global
                            </span>
                            <button
                                style={S.closeBtn}
                                onClick={() =>
                                    !globalSaving && setGlobalModal(false)
                                }
                            >
                                <IconClose size={14} />
                            </button>
                        </div>
                        <div
                            style={{
                                padding: "28px 28px 20px",
                                fontSize: "0.93rem",
                                color: "var(--text)",
                            }}
                        >
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 14,
                                    marginBottom: 20,
                                }}
                            >
                                <div
                                    style={{
                                        width: 48,
                                        height: 48,
                                        borderRadius: "50%",
                                        background:
                                            "var(--primary-light, #e0f7f4)",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: 0,
                                        color: "var(--primary)",
                                    }}
                                >
                                    <IconLayers size={24} />
                                </div>
                                <div>
                                    <div
                                        style={{
                                            fontWeight: 700,
                                            fontSize: "1rem",
                                        }}
                                    >
                                        Se agruparán{" "}
                                        <span style={{ color: "#1a5fa8" }}>
                                            {seleccionadosGlobal.length} de{" "}
                                            {pedidosParaGlobal.length} pedido
                                            {pedidosParaGlobal.length !== 1
                                                ? "s"
                                                : ""}
                                        </span>{" "}
                                        en proceso
                                    </div>
                                    <div
                                        style={{
                                            color: "var(--text-muted)",
                                            fontSize: "0.85rem",
                                            marginTop: 3,
                                        }}
                                    >
                                        Proyecto <strong>{filtroProyecto}</strong>{" "}
                                        · Regional{" "}
                                        <strong>{regionalGlobalNombre}</strong>
                                    </div>
                                    <div
                                        style={{
                                            color: "var(--text-muted)",
                                            fontSize: "0.85rem",
                                            marginTop: 3,
                                        }}
                                    >
                                        Los marcados pasarán a estado{" "}
                                        <strong>Completado</strong> con un código
                                        global. Desmarca los que tengan alguna
                                        novedad: seguirán En proceso.
                                    </div>
                                </div>
                            </div>

                            <label
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 8,
                                    fontSize: "0.84rem",
                                    fontWeight: 700,
                                    marginBottom: 8,
                                    cursor: "pointer",
                                }}
                            >
                                <input
                                    type="checkbox"
                                    checked={todosGlobalMarcados}
                                    disabled={globalSaving}
                                    onChange={() =>
                                        setSeleccionGlobal(
                                            todosGlobalMarcados
                                                ? new Set()
                                                : new Set(pedidosParaGlobal.map((p) => p.id)),
                                        )
                                    }
                                />
                                Marcar todos
                            </label>
                            <div
                                style={{
                                    background: "var(--bg)",
                                    border: "1.5px solid var(--border)",
                                    borderRadius: 8,
                                    padding: "8px 14px",
                                    maxHeight: 280,
                                    overflowY: "auto",
                                }}
                            >
                                {pedidosParaGlobal.map((p) => {
                                    const marcado = seleccionGlobal.has(p.id);
                                    const regional = p.contrato_id
                                        ? contratoRegionalMap[String(p.contrato_id)]?.nombre
                                        : null;
                                    return (
                                        <label
                                            key={p.id}
                                            style={{
                                                display: "grid",
                                                gridTemplateColumns: "20px 64px 1fr auto",
                                                gap: 10,
                                                alignItems: "center",
                                                padding: "7px 0",
                                                borderBottom: "1px solid var(--border)",
                                                fontSize: "0.84rem",
                                                cursor: "pointer",
                                                opacity: marcado ? 1 : 0.55,
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={marcado}
                                                disabled={globalSaving}
                                                onChange={() => toggleGlobal(p.id)}
                                            />
                                            <span style={{ fontWeight: 700 }}>#{p.codigo}</span>
                                            <span style={{ minWidth: 0 }}>
                                                <span style={{ display: "block" }}>
                                                    {p.empleado?.nombres} {p.empleado?.apellidos}
                                                </span>
                                                <span style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>
                                                    C.C. {p.empleado?.cedula ?? "—"}
                                                    {regional ? ` · ${regional}` : ""}
                                                </span>
                                            </span>
                                            <span style={{ color: "#1a5fa8", fontWeight: 600, whiteSpace: "nowrap" }}>
                                                {(p.items ?? []).length} prenda
                                                {(p.items ?? []).length !== 1 ? "s" : ""}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>

                            <p
                                style={{
                                    marginTop: 16,
                                    fontSize: "0.83rem",
                                    color: "#856404",
                                    background: "#fff8e0",
                                    padding: "9px 12px",
                                    borderRadius: 8,
                                }}
                            >
                                Esta acción no se puede deshacer directamente.
                                Los pedidos completados solo pueden cancelarse
                                individualmente.
                            </p>
                        </div>
                        <div style={S.modalFooter}>
                            <button
                                style={S.btnSecondary}
                                onClick={() => setGlobalModal(false)}
                                disabled={globalSaving}
                            >
                                Cancelar
                            </button>
                            <button
                                style={{
                                    ...S.btnPrimary,
                                    opacity: globalSaving || !seleccionadosGlobal.length ? 0.6 : 1,
                                }}
                                onClick={handleCrearGlobal}
                                disabled={globalSaving || !seleccionadosGlobal.length}
                            >
                                {globalSaving
                                    ? "Generando…"
                                    : "Confirmar pedido global"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {confirmDelete && (
                <div style={S.overlay}>
                    <div
                        style={{ ...S.modal, maxWidth: 440 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={S.modalHeader}>
                            <span style={S.modalTitle}>
                                Confirmar eliminación
                            </span>
                            <button
                                style={S.closeBtn}
                                onClick={() => setConfirmDelete(null)}
                            >
                                <IconClose size={14} />
                            </button>
                        </div>
                        <div
                            style={{
                                padding: "24px 28px",
                                fontSize: "0.92rem",
                                color: "var(--text)",
                            }}
                        >
                            ¿Eliminar el pedido{" "}
                            <strong>#{confirmDelete.codigo}</strong>?
                            {confirmDelete.estado === "Activo" && (
                                <p
                                    style={{
                                        marginTop: 10,
                                        color: "#856404",
                                        background: "#fff8e0",
                                        padding: "10px 12px",
                                        borderRadius: 8,
                                        fontSize: "0.85rem",
                                    }}
                                >
                                    Este pedido está <strong>Activo</strong>. Al
                                    eliminarlo, las prendas asignadas serán
                                    devueltas al inventario.
                                </p>
                            )}
                        </div>
                        <div style={{ ...S.modalFooter }}>
                            <button
                                style={S.btnSecondary}
                                onClick={() => setConfirmDelete(null)}
                            >
                                Cancelar
                            </button>
                            <button
                                style={{
                                    ...S.btnPrimary,
                                    background: "#c0392b",
                                }}
                                onClick={() => handleDelete(confirmDelete)}
                            >
                                Eliminar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                onSave={handleSave}
                initial={
                    editTarget
                        ? {
                              ...editTarget,
                              ...buildEditForm(editTarget),
                              id: editTarget.id,
                              codigo: editTarget.codigo,
                          }
                        : EMPTY_FORM
                }
                title={
                    editTarget
                        ? `Editar Pedido #${editTarget.codigo}`
                        : "Nuevo Pedido de Dotación"
                }
                empleados={empleadosConContrato}
                contratos={contratos}
                inventarioFlat={inventarioFlat}
                cronogramas={cronogramas}
                queryClient={queryClient}
            />

            <Modal
                open={viewOpen}
                onClose={() => setViewOpen(false)}
                initial={viewTarget || EMPTY_FORM}
                title={`Ver Pedido #${viewTarget?.codigo ?? ""}`}
                empleados={empleados}
                contratos={contratos}
                inventarioFlat={inventarioFlat}
                cronogramas={cronogramas}
                readOnly
            />
        </div>
    );
}
const S = {
    toolbar: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        marginBottom: 20,
        flexWrap: "wrap",
    },
    filters: {
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
        flex: 1,
    },
    searchWrap: { position: "relative", flex: 1, minWidth: 200, maxWidth: 380 },
    searchIcon: {
        position: "absolute",
        left: 11,
        top: "50%",
        transform: "translateY(-50%)",
        display: "flex",
        alignItems: "center",
        color: "var(--text-muted)",
        pointerEvents: "none",
    },
    searchInput: {
        width: "100%",
        padding: "9px 12px 9px 34px",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.88rem",
        fontFamily: "Nunito,sans-serif",
        background: "var(--white)",
        color: "var(--text)",
        outline: "none",
    },
    selectFilter: {
        padding: "9px 12px",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.85rem",
        fontFamily: "Nunito,sans-serif",
        background: "var(--white)",
        color: "var(--text)",
        outline: "none",
        cursor: "pointer",
        minWidth: 160,
    },
    tableWrap: {
        background: "var(--white)",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius)",
        boxShadow: "var(--shadow)",
        overflowX: "auto",
    },
    avatarCell: { display: "flex", alignItems: "center", gap: 10 },
    avatar: {
        width: 34,
        height: 34,
        borderRadius: "50%",
        background: "var(--primary)",
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 800,
        fontSize: "0.95rem",
        flexShrink: 0,
        overflow: "hidden",
        position: "relative",
    },
    badge: (bg, color) => ({
        background: bg,
        color,
        borderRadius: 20,
        padding: "3px 10px",
        fontSize: "0.78rem",
        fontWeight: 700,
        whiteSpace: "nowrap",
    }),
    actions: { display: "flex", gap: 6, justifyContent: "center" },
    actionBtn: (bg, color) => ({
        background: bg,
        border: "none",
        borderRadius: 6,
        padding: "5px 8px",
        cursor: "pointer",
        fontSize: "0.85rem",
        color,
        transition: "opacity 0.15s",
    }),
    empty: {
        padding: "60px 20px",
        textAlign: "center",
        color: "var(--text-muted)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 12,
    },
    overlay: {
        position: "fixed",
        inset: 0,
        background: "rgba(26,58,53,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 5000,
        padding: 20,
    },
    modal: {
        background: "var(--white)",
        borderRadius: "var(--radius)",
        boxShadow: "0 16px 60px rgba(26,155,140,0.22)",
        width: "100%",
        maxWidth: "min(1100px, 94vw)",
        maxHeight: "92vh",
        display: "flex",
        flexDirection: "column",
    },
    modalHeader: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "22px 28px",
        background: "var(--primary)",
        borderTopLeftRadius: "var(--radius)",
        borderTopRightRadius: "var(--radius)",
        flexShrink: 0,
    },
    modalTitle: {
        fontFamily: "'Poppins',sans-serif",
        fontWeight: 700,
        fontSize: "1.15rem",
        color: "#fff",
    },
    closeBtn: {
        background: "none",
        border: "1.5px solid rgba(255,255,255,0.6)",
        borderRadius: "50%",
        width: 26,
        height: 26,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        color: "#fff",
    },
    tabBar: {
        display: "flex",
        padding: "0 28px",
        gap: 0,
        flexShrink: 0,
        borderBottom: "2px solid var(--border)",
    },
    tab: {
        padding: "11px 20px",
        background: "transparent",
        border: "none",
        borderBottom: "2px solid transparent",
        marginBottom: -2,
        fontSize: "0.88rem",
        fontWeight: 700,
        fontFamily: "Nunito,sans-serif",
        color: "var(--text-muted)",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 6,
    },
    tabActive: {
        padding: "11px 20px",
        background: "transparent",
        border: "none",
        borderBottom: "2px solid var(--primary)",
        marginBottom: -2,
        fontSize: "0.88rem",
        fontWeight: 700,
        fontFamily: "Nunito,sans-serif",
        color: "var(--primary)",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 6,
    },
    tabBadge: {
        background: "var(--primary)",
        color: "#fff",
        borderRadius: 20,
        padding: "1px 7px",
        fontSize: "0.7rem",
        fontWeight: 800,
    },
    modalBody: {
        padding: "22px 28px 28px",
        overflowY: "auto",
        overflowX: "hidden",
        flex: 1,
    },
    modalFooter: {
        display: "flex",
        justifyContent: "flex-end",
        gap: 12,
        padding: "16px 28px",
        borderTop: "1.5px solid var(--border)",
        flexShrink: 0,
    },
    grid2: {
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(230px, 100%), 1fr))",
        gap: 16,
    },
    formGroup: {
        display: "flex",
        flexDirection: "column",
        gap: 5,
        minWidth: 0,
    },
    label: { fontSize: "0.78rem", fontWeight: 700, color: "var(--text)" },
    input: {
        width: "100%",
        boxSizing: "border-box",
        padding: "8px 10px",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.88rem",
        fontFamily: "Nunito,sans-serif",
        color: "var(--text)",
        background: "var(--white)",
        outline: "none",
    },
    inputErr: { borderColor: "#e74c3c" },
    inputDisabled: {
        background: "var(--bg)",
        cursor: "default",
        color: "var(--text-muted)",
    },
    err: { color: "#e74c3c", fontSize: "0.75rem", marginTop: 2 },
    btnPrimary: {
        padding: "10px 24px",
        background: "var(--primary)",
        color: "#fff",
        border: "none",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.9rem",
        fontWeight: 700,
        cursor: "pointer",
        fontFamily: "Nunito,sans-serif",
    },
    btnSecondary: {
        padding: "10px 20px",
        background: "var(--bg)",
        color: "var(--text)",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.9rem",
        fontWeight: 700,
        cursor: "pointer",
        fontFamily: "Nunito,sans-serif",
    },
    alertaBanner: {
        background: "#fce8e8",
        color: "#a33",
        border: "1px solid #f5c6cb",
        borderRadius: 8,
        padding: "10px 14px",
        fontSize: "0.85rem",
        marginBottom: 12,
    },
    fileDrop: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        padding: "22px 16px",
        border: "1.5px dashed var(--primary)",
        borderRadius: "var(--radius-sm)",
        background: "var(--bg)",
        color: "var(--primary)",
        cursor: "pointer",
        marginTop: 4,
        textAlign: "center",
    },
    dropdown: {
        position: "absolute",
        top: "calc(100% + 2px)",
        left: 0,
        right: 0,
        background: "var(--white)",
        border: "1.5px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        boxShadow: "0 6px 20px rgba(0,0,0,0.13)",
        zIndex: 2000,
        maxHeight: 220,
        overflowY: "auto",
    },
    dropdownItem: {
        padding: "8px 12px",
        cursor: "pointer",
        fontSize: "0.86rem",
        borderBottom: "1px solid var(--border)",
        display: "flex",
        alignItems: "center",
        gap: 4,
    },
    dropdownEmpty: {
        padding: "10px 12px",
        fontSize: "0.85rem",
        color: "var(--text-muted)",
    },
    paginationBar: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 4px",
        flexWrap: "wrap",
        gap: 10,
    },
    paginationInfo: {
        fontSize: "0.84rem",
        color: "var(--text-muted)",
        fontWeight: 600,
    },
    paginationBtns: { display: "flex", alignItems: "center", gap: 4 },
    pageBtn: (disabled, active) => ({
        minWidth: 32,
        height: 32,
        padding: "0 8px",
        border: active ? "none" : "1.5px solid var(--border)",
        borderRadius: 6,
        background: active
            ? "var(--primary)"
            : disabled
              ? "var(--bg)"
              : "var(--white)",
        color: active ? "#fff" : disabled ? "var(--text-muted)" : "var(--text)",
        fontWeight: 700,
        fontSize: "0.88rem",
        cursor: disabled ? "default" : "pointer",
        fontFamily: "Nunito,sans-serif",
        opacity: disabled ? 0.5 : 1,
    }),
    toast: {
        position: "fixed",
        bottom: 28,
        right: 28,
        color: "#fff",
        borderRadius: "var(--radius-sm)",
        padding: "13px 22px",
        fontWeight: 700,
        fontSize: "0.92rem",
        zIndex: 9999,
        boxShadow: "0 8px 28px rgba(26,155,140,0.35)",
    },
};
