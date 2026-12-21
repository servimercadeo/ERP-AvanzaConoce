<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\ActaEntregaDotacionMail;
use App\Models\PedidoAutomatico;
use App\Models\PedidoGlobal;
use App\Models\Regional;
use App\Models\User;
use App\Services\ActaEntregaDotacionService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use InvalidArgumentException;

class PedidoGlobalController extends Controller
{
    public function index()
    {
        $globales = PedidoGlobal::with([
            'regional',
            'pedidosAutomaticos.empleado',
            'pedidosAutomaticos.contrato',
            'pedidosAutomaticos.items.inventario',
        ])
        ->orderBy('id', 'desc')
        ->get();

        $this->resolverFotografias($globales);

        return response()->json($globales);
    }

    public function update(Request $request, PedidoGlobal $pedidoGlobal)
    {
        $data = $request->validate([
            'fecha'              => 'nullable|date',
            'notas'              => 'nullable|string',
            'confirmado'         => 'nullable|boolean',
            'entrega_confirmada' => 'nullable|boolean',
        ]);

        if (($data['entrega_confirmada'] ?? false) && !$pedidoGlobal->entrega_confirmada) {
            if (!$pedidoGlobal->confirmado && !($data['confirmado'] ?? false)) {
                return response()->json([
                    'message' => 'Primero debes confirmar el pedido antes de confirmar la entrega.',
                ], 422);
            }

            // La entrega es de todo el pedido global: solo cuando ya se tienen todas las prendas.
            $pendientes = $pedidoGlobal->pedidosAutomaticos()
                ->whereNotIn('estado', ['Devolución', 'Devolución usada', 'Cancelado'])
                ->where(fn ($q) => $q
                    ->where('estado', PedidoAutomatico::ENVIAR_A_COMPRAS)
                    ->orWhereNotNull('prendas_sin_definir')
                    ->orWhereHas('items', fn ($i) => $i->where('cantidad_por_comprar', '>', 0)))
                ->orderBy('codigo')
                ->pluck('codigo');
            if ($pendientes->isNotEmpty()) {
                return response()->json([
                    'message' => 'No se puede confirmar la entrega: faltan prendas por comprar, están en Compras o falta el género o la talla del empleado en los pedidos '
                        . $pendientes->implode(', ') . '. Cuando estén todas las prendas ya se podrá confirmar.',
                ], 422);
            }
        }

        $seAcabaDeConfirmarEntrega = ($data['entrega_confirmada'] ?? false) && !$pedidoGlobal->entrega_confirmada;

        if (array_key_exists('confirmado', $data) && $data['confirmado'] !== $pedidoGlobal->confirmado) {
            $data['confirmado_at'] = $data['confirmado'] ? now() : null;
        }

        if (array_key_exists('entrega_confirmada', $data) && $data['entrega_confirmada'] !== $pedidoGlobal->entrega_confirmada) {
            $data['entrega_confirmada_at'] = $data['entrega_confirmada'] ? now() : null;
        }

        $pedidoGlobal->update($data);

        $fresh = collect([$pedidoGlobal->fresh()->load([
            'regional',
            'pedidosAutomaticos.empleado.empresa',
            'pedidosAutomaticos.contrato',
            'pedidosAutomaticos.items.inventario',
        ])]);
        $this->resolverFotografias($fresh);

        $actasEntrega = null;
        if ($seAcabaDeConfirmarEntrega) {
            $actasEntrega = $this->enviarActasEntrega($fresh->first(), $request->user()?->name ?: 'Sistema');
        }

        $respuesta = $fresh->first()->toArray();
        if ($actasEntrega !== null) {
            $respuesta['actas_entrega'] = $actasEntrega;
        }

        return response()->json($respuesta);
    }

    /**
     * Al confirmar la ENTREGA de un pedido global (no al confirmar el pedido), envía por
     * correo a cada empleado incluido su acta de entrega de dotación en PDF (una por pedido
     * automático, con solo sus propias prendas). Un fallo puntual (correo inválido, SMTP
     * caído) no debe impedir que la entrega quede confirmada, pero sí debe quedar visible
     * para quien confirmó: antes esto solo se logueaba en storage/logs/laravel.log, invisible
     * para cualquiera sin acceso al servidor, así que ahora se devuelve un resumen
     * (enviadas/omitidas/fallidas con motivo) para que el frontend lo muestre.
     */
    private function enviarActasEntrega(PedidoGlobal $global, string $creadoPor): array
    {
        $service = app(ActaEntregaDotacionService::class);
        $resumen = ['enviadas' => [], 'omitidas' => [], 'fallidas' => []];

        foreach ($global->pedidosAutomaticos as $pedido) {
            // Sin nada que entregar (todo está por comprar) no hay acta que enviar.
            if (!$pedido->codigo || $pedido->items->every(fn ($it) => $it->cantidadEnStock() === 0)) {
                continue;
            }

            $empleado = $pedido->empleado;
            $nombreEmpleado = $empleado
                ? trim("{$empleado->nombres} {$empleado->apellidos}") ?: $empleado->name
                : '—';
            $correo = $empleado?->resolverEmailReal();

            if (!$empleado || !$correo) {
                $motivo = "El empleado del pedido {$pedido->codigo} no tiene correo real registrado.";
                Log::warning("Acta de dotación no enviada: {$motivo}");
                $resumen['omitidas'][] = ['codigo' => $pedido->codigo, 'empleado' => $nombreEmpleado, 'motivo' => 'Sin correo real registrado'];
                continue;
            }

            try {
                $pdf = $service->generar($pedido, $creadoPor);
                Mail::to($correo)->send(new ActaEntregaDotacionMail(
                    $nombreEmpleado,
                    $pedido->codigo,
                    $service->resolverEmpresa($pedido),
                    $pdf,
                ));
                $resumen['enviadas'][] = ['codigo' => $pedido->codigo, 'empleado' => $nombreEmpleado, 'correo' => $correo];
            } catch (\Throwable $e) {
                Log::error("No se pudo enviar el acta de dotación del pedido {$pedido->codigo}: " . $e->getMessage());
                $resumen['fallidas'][] = ['codigo' => $pedido->codigo, 'empleado' => $nombreEmpleado, 'motivo' => $e->getMessage()];
            }
        }

        return $resumen;
    }
    // El correo "real" (con el workaround del placeholder {cedula}@avanzaconoce.com)
    // ahora vive en User::resolverEmailReal() — lo usan tanto este controlador como el
    // de Pedidos de oficina (RevisionStockPedidoCompraController), así la regla de
    // negocio queda en un solo sitio.

    public function destroy(PedidoGlobal $pedidoGlobal)
    {
        try {
            DB::transaction(function () use ($pedidoGlobal) {
                // Revertir los pedidos automáticos a Activo y desligarlos del global. Con
                // cambiarEstado: uno que se devolvió volvió al stock y debe descontarse de nuevo.
                foreach (PedidoAutomatico::where('pedido_global_id', $pedidoGlobal->id)->lockForUpdate()->get() as $pedido) {
                    $pedido->cambiarEstado('Activo');
                    $pedido->update(['pedido_global_id' => null]);
                }

                $pedidoGlobal->delete();
            });
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(null, 204);
    }

    /**
     * Agrupa en un pedido global los pedidos automáticos En proceso de un proyecto.
     * Sin regional toma todas las regionales del proyecto (el global queda sin regional
     * si los pedidos son de varias). Con `pedido_ids` solo agrupa los escogidos: los que
     * tienen alguna novedad se dejan por fuera y siguen En proceso.
     */
    public function store(Request $request)
    {
        $data = $request->validate([
            'notas'        => 'nullable|string',
            'proyecto'     => 'required|string',
            'regional_id'  => 'nullable|exists:regionales,id',
            'pedido_ids'   => 'nullable|array|min:1',
            'pedido_ids.*' => 'integer',
        ]);

        $regionalId = $data['regional_id'] ?? null;

        return DB::transaction(function () use ($data, $regionalId) {
            $query = PedidoAutomatico::where('estado', 'Activo')
                ->whereNull('pedido_global_id')
                ->whereNotNull('codigo')
                ->whereHas('contrato', function ($q) use ($data, $regionalId) {
                    $q->where('cliente_proyecto', $data['proyecto'])
                      ->when($regionalId, fn ($w) => $w->where('regional_id', $regionalId));
                });

            if (!empty($data['pedido_ids'])) {
                $query->whereIn('id', $data['pedido_ids']);
            }

            $pedidos = $query->with('contrato:id,regional_id')->lockForUpdate()->get();

            if (!empty($data['pedido_ids'])) {
                $invalidos = array_diff(array_unique($data['pedido_ids']), $pedidos->pluck('id')->all());
                if ($invalidos) {
                    return response()->json([
                        'message' => 'Algunos pedidos escogidos ya no están en proceso, ya están en otro pedido global o no son del proyecto ' . $data['proyecto'] . '. Recarga la lista e inténtalo de nuevo.',
                    ], 422);
                }
            }

            if ($pedidos->isEmpty()) {
                $donde = $regionalId ? ' en la regional ' . Regional::find($regionalId)->nombre : '';
                return response()->json([
                    'message' => 'No hay pedidos en proceso para el proyecto seleccionado' . $donde . '.',
                ], 422);
            }

            // Una sola regional → se guarda; varias → el global queda sin regional ("Varias").
            $regionales = $pedidos->pluck('contrato.regional_id')->unique()->values();
            $regionalGlobal = $regionalId ?? ($regionales->count() === 1 ? $regionales->first() : null);

            $global = PedidoGlobal::create([
                'codigo'           => PedidoGlobal::generarCodigo(),
                'fecha'            => now()->toDateString(),
                'total_pedidos'    => $pedidos->count(),
                'notas'            => $data['notas'] ?? null,
                'cliente_proyecto' => $data['proyecto'],
                'regional_id'      => $regionalGlobal,
            ]);

            PedidoAutomatico::whereIn('id', $pedidos->pluck('id'))
                ->update([
                    'pedido_global_id' => $global->id,
                    'estado'           => 'Completado',
                ]);

            return response()->json([
                'global' => $global,
                'total'  => $pedidos->count(),
            ], 201);
        });
    }

    public function import(Request $request)
    {
        $data = $request->validate([
            'fecha'                                      => 'nullable|date',
            'notas'                                       => 'nullable|string',
            'proyecto'                                    => 'required|string',
            'regional_id'                                 => 'required|exists:regionales,id',
            'pedidos'                                      => 'required|array|min:1',
            'pedidos.*.codigo'                             => 'nullable|string|max:10',
            'pedidos.*.empleado_id'                        => 'required|exists:users,id',
            'pedidos.*.contrato_id'                        => 'nullable|exists:contratos,id',
            'pedidos.*.fecha_pedido'                       => 'nullable|date',
            'pedidos.*.notas'                              => 'nullable|string',
            'pedidos.*.items'                              => 'required|array|min:1',
            'pedidos.*.items.*.inventario_dotacion_id'     => 'required|exists:inventario_dotacion,id',
            'pedidos.*.items.*.cantidad'                   => 'required|integer|min:1',
        ]);

        try {
            return $this->importarGlobal($data);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    private function importarGlobal(array $data)
    {
        return DB::transaction(function () use ($data) {
            $global = PedidoGlobal::create([
                'codigo'           => PedidoGlobal::generarCodigo(),
                'fecha'            => $data['fecha'] ?? now()->toDateString(),
                'cliente_proyecto' => $data['proyecto'],
                'regional_id'      => $data['regional_id'],
                'notas'            => $data['notas'] ?? null,
                'total_pedidos'    => count($data['pedidos']),
            ]);

            foreach ($data['pedidos'] as $p) {
                $existente = !empty($p['codigo'])
                    ? PedidoAutomatico::where('codigo', $p['codigo'])->lockForUpdate()->first()
                    : null;

                if ($existente) {
                    if ($existente->pedido_global_id) {
                        throw new InvalidArgumentException(
                            "El pedido #{$existente->codigo} ya pertenece a otro pedido global."
                        );
                    }
                    if ($existente->estado !== 'Activo') {
                        throw new InvalidArgumentException(
                            "El pedido #{$existente->codigo} está en estado \"{$existente->estado}\" y no se puede incluir en un pedido global."
                        );
                    }
                    // Ya existe y su inventario ya fue descontado al crearlo: solo se vincula al global.
                    $existente->update([
                        'pedido_global_id' => $global->id,
                        'estado'           => 'Completado',
                    ]);
                    continue;
                }

                // Igual que un pedido individual: ligado al contrato del empleado y solo con
                // dotación de su proyecto.
                $contrato = PedidoAutomatico::contratoDelEmpleado((int) $p['empleado_id'], !empty($p['contrato_id']) ? (int) $p['contrato_id'] : null);
                if (!$contrato) {
                    throw new InvalidArgumentException("El empleado {$p['empleado_id']} no tiene contrato: no se le puede crear un pedido de dotación.");
                }
                if ($msg = PedidoAutomatico::prendasDeOtroProyecto($contrato, $p['items'])) {
                    throw new InvalidArgumentException($msg);
                }

                $pedido = PedidoAutomatico::create([
                    'codigo'           => !empty($p['codigo']) ? $p['codigo'] : PedidoAutomatico::generarCodigo(),
                    'empleado_id'      => $p['empleado_id'],
                    'contrato_id'      => $contrato->id,
                    // La sede de la que salen sus prendas (la de la primera).
                    'sede_id'          => \App\Models\InventarioDotacion::whereKey($p['items'][0]['inventario_dotacion_id'] ?? null)->value('sede_id'),
                    'estado'           => 'Completado',
                    'fecha_pedido'     => $p['fecha_pedido'] ?? now()->toDateString(),
                    'notas'            => $p['notas'] ?? null,
                    'pedido_global_id' => $global->id,
                ]);

                $pedido->asignarItems($p['items']);
            }

            $fresh = collect([$global->fresh()->load([
                'regional',
                'pedidosAutomaticos.empleado',
                'pedidosAutomaticos.contrato',
                'pedidosAutomaticos.items.inventario',
            ])]);
            $this->resolverFotografias($fresh);

            return response()->json($fresh->first(), 201);
        });
    }

    private function resolverFotografias($globales): void
    {
        // Primero respuestas_ingresos (fuente actual), luego candidatos (fuente antigua).
        \App\Models\User::completarFotografias(
            collect($globales)->flatMap(fn ($global) => $global->pedidosAutomaticos->pluck('empleado'))
        );
    }
}
