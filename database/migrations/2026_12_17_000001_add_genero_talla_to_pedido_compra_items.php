<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Los productos de categoría Dotación se piden con género y talla (camisa de mujer 10 (M),
 * de hombre M, carnet N/A). Los demás productos y los pedidos de antes quedan en null.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pedido_compra_items', function (Blueprint $table) {
            $table->string('genero', 20)->nullable()->after('producto');
            $table->string('talla', 50)->nullable()->after('genero');
        });
    }

    public function down(): void
    {
        Schema::table('pedido_compra_items', function (Blueprint $table) {
            $table->dropColumn(['genero', 'talla']);
        });
    }
};
