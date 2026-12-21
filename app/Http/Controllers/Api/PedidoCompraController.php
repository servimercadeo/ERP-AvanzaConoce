<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Aliado;
use App\Models\PedidoCompra;
use App\Models\PedidoCompraItem;
use App\Models\TipoProducto;
use App\Models\User;
use App\Services\ActaPedidoCompraService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class PedidoCompraController extends Controller
{
    public function index(Request $request)
    {
        return response()->json(
            PedidoCompra::visiblesPara($request->user())
                ->with(['items.tipoProducto:id,nombre,categoria', 'asignadoA:id,name', 'empresa:id,nombre'])->orderBy('id', 'desc')->get()
        );
    }

    /** Aliados activos para "Responsable" cuando el pedido es de tipo Aliado (nombre, por id). */
    public function aliados(Request $request)
    {
        $soloElSuyo = PedidoCompra::aliadoDe($request->user());

        return response()->json(
            Aliado::where('activo', true)
                ->when($soloElSuyo, fn ($q, $aliado) => $q->whereKey($aliado->id))
                ->orderBy('nombre')->get(['id', 'nombre'])
        );
    }

    /**
     * Asignación de Pedidos: quién queda a cargo de GESTIONAR este pedido (cotizar,
     * comprar, hacer seguimiento) — no confundir con `responsable`, que es quién lo
     * pidió. Solo se puede asignar una vez que la revisión de stock dejó al menos un
     * producto listo para entregar (aprobado por stock o por traslado): antes de eso no
     * hay nada que gestionar todavía. Al asignar a alguien por primera vez (o al
     * reasignar), justo ahí se envía el Acta de Entrega consolidada al responsable del
     * pedido con lo que ya quedó aprobado. Mandar `asignado_a_user_id: null` desasigna
     * el pedido sin enviar nada.
     */
    public function asignar(Request $request, PedidoCompra $pedidoCompra)
    {
        $data = $request->validate([
            'asignado_a_user_id' => 'nullable|integer|exists:users,id',
        ]);

        $nuevoAsignado = $data['asignado_a_user_id'] ?? null;

        if ($nuevoAsignado) {
            $tieneItemListo = $pedidoCompra->items()
                ->whereIn('estado_revision', ['Aprobado por Stock', 'Traslado Aprobado'])
                ->exists();

            if (!$tieneItemListo) {
                return response()->json([
                    'message' => 'Primero revisa el stock de este pedido: todavía no tiene productos listos para entregar.',
                ], 422);
            }
        }

        $pedidoCompra->update(['asignado_a_user_id' => $nuevoAsignado]);

        $acta = $nuevoAsignado
            ? app(ActaPedidoCompraService::class)->enviarEntregaConsolidada($pedidoCompra->fresh(), $request->user()?->name ?? 'Sistema')
            : null;

        return response()->json(array_merge(
            $pedidoCompra->fresh()->load(['items', 'asignadoA:id,name'])->toArray(),
            ['acta' => $acta]
        ));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'tipo_responsable'         => 'required|in:Empleado,Aliado',
            'responsable'              => 'required|string|max:150',
            'sede'                     => 'required|string|max:150',
            'clase'                    => 'required|string|max:150',
            'concepto'                 => 'required|string|max:150',
            'observacion'              => 'nullable|string|max:1000',
            'estado'                   => 'nullable|string|max:50',
            'estado_compra'            => 'nullable|string|max:50',
            'items'                    => 'required|array|min:1',
            'items.*.tipo_producto_id' => 'required|exists:tipos_producto,id',
            'items.*.cantidad'         => 'required|integer|min:1',
            'items.*.genero'           => 'nullable|string|max:20',
            'items.*.talla'            => 'nullable|string|max:50',
        ]);
        $this->validarTallas($data['items']);

        // Un aliado (o técnico de aliado) solo pide a nombre de su aliado.
        $user = $request->user();
        $aliado = PedidoCompra::aliadoDe($user);
        if ($aliado) {
            $data['tipo_responsable'] = 'Aliado';
            $data['responsable'] = $aliado->nombre;
        }
        $aliadoId = $aliado?->id ?? ($data['tipo_responsable'] === 'Aliado' ? $this->aliadoPorNombre($data['responsable']) : null);

        return DB::transaction(function () use ($data, $request, $aliadoId) {
            $pedido = PedidoCompra::create([
                'codigo'           => PedidoCompra::generarCodigo(),
                'fecha_registro'   => now()->toDateString(),
                'tipo_responsable' => $data['tipo_responsable'],
                'responsable'      => $data['responsable'],
                'empresa_id'       => $this->resolverEmpresaId($data['tipo_responsable'], $data['responsable']),
                'sede'             => $data['sede'],
                'clase'            => $data['clase'],
                'concepto'         => $data['concepto'],
                'observacion'      => $data['observacion'] ?? null,
                'estado'           => $data['estado'] ?? 'Pendiente Aprobación',
                'estado_compra'    => $data['estado_compra'] ?? null,
                'registra'         => $request->user()?->name ?? 'Sistema',
                'registrado_por_id' => $request->user()?->id,
                'aliado_id'        => $aliadoId,
            ]);

            $pedido->items()->createMany($this->resolverItems($data['items']));

            return response()->json($pedido->load('items'), 201);
        });
    }

    public function show(Request $request, PedidoCompra $pedidoCompra)
    {
        $this->soloLosSuyos($request, $pedidoCompra);
        return response()->json($pedidoCompra->load('items'));
    }

    /**
     * Todos los campos son opcionales aquí a propósito: la tabla de Pedidos usa
     * este mismo endpoint para actualizaciones parciales (ej. el checkbox "Enviar
     * a Compras" solo manda {estado, estado_compra}), sin tener que reenviar todo
     * el formulario ni los items cada vez.
     */
    public function update(Request $request, PedidoCompra $pedidoCompra)
    {
        $this->soloLosSuyos($request, $pedidoCompra);
        $data = $request->validate([
            'tipo_responsable'         => 'sometimes|required|in:Empleado,Aliado',
            'responsable'              => 'sometimes|required|string|max:150',
            'sede'                     => 'sometimes|required|string|max:150',
            'clase'                    => 'sometimes|required|string|max:150',
            'concepto'                 => 'sometimes|required|string|max:150',
            'observacion'              => 'sometimes|nullable|string|max:1000',
            'estado'                   => 'sometimes|nullable|string|max:50',
            'estado_compra'            => 'sometimes|nullable|string|max:50',
            'items'                    => 'sometimes|array|min:1',
            'items.*.tipo_producto_id' => 'required_with:items|exists:tipos_producto,id',
            'items.*.cantidad'         => 'required_with:items|integer|min:1',
            'items.*.genero'           => 'nullable|string|max:20',
            'items.*.talla'            => 'nullable|string|max:50',
        ]);
        if (array_key_exists('items', $data)) {
            $this->validarTallas($data['items']);
        }

        // El check "Enviar a Compras" solo se puede activar cuando la revisión de
        // stock ya concluyó, para al menos una prenda, que no hay existencias en
        // ninguna sede (mismo criterio que en Dotación).
        if (($data['estado'] ?? null) === 'Enviado a compras' && $pedidoCompra->estado !== 'Enviado a compras') {
            $tieneItemParaComprar = $pedidoCompra->items()
                ->where('estado_revision', 'Enviado a Compras')
                ->exists();

            if (!$tieneItemParaComprar) {
                return response()->json([
                    'message' => 'Primero confirma, revisando cada producto, que no hay stock en ninguna sede.',
                ], 422);
            }
        }

        // Si cambia el responsable (o su tipo), la empresa "dueña" del pedido se
        // vuelve a resolver — es un snapshot que sigue al responsable ACTUAL del
        // pedido, no algo que se edite directamente.
        if (array_key_exists('responsable', $data) || array_key_exists('tipo_responsable', $data)) {
            $data['empresa_id'] = $this->resolverEmpresaId(
                $data['tipo_responsable'] ?? $pedidoCompra->tipo_responsable,
                $data['responsable'] ?? $pedidoCompra->responsable,
            );
            // Un aliado no cambia a nombre de quién está su pedido.
            if (PedidoCompra::aliadoDe($request->user())) {
                unset($data['tipo_responsable'], $data['responsable'], $data['empresa_id']);
            } else {
                $tipo = $data['tipo_responsable'] ?? $pedidoCompra->tipo_responsable;
                $data['aliado_id'] = $tipo === 'Aliado' ? $this->aliadoPorNombre($data['responsable'] ?? $pedidoCompra->responsable) : null;
            }
        }

        return DB::transaction(function () use ($data, $pedidoCompra) {
            $pedidoCompra->update(collect($data)->except('items')->all());

            if (array_key_exists('items', $data)) {
                $pedidoCompra->items()->delete();
                $pedidoCompra->items()->createMany($this->resolverItems($data['items']));
            }

            return response()->json($pedidoCompra->fresh()->load('items'));
        });
    }

    public function destroy(Request $request, PedidoCompra $pedidoCompra)
    {
        $this->soloLosSuyos($request, $pedidoCompra);
        $pedidoCompra->delete();
        return response()->json(null, 204);
    }

    /**
     * Empresa "dueña" del pedido: la del EMPLEADO para quien se pide (resuelto por
     * nombre exacto contra `users`, mismo criterio que el resto del sistema para
     * encontrar al responsable). Los "Aliado" no son usuarios del ERP, así que quedan
     * sin empresa (null) — no hay de dónde resolverla.
     */
    /** Un aliado solo abre o modifica sus propios pedidos (los demás, como si no existieran). */
    private function soloLosSuyos(Request $request, PedidoCompra $pedido): void
    {
        abort_unless(PedidoCompra::visiblesPara($request->user())->whereKey($pedido->id)->exists(), 404);
    }

    private function aliadoPorNombre(string $nombre): ?int
    {
        return Aliado::whereRaw('UPPER(TRIM(nombre)) = ?', [mb_strtoupper(trim($nombre), 'UTF-8')])->value('id');
    }

    private function resolverEmpresaId(string $tipoResponsable, string $responsable): ?int
    {
        if ($tipoResponsable !== 'Empleado') {
            return null;
        }

        return User::where('name', $responsable)->value('empresa_id');
    }

    /**
     * El nombre de producto que se guarda en el item es un snapshot resuelto en el
     * servidor a partir del catálogo real (nunca se confía en texto libre del cliente).
     */
    private function resolverItems(array $items): array
    {
        $tipos = TipoProducto::whereIn('id', array_column($items, 'tipo_producto_id'))
            ->get(['id', 'nombre', 'categoria'])
            ->keyBy('id');

        return array_map(function ($item) use ($tipos) {
            $tipo = $tipos->get($item['tipo_producto_id']);
            $esDotacion = $tipo?->categoria === PedidoCompraItem::CATEGORIA_DOTACION;

            return [
                'tipo_producto_id' => $item['tipo_producto_id'],
                'producto'         => $tipo?->nombre ?? 'Producto',
                // Solo la dotación lleva género y talla.
                'genero'           => $esDotacion ? ($item['genero'] ?? null) : null,
                'talla'            => $esDotacion ? ($item['talla'] ?? null) : null,
                'cantidad'         => $item['cantidad'],
            ];
        }, $items);
    }

    /**
     * Un producto de Dotación se pide con género y una talla de ese género (ver
     * PedidoCompraItem::TALLAS_POR_GENERO). Los demás productos no llevan talla.
     */
    private function validarTallas(array $items): void
    {
        $dotacion = TipoProducto::whereIn('id', array_column($items, 'tipo_producto_id'))
            ->where('categoria', PedidoCompraItem::CATEGORIA_DOTACION)
            ->pluck('nombre', 'id');

        $errores = [];
        foreach ($items as $i => $item) {
            $nombre = $dotacion->get($item['tipo_producto_id']);
            if ($nombre === null) {
                continue;
            }
            $tallas = PedidoCompraItem::TALLAS_POR_GENERO[$item['genero'] ?? ''] ?? null;
            if ($tallas === null) {
                $errores["items.{$i}.genero"] = "{$nombre}: elige el género (Masculino, Femenino o N/A).";
            } elseif (!in_array($item['talla'] ?? null, $tallas, true)) {
                $errores["items.{$i}.talla"] = "{$nombre}: la talla debe ser una de " . implode(', ', $tallas) . '.';
            }
        }

        if ($errores) {
            throw \Illuminate\Validation\ValidationException::withMessages($errores);
        }
    }
}
