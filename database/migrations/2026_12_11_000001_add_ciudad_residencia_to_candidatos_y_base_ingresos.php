<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * La "Ciudad" del candidato era un solo campo: el candidato registraba ahí su ciudad de
 * residencia y Selección la cambiaba por la ciudad donde va a trabajar para el aval, con lo
 * que Contratación perdía la residencia. Desde aquí son dos datos:
 *  - candidatos.ciudad_residencia_id: la que escribe el candidato en el registro público.
 *  - candidatos.ciudad_id: la ciudad donde labora (la que edita Selección y va en el aval).
 * base_ingresos guarda también la residencia, para llenar el formulario de Nuevos Ingresos.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('candidatos', function (Blueprint $table) {
            $table->foreignId('ciudad_residencia_id')->nullable()->after('ciudad_id')
                ->constrained('ciudades')->nullOnDelete();
        });

        Schema::table('base_ingresos', function (Blueprint $table) {
            $table->string('ciudad_residencia', 150)->nullable()->after('ciudad');
        });

        $this->rellenarCandidatos();
        $this->rellenarBaseIngresos();
    }

    /**
     * Residencia de los candidatos existentes. La mejor fuente es el formulario de Nuevos
     * Ingresos (lo escribió la persona); si no lo llenó, el ciudad_id actual, que puede ya
     * ser la ciudad laboral: la Auditoría no guarda el valor anterior para recuperarlo.
     */
    private function rellenarCandidatos(): void
    {
        $ciudadesPorNombre = DB::table('ciudades')->get(['id', 'nombre'])
            ->mapWithKeys(fn ($c) => [mb_strtoupper(trim($c->nombre), 'UTF-8') => $c->id]);

        $respuestaPorCedula = DB::table('respuestas_ingresos')
            ->orderBy('id')->get(['documento', 'ciudad'])
            ->filter(fn ($r) => trim((string) $r->ciudad) !== '')
            ->mapWithKeys(fn ($r) => [trim($r->documento) => mb_strtoupper(trim($r->ciudad), 'UTF-8')]);

        DB::table('candidatos')->whereNull('ciudad_residencia_id')->orderBy('id')
            ->select('id', 'identificacion', 'ciudad_id')
            ->chunkById(500, function ($candidatos) use ($ciudadesPorNombre, $respuestaPorCedula) {
                foreach ($candidatos as $c) {
                    $nombre = $respuestaPorCedula->get(trim((string) $c->identificacion));
                    $id = ($nombre ? $ciudadesPorNombre->get($nombre) : null) ?? $c->ciudad_id;
                    if ($id) {
                        DB::table('candidatos')->where('id', $c->id)->update(['ciudad_residencia_id' => $id]);
                    }
                }
            });
    }

    /** Igual para base_ingresos: formulario de Nuevos Ingresos, si no, la del candidato. */
    private function rellenarBaseIngresos(): void
    {
        $respuestaPorCedula = DB::table('respuestas_ingresos')
            ->orderBy('id')->get(['documento', 'ciudad'])
            ->filter(fn ($r) => trim((string) $r->ciudad) !== '')
            ->mapWithKeys(fn ($r) => [trim($r->documento) => trim($r->ciudad)]);

        $residenciaCandidato = DB::table('candidatos')
            ->join('ciudades', 'candidatos.ciudad_residencia_id', '=', 'ciudades.id')
            ->pluck('ciudades.nombre', 'candidatos.id');

        DB::table('base_ingresos')->whereNull('ciudad_residencia')->orderBy('id')
            ->select('id', 'candidato_id', 'documento_identificacion')
            ->chunkById(500, function ($ingresos) use ($respuestaPorCedula, $residenciaCandidato) {
                foreach ($ingresos as $i) {
                    $ciudad = $respuestaPorCedula->get(trim((string) $i->documento_identificacion))
                        ?? ($i->candidato_id ? $residenciaCandidato->get($i->candidato_id) : null);
                    if ($ciudad) {
                        DB::table('base_ingresos')->where('id', $i->id)->update(['ciudad_residencia' => $ciudad]);
                    }
                }
            });
    }

    public function down(): void
    {
        Schema::table('base_ingresos', function (Blueprint $table) {
            $table->dropColumn('ciudad_residencia');
        });

        Schema::table('candidatos', function (Blueprint $table) {
            $table->dropForeign(['ciudad_residencia_id']);
            $table->dropColumn('ciudad_residencia_id');
        });
    }
};
