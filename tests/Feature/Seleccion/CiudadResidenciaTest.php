<?php

namespace Tests\Feature\Seleccion;

use App\Mail\AvalContratacionMail;
use App\Models\BaseIngreso;
use App\Models\Candidato;
use App\Models\Requisicion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Tests\Support\ErpFixtures;
use Tests\TestCase;

/**
 * La ciudad de residencia que registra el candidato y la ciudad donde labora (la que
 * Selección ajusta para el aval) son datos distintos: editar una no pisa la otra.
 */
class CiudadResidenciaTest extends TestCase
{
    use RefreshDatabase, ErpFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
    }

    private function ciudad(string $nombre): int
    {
        // ciudades.id no es autoincremental (viene de un catálogo fijo): se asigna a mano.
        $id = (int) DB::table('ciudades')->max('id') + 1;
        DB::table('ciudades')->insert(['id' => $id, 'nombre' => $nombre, 'created_at' => now(), 'updated_at' => now()]);

        return $id;
    }

    private function registrar(int $ciudadId): Candidato
    {
        $id = $this->postJson('/api/candidatos/registro', [
            'documento' => '9876543', 'nombres' => 'ana', 'apellidos' => 'gomez', 'edad' => 30, 'genero' => 'Femenino',
            'fecha_expedicion' => '2015-05-05', 'ciudad_id' => $ciudadId,
            'celular' => '3009876543', 'correo' => 'ana@test.co',
        ])->assertCreated()->json('id');

        return Candidato::find($id);
    }

    public function test_el_registro_publico_guarda_la_ciudad_como_residencia(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');

        $c = $this->registrar($dosquebradas);

        $this->assertSame($dosquebradas, (int) $c->ciudad_residencia_id);
        // Sin requisición, la ciudad donde labora arranca igual a la de residencia.
        $this->assertSame($dosquebradas, (int) $c->ciudad_id);
    }

    public function test_seleccion_cambia_la_ciudad_donde_labora_sin_tocar_la_residencia(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');
        $pereira = $this->ciudad('PEREIRA');
        $c = $this->registrar($dosquebradas);

        $this->actuarComo('admin');
        $this->putJson("/api/candidatos/{$c->id}", ['ciudad_id' => $pereira])->assertOk()
            ->assertJsonPath('ciudad.nombre', 'PEREIRA')
            ->assertJsonPath('ciudad_residencia.nombre', 'DOSQUEBRADAS');

        $c->refresh();
        $this->assertSame($pereira, (int) $c->ciudad_id);
        $this->assertSame($dosquebradas, (int) $c->ciudad_residencia_id);
    }

    public function test_base_de_ingresos_y_el_formulario_de_nuevos_ingresos_usan_la_residencia(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');
        $pereira = $this->ciudad('PEREIRA');
        $c = $this->registrar($dosquebradas);
        $c->update(['ciudad_id' => $pereira, 'pruebas' => true, 'aval' => true]);

        $this->actuarComo('th');
        $this->postJson('/api/base-ingresos/sync')->assertOk();

        $ingreso = BaseIngreso::where('candidato_id', $c->id)->firstOrFail();
        $this->assertSame('PEREIRA', $ingreso->ciudad);
        $this->assertSame('DOSQUEBRADAS', $ingreso->ciudad_residencia);

        $token = urlencode(Crypt::encryptString('9876543'));
        $this->getJson('/api/registro-nuevos-ingresos/prefill?token=' . $token)->assertOk()
            ->assertJsonPath('ciudad', 'DOSQUEBRADAS');
    }

    private function requisicion(?int $ciudadId, array $extra = []): Requisicion
    {
        return Requisicion::create($extra + [
            'nro_identificacion_proceso' => $this->unico('PROC'), 'nro_identificacion' => $this->unico('REQ'),
            'fecha_solicitud' => '2026-12-01', 'requeridas' => 1, 'estado' => 'Abierta', 'ciudad_id' => $ciudadId,
        ]);
    }

    public function test_al_mover_a_otra_requisicion_la_ciudad_donde_labora_sigue_a_la_nueva(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');
        $pereira = $this->ciudad('PEREIRA');
        $cali = $this->ciudad('CALI');
        $c = $this->registrar($dosquebradas);
        $c->update(['requisicion_id' => $this->requisicion($pereira)->id, 'ciudad_id' => $pereira]);

        $this->actuarComo('admin');
        $this->putJson("/api/candidatos/{$c->id}", ['requisicion_id' => $this->requisicion($cali)->id])->assertOk()
            ->assertJsonPath('ciudad.nombre', 'CALI')
            ->assertJsonPath('ciudad_residencia.nombre', 'DOSQUEBRADAS');
    }

    public function test_al_mover_de_requisicion_se_respeta_la_ciudad_cambiada_a_mano(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');
        $pereira = $this->ciudad('PEREIRA');
        $cali = $this->ciudad('CALI');
        $manizales = $this->ciudad('MANIZALES');
        $c = $this->registrar($dosquebradas);
        // Selección la puso a mano en Manizales, distinta a la de la requisición (Pereira).
        $c->update(['requisicion_id' => $this->requisicion($pereira)->id, 'ciudad_id' => $manizales]);

        $this->actuarComo('admin');
        $this->putJson("/api/candidatos/{$c->id}", ['requisicion_id' => $this->requisicion($cali)->id])->assertOk()
            ->assertJsonPath('ciudad.nombre', 'MANIZALES');

        // Si en la misma edición se indica la ciudad, manda la indicada.
        $this->putJson("/api/candidatos/{$c->id}", [
            'requisicion_id' => $this->requisicion($pereira)->id, 'ciudad_id' => $cali,
        ])->assertOk()->assertJsonPath('ciudad.nombre', 'CALI');
    }

    public function test_el_correo_del_aval_dice_donde_labora_y_donde_reside(): void
    {
        $dosquebradas = $this->ciudad('DOSQUEBRADAS');
        $pereira = $this->ciudad('PEREIRA');
        $c = $this->registrar($dosquebradas);
        $c->update(['requisicion_id' => $this->requisicion($pereira)->id, 'ciudad_id' => $pereira]);

        $mail = new AvalContratacionMail($c->fresh()->load(['requisicion.ciudad', 'ciudad', 'ciudadResidencia']), null);
        $html = $mail->render();

        $this->assertStringContainsString('PEREIRA', $mail->envelope()->subject);
        $this->assertStringNotContainsString('DOSQUEBRADAS', $mail->envelope()->subject);
        $this->assertStringContainsString('gestión de esta contratación para laborar en PEREIRA.', $html);
        $this->assertStringContainsString('<th>CIUDAD DONDE LABORA</th>', $html);
        $this->assertStringContainsString('<td>PEREIRA</td>', $html);
        $this->assertStringContainsString('<td>DOSQUEBRADAS</td>', $html);
    }

    public function test_el_correo_del_aval_sin_ciudad_del_candidato_usa_la_de_operacion(): void
    {
        $pereira = $this->ciudad('PEREIRA');
        $c = $this->registrar($this->ciudad('DOSQUEBRADAS'));
        $c->update([
            'requisicion_id' => $this->requisicion($pereira)->id, 'ciudad_id' => null,
            'fecha_programacion_ingreso' => '2026-12-20',
        ]);

        $html = (new AvalContratacionMail($c->fresh()->load(['requisicion.ciudad', 'ciudad', 'ciudadResidencia']), null))->render();

        $this->assertStringContainsString(
            'gestión de esta contratación para laborar en PEREIRA, con fecha tentativa de ingreso 20/12/2026.',
            $html,
        );

        // Sin ciudad ni fecha, el saludo cierra limpio (sin un punto suelto).
        $c->requisicion->update(['ciudad_id' => null]);
        $c->update(['fecha_programacion_ingreso' => null]);
        $html = (new AvalContratacionMail($c->fresh()->load(['requisicion.ciudad', 'ciudad', 'ciudadResidencia']), null))->render();
        $this->assertStringContainsString('gestión de esta contratación.', $html);
    }

    public function test_la_lista_de_candidatos_trae_la_regional_de_la_requisicion(): void
    {
        $regional = DB::table('regionales')->first();
        $c = $this->registrar($this->ciudad('DOSQUEBRADAS'));
        $c->update(['requisicion_id' => $this->requisicion(null, ['regional_id' => $regional->id])->id]);

        $this->actuarComo('admin');
        $this->getJson('/api/candidatos')->assertOk()
            ->assertJsonPath('0.requisicion.regional.nombre', $regional->nombre);
    }
}
