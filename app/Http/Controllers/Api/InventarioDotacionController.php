<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\InventarioDotacion;
use App\Models\PedidoAutomatico;
use App\Models\Proyecto;
use App\Models\User;
use App\Services\EmpresaProyectoRules;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

// N/A: prendas que se asignan a cualquier persona sin importar su género (carnet, gorra...).
const GENEROS_DOTACION = ['Masculino', 'Femenino', 'N/A'];

class InventarioDotacionController extends Controller
{
    /** Fuente única de verdad: las claves de InventarioDotacion::PROYECTO_DOTACION_A_PROYECTO. */
    public static function proyectosDotacion(): array
    {
        return array_keys(InventarioDotacion::PROYECTO_DOTACION_A_PROYECTO);
    }

    /**
     * Nombre de la empresa del usuario. `users.empresa_id` solo se puebla desde el módulo
     * Empleados y muchos usuarios (creados/editados solo desde Contratos) lo tienen vacío, así
     * que si falta se cae al campo `contratos.empresa` (texto libre) de su contrato vigente —
     * que es donde el módulo de Contratos sí guarda este dato de forma confiable (ver
     * Administrativo > Administración de Contratos, campo "Empresa").
     */
    private function empresaUsuario(?User $user): ?string
    {
        if (!$user) {
            return null;
        }

        if ($user->empresa_id) {
            return $user->empresa?->nombre;
        }

        return $user->contratos()
            ->whereNotNull('empresa')
            ->orderByRaw("estado_contrato = 'Vigente' desc")
            ->orderByDesc('fecha_ingreso')
            ->value('empresa');
    }

    /**
     * Tabs de dotación (claves de PROYECTO_DOTACION_A_PROYECTO) que el usuario puede ver/gestionar,
     * según la empresa a la que pertenece (misma regla que EmpresaProyectoRules usa para
     * contratos/empleados: SYM ve todo menos DIRECTV, Servimercadeo ve DIRECTV y ADMINISTRATIVO).
     * Si el usuario no tiene empresa asignada, o su empresa no está sujeta a la regla, ve todas.
     * El admin siempre ve y gestiona el inventario completo, sin importar su empresa.
     */
    private function proyectosPermitidos(?User $user): array
    {
        $todas = self::proyectosDotacion();

        // Admin y TH (Talento Humano gestiona la dotación de todos) ven todos los proyectos y
        // sus sedes, sin importar la empresa de su contrato.
        if (in_array($user?->rol, ['admin', 'th'], true)) {
            return $todas;
        }

        $empresa = $this->empresaUsuario($user);
        if (!EmpresaProyectoRules::restringida($empresa)) {
            return $todas;
        }

        // Un tab sin proyecto mapeado no se le muestra a un usuario con empresa restringida.
        return array_values(array_filter($todas, function ($tab) use ($empresa) {
            $proyecto = InventarioDotacion::PROYECTO_DOTACION_A_PROYECTO[$tab] ?? null;
            return $proyecto !== null && EmpresaProyectoRules::permite($empresa, $proyecto);
        }));
    }

    /** Tabs visibles para el usuario logueado (usado por GET inventario-dotacion/proyectos). */
    public function proyectosDotacionUsuario(Request $request)
    {
        return response()->json($this->proyectosPermitidos($request->user()));
    }

    private function sedeIdsValidasParaProyecto(string $proyectoDotacion): array
    {
        $nombreProyecto = InventarioDotacion::PROYECTO_DOTACION_A_PROYECTO[$proyectoDotacion] ?? null;
        if (!$nombreProyecto) {
            return [];
        }

        $proyecto = Proyecto::where('nombre', $nombreProyecto)->first();
        if (!$proyecto) {
            return [];
        }

        return $proyecto->sedes()->pluck('sedes.id')->all();
    }

    public function sedesDisponibles(Request $request)
    {
        $request->validate([
            'proyecto' => 'required|in:' . implode(',', self::proyectosDotacion()),
        ]);

        if (!in_array($request->proyecto, $this->proyectosPermitidos($request->user()), true)) {
            return response()->json([]);
        }

        $nombreProyecto = InventarioDotacion::PROYECTO_DOTACION_A_PROYECTO[$request->proyecto] ?? null;
        $proyecto = $nombreProyecto ? Proyecto::where('nombre', $nombreProyecto)->first() : null;

        if (!$proyecto) {
            return response()->json([]);
        }

        return response()->json(
            $proyecto->sedes()->orderBy('sedes.nombre')->get(['sedes.id', 'sedes.nombre'])
        );
    }

    private function validarSedeParaProyecto(?int $sedeId, string $proyecto): ?string
    {
        if ($sedeId === null) {
            return null;
        }

        if (!in_array($sedeId, $this->sedeIdsValidasParaProyecto($proyecto), true)) {
            return 'La sede seleccionada no pertenece al proyecto elegido.';
        }

        return null;
    }

    private function filtrarInventario(Request $request)
    {
        $query = InventarioDotacion::with('sede:id,nombre')
            ->whereIn('proyecto', $this->proyectosPermitidos($request->user()))
            ->orderBy('proyecto')
            ->orderBy('prenda')
            ->orderBy('genero')
            ->orderBy('talla');

        if ($request->filled('proyecto') && $request->proyecto !== 'Todos') {
            $query->where('proyecto', $request->proyecto);
        }

        if ($request->filled('sede_id') && $request->sede_id !== 'Todas') {
            $query->where('sede_id', $request->sede_id);
        }

        if ($request->filled('prenda') && $request->prenda !== 'Todos') {
            $query->where('prenda', $request->prenda);
        }

        if ($request->filled('genero') && $request->genero !== 'Todos') {
            $query->where('genero', $request->genero);
        }

        if ($request->filled('talla') && $request->talla !== 'Todos') {
            $query->where('talla', $request->talla);
        }

        if ($request->filled('search')) {
            $texto = '%' . $request->search . '%';
            $query->where(fn ($q) => $q
                ->where('prenda', 'like', $texto)
                ->orWhere('genero', 'like', $texto)
                ->orWhere('talla', 'like', $texto)
                ->orWhereHas('sede', fn ($q2) => $q2->where('nombre', 'like', $texto)));
        }

        return $query;
    }

    private function serializarFila(InventarioDotacion $r): array
    {
        $item = $r->toArray();
        $item['sede_nombre'] = $r->sede->nombre ?? null;
        unset($item['sede'], $item['created_at'], $item['updated_at']);
        return $item;
    }

    private const CACHE_KEY_FLAT = InventarioDotacion::CACHE_KEY_FLAT;

    /**
     * Invalida la caché del catálogo completo (usada por el fetch "sin filtros" de abajo).
     * Se llama tras cualquier escritura en inventario_dotacion.
     */
    private function olvidarCacheFlat(): void
    {
        Cache::store('file')->forget(self::CACHE_KEY_FLAT);
    }

    /**
     * Devuelve el inventario filtrado. Sin `per_page` se comporta igual que siempre (arreglo
     * completo) — así PedidosAutomaticosCrud.jsx y PedidosGlobalesCrud.jsx, que piden el
     * catálogo entero sin paginar para buscar ítems por talla/género, no se ven afectados.
     * Con `per_page` pagina server-side, que es lo que usa ProductosDotacion.jsx.
     *
     * El caso "sin filtros ni per_page" (el catálogo completo, ~8700 filas) se cachea unos
     * minutos: es la misma respuesta para cualquier usuario y se pide en cada carga de
     * PedidosAutomaticosCrud/PedidosGlobalesCrud, así que evita re-escanear y re-serializar
     * toda la tabla en cada request. Se invalida en cuanto algo se crea/edita/borra.
     */
    public function index(Request $request)
    {
        $sinFiltros = !$request->filled('proyecto') && !$request->filled('sede_id')
            && !$request->filled('prenda') && !$request->filled('genero')
            && !$request->filled('talla') && !$request->filled('search');

        if ($sinFiltros && !$request->filled('per_page')) {
            // Query plana (sin hidratar modelos Eloquent) a propósito: con ~8-9 mil filas,
            // ->with('sede')->get()->map(fn($r) => $r->toArray()...) tarda decenas de
            // segundos por el costo de hidratar y serializar miles de modelos; un JOIN +
            // DB::table() hace lo mismo en un par de segundos.
            //
            // Se cachea explícitamente en el store "file" (no en el de la app, "database"):
            // el JSON de todo el catálogo pesa ~1.9MB y el `cache` de MySQL tiene
            // max_allowed_packet=1MB, así que con el store de BD el propio Cache::remember()
            // lanzaba "Got a packet bigger than 'max_allowed_packet' bytes" y tumbaba este
            // endpoint completo (index() nunca llegaba a responder).
            $data = Cache::store('file')->remember(self::CACHE_KEY_FLAT, 180, function () {
                return DB::table('inventario_dotacion as i')
                    ->leftJoin('sedes as s', 's.id', '=', 'i.sede_id')
                    ->orderBy('i.proyecto')->orderBy('i.prenda')->orderBy('i.genero')->orderBy('i.talla')
                    ->get([
                        'i.id', 'i.proyecto', 'i.sede_id', 'i.prenda', 'i.genero', 'i.talla',
                        'i.precio', 'i.cantidad', 'i.stock_minimo', 's.nombre as sede_nombre',
                    ])
                    ->all();
            });
            // La caché guarda el catálogo COMPLETO (misma para todos); el filtro por empresa se
            // aplica después, por usuario, para que nadie vea proyectos que no le corresponden.
            $permitidos = $this->proyectosPermitidos($request->user());
            $data = array_values(array_filter($data, fn ($fila) => in_array($fila->proyecto, $permitidos, true)));

            return response()->json($data);
        }

        $query = $this->filtrarInventario($request);

        if ($request->filled('per_page')) {
            $paginado = $query->paginate((int) $request->per_page);
            $paginado->getCollection()->transform(fn ($r) => $this->serializarFila($r));
            return response()->json($paginado);
        }

        return response()->json($query->get()->map(fn ($r) => $this->serializarFila($r)));
    }

    /** Totales por proyecto y conteo de items en stock bajo/crítico, para las tarjetas de stats. */
    public function resumen(Request $request)
    {
        $filas = InventarioDotacion::selectRaw('proyecto, SUM(cantidad) as total, SUM(CASE WHEN stock_minimo > 0 AND cantidad <= stock_minimo THEN 1 ELSE 0 END) as bajo_stock')
            ->whereIn('proyecto', $this->proyectosPermitidos($request->user()))
            ->groupBy('proyecto')
            ->get();

        $porProyecto = $filas->pluck('total', 'proyecto');

        return response()->json([
            'total'        => (int) $filas->sum('total'),
            'bajoStock'    => (int) $filas->sum('bajo_stock'),
            'porProyecto'  => $porProyecto,
        ]);
    }

    /** Prendas y tallas distintas disponibles para el proyecto/sede/género elegidos, para los chips de filtro. */
    public function filtros(Request $request)
    {
        $base = fn () => InventarioDotacion::query()
            ->whereIn('proyecto', $this->proyectosPermitidos($request->user()))
            ->when($request->filled('proyecto') && $request->proyecto !== 'Todos', fn ($q) => $q->where('proyecto', $request->proyecto))
            ->when($request->filled('sede_id') && $request->sede_id !== 'Todas', fn ($q) => $q->where('sede_id', $request->sede_id));

        $prendas = $base()->distinct()->orderBy('prenda')->pluck('prenda');

        $tallas = $base()
            ->when($request->filled('prenda') && $request->prenda !== 'Todos', fn ($q) => $q->where('prenda', $request->prenda))
            ->when($request->filled('genero') && $request->genero !== 'Todos', fn ($q) => $q->where('genero', $request->genero))
            ->distinct()->pluck('talla');

        return response()->json(['prendas' => $prendas, 'tallas' => $tallas]);
    }

    /** Mensaje de error si el usuario no puede gestionar ese proyecto de dotación, o null si sí puede. */
    private function validarProyectoPermitido(?User $user, string $proyecto): ?string
    {
        if (!in_array($proyecto, $this->proyectosPermitidos($user), true)) {
            return "No tiene permiso para gestionar el proyecto \"{$proyecto}\".";
        }

        return null;
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'proyecto'     => 'required|in:' . implode(',', self::proyectosDotacion()),
            'sede_id'      => 'nullable|integer|exists:sedes,id',
            'prenda'       => 'required|string|max:150',
            'genero'       => 'required|in:Masculino,Femenino,N/A',
            'talla'        => 'required|string|max:10',
            'precio'       => 'nullable|integer|min:0',
            'cantidad'     => 'required|integer|min:0',
            'stock_minimo' => 'nullable|integer|min:0',
        ]);

        if ($error = $this->validarProyectoPermitido($request->user(), $data['proyecto'])) {
            return response()->json(['message' => $error], 403);
        }

        if ($error = $this->validarSedeParaProyecto($data['sede_id'] ?? null, $data['proyecto'])) {
            return response()->json(['message' => $error], 422);
        }

        $item = InventarioDotacion::updateOrCreate(
            [
                'proyecto' => $data['proyecto'],
                'sede_id'  => $data['sede_id'] ?? null,
                'prenda'   => $data['prenda'],
                'genero'   => $data['genero'],
                'talla'    => $data['talla'],
            ],
            [
                'precio'       => $data['precio'] ?? 0,
                'cantidad'     => $data['cantidad'],
                'stock_minimo' => $data['stock_minimo'] ?? 0,
            ]
        );

        $this->olvidarCacheFlat();
        return response()->json($item, 201);
    }

    public function storeBulk(Request $request)
    {
        $request->validate([
            'items'                => 'required|array|min:1',
            'items.*.proyecto'     => 'required|in:' . implode(',', self::proyectosDotacion()),
            'items.*.sede_id'      => 'nullable|integer|exists:sedes,id',
            'items.*.prenda'       => 'required|string|max:150',
            'items.*.genero'       => 'required|in:Masculino,Femenino,N/A',
            'items.*.talla'        => 'required|string|max:10',
            'items.*.precio'       => 'nullable|integer|min:0',
            'items.*.cantidad'     => 'required|integer|min:0',
            'items.*.stock_minimo' => 'nullable|integer|min:0',
        ]);

        foreach ($request->items as $item) {
            if ($error = $this->validarProyectoPermitido($request->user(), $item['proyecto'])) {
                return response()->json(['message' => $error], 403);
            }
            if ($error = $this->validarSedeParaProyecto($item['sede_id'] ?? null, $item['proyecto'])) {
                return response()->json(['message' => $error], 422);
            }
        }

        $saved = 0;
        foreach ($request->items as $item) {
            InventarioDotacion::updateOrCreate(
                [
                    'proyecto' => $item['proyecto'],
                    'sede_id'  => $item['sede_id'] ?? null,
                    'prenda'   => $item['prenda'],
                    'genero'   => $item['genero'],
                    'talla'    => $item['talla'],
                ],
                [
                    'precio'       => $item['precio'] ?? 0,
                    'cantidad'     => $item['cantidad'],
                    'stock_minimo' => $item['stock_minimo'] ?? 0,
                ]
            );
            $saved++;
        }

        $this->olvidarCacheFlat();
        return response()->json(['saved' => $saved]);
    }

    public function import(Request $request)
    {
        $request->validate([
            'items'                => 'required|array|min:1',
            'items.*.proyecto'     => 'required|in:' . implode(',', self::proyectosDotacion()),
            'items.*.sede_id'      => 'nullable|integer|exists:sedes,id',
            'items.*.prenda'       => 'required|string|max:150',
            'items.*.genero'       => 'required|in:Masculino,Femenino,N/A',
            'items.*.talla'        => 'required|string|max:10',
            'items.*.precio'       => 'nullable|integer|min:0',
            'items.*.cantidad'     => 'required|integer|min:0',
            'items.*.stock_minimo' => 'nullable|integer|min:0',
            // Excel de una compra de dotación: cada fila dice para qué pedido se compró.
            'items.*.pedido_codigo' => 'nullable|string|max:10',
            'items.*.sede_nombre'   => 'nullable|string|max:150',
        ]);

        foreach ($request->items as $item) {
            if ($error = $this->validarProyectoPermitido($request->user(), $item['proyecto'])) {
                return response()->json(['message' => $error], 403);
            }
            // La fila de una compra ya existe (el pedido la creó): su sede puede no ser del proyecto.
            if (empty($item['pedido_codigo']) && $error = $this->validarSedeParaProyecto($item['sede_id'] ?? null, $item['proyecto'])) {
                return response()->json(['message' => $error], 422);
            }
        }

        $resultado = ['creados' => 0, 'actualizados' => 0, 'asignados_a_pedidos' => [], 'pedidos_completos' => [], 'omitidas' => []];

        DB::transaction(function () use ($request, &$resultado) {
            $pedidosTocados = [];

            foreach ($request->items as $item) {
                if (!empty($item['pedido_codigo'])) {
                    $this->importarFilaDeCompra($item, $resultado, $pedidosTocados);
                    continue;
                }

                $existente = InventarioDotacion::where([
                    'proyecto' => $item['proyecto'],
                    'sede_id'  => $item['sede_id'] ?? null,
                    'prenda'   => $item['prenda'],
                    'genero'   => $item['genero'],
                    'talla'    => $item['talla'],
                ])->first();

                if ($existente) {
                    $existente->increment('cantidad', $item['cantidad']);
                    $resultado['actualizados']++;
                } else {
                    InventarioDotacion::create([
                        'proyecto'     => $item['proyecto'],
                        'sede_id'      => $item['sede_id'] ?? null,
                        'prenda'       => $item['prenda'],
                        'genero'       => $item['genero'],
                        'talla'        => $item['talla'],
                        'precio'       => $item['precio'] ?? 0,
                        'cantidad'     => $item['cantidad'],
                        'stock_minimo' => $item['stock_minimo'] ?? 10,
                    ]);
                    $resultado['creados']++;
                }
            }

            // Con todo comprado, el pedido sale de Compras y vuelve a Dotación.
            foreach ($pedidosTocados as $pedido) {
                if ($pedido->estado === PedidoAutomatico::ENVIAR_A_COMPRAS && !$pedido->items()->where('cantidad_por_comprar', '>', 0)->exists()) {
                    $pedido->cambiarEstado($pedido->estadoAlSalirDeCompras());
                    $resultado['pedidos_completos'][] = $pedido->codigo;
                }
            }
        });

        $this->olvidarCacheFlat();
        return response()->json($resultado);
    }

    /**
     * Lo comprado es del pedido que lo pidió: no pasa por stock libre, baja lo que tiene por
     * comprar. Solo lo que sobre entra al inventario. Si la línea ya no tiene nada pendiente
     * (el mismo Excel importado dos veces) la fila se omite, para no inflar el inventario.
     */
    private function importarFilaDeCompra(array $item, array &$resultado, array &$pedidosTocados): void
    {
        $descripcion = "{$item['prenda']} talla {$item['talla']}";
        $omitir = function (string $motivo) use ($item, $descripcion, &$resultado) {
            $resultado['omitidas'][] = ['pedido' => $item['pedido_codigo'], 'prenda' => $descripcion, 'motivo' => $motivo];
        };

        $pedido = PedidoAutomatico::where('codigo', $item['pedido_codigo'])->lockForUpdate()->first();
        if (!$pedido) {
            $omitir('El pedido no existe.');
            return;
        }

        $sedeId = $item['sede_id'] ?? (!empty($item['sede_nombre'])
            ? \App\Models\Sede::whereRaw('UPPER(nombre) = ?', [mb_strtoupper($item['sede_nombre'], 'UTF-8')])->value('id')
            : null);
        $fila = InventarioDotacion::where([
            'proyecto' => $item['proyecto'], 'sede_id' => $sedeId, 'prenda' => $item['prenda'], 'genero' => $item['genero'], 'talla' => $item['talla'],
        ])->lockForUpdate()->first();
        $linea = $fila
            ? $pedido->items()->where('inventario_dotacion_id', $fila->id)->where('cantidad_por_comprar', '>', 0)->lockForUpdate()->first()
            : null;
        if (!$linea) {
            $omitir('El pedido no tiene esa prenda pendiente por comprar (¿ya se importó?).');
            return;
        }

        $asignado = min($item['cantidad'], $linea->cantidad_por_comprar);
        $linea->decrement('cantidad_por_comprar', $asignado);
        // Si el pedido aún no descuenta stock (Pendiente), lo comprado queda en inventario y lo
        // descuenta al activarse.
        $fila->increment('cantidad', PedidoAutomatico::descuentaStock($pedido->estado) ? $item['cantidad'] - $asignado : $item['cantidad']);

        $resultado['actualizados']++;
        $resultado['asignados_a_pedidos'][] = ['pedido' => $pedido->codigo, 'prenda' => $descripcion, 'cantidad' => $asignado];
        $pedidosTocados[$pedido->id] = $pedido;
    }

    public function update(Request $request, InventarioDotacion $inventarioDotacion)
    {
        if ($error = $this->validarProyectoPermitido($request->user(), $inventarioDotacion->proyecto)) {
            return response()->json(['message' => $error], 403);
        }

        $data = $request->validate([
            'sede_id'      => 'nullable|integer|exists:sedes,id',
            'cantidad'     => 'required|integer|min:0',
            'stock_minimo' => 'nullable|integer|min:0',
            'precio'       => 'nullable|integer|min:0',
        ]);

        if (array_key_exists('sede_id', $data) && $error = $this->validarSedeParaProyecto($data['sede_id'], $inventarioDotacion->proyecto)) {
            return response()->json(['message' => $error], 422);
        }

        $inventarioDotacion->update([
            'sede_id'      => array_key_exists('sede_id', $data) ? $data['sede_id'] : $inventarioDotacion->sede_id,
            'cantidad'     => $data['cantidad'],
            'stock_minimo' => $data['stock_minimo'] ?? $inventarioDotacion->stock_minimo,
            'precio'       => $data['precio'] ?? $inventarioDotacion->precio,
        ]);

        $this->olvidarCacheFlat();
        return response()->json($inventarioDotacion);
    }

    public function destroy(Request $request, InventarioDotacion $inventarioDotacion)
    {
        if ($error = $this->validarProyectoPermitido($request->user(), $inventarioDotacion->proyecto)) {
            return response()->json(['message' => $error], 403);
        }

        // Una prenda que está en pedidos no se puede borrar (la base lo impide): se avisa en
        // vez de responder con un error del servidor.
        $codigos = \App\Models\PedidoAutomatico::whereHas('items', fn ($q) => $q->where('inventario_dotacion_id', $inventarioDotacion->id))
            ->orderBy('codigo')->limit(5)->pluck('codigo');
        if ($codigos->isNotEmpty()) {
            return response()->json([
                'message' => "No se puede eliminar {$inventarioDotacion->prenda} talla {$inventarioDotacion->talla}: está en pedidos de dotación (#"
                    . $codigos->implode(', #') . '). Deja su cantidad en 0 si ya no se usa.',
            ], 422);
        }

        $inventarioDotacion->delete();
        $this->olvidarCacheFlat();
        return response()->json(null, 204);
    }
}
