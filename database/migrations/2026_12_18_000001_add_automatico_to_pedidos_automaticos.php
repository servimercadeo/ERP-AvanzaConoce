<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Marca propia de los pedidos que genera DotacionAutoPedidoService. Antes se reconocían porque
 * sus notas empezaban con "Generado automáticamente": si alguien editaba las notas, el pedido
 * pasaba a tratarse como manual y ya no se rehacía al cambiar el proyecto del contrato. Los
 * pedidos que ya existen toman la marca por esas notas.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('pedidos_automaticos', 'automatico')) {
            Schema::table('pedidos_automaticos', function (Blueprint $table) {
                $table->boolean('automatico')->default(false)->after('contrato_id');
            });
        }

        DB::table('pedidos_automaticos')
            ->where('notas', 'like', 'Generado automáticamente%')
            ->update(['automatico' => true]);
    }

    public function down(): void
    {
        if (Schema::hasColumn('pedidos_automaticos', 'automatico')) {
            Schema::table('pedidos_automaticos', function (Blueprint $table) {
                $table->dropColumn('automatico');
            });
        }
    }
};
