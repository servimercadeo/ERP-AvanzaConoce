<?php

use App\Http\Controllers\Api\AppSettingController;
use App\Http\Controllers\Api\BaseIngresoController;
use App\Mail\AlertaIngresoMail;
use App\Mail\CargaDocumentosMail;
use App\Mail\DocumentosCompletadosMail;
use App\Models\BaseIngreso;
use App\Models\PermisoDenegado;
use App\Models\RespuestaIngreso;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use App\Http\Controllers\Api\CandidatoController;
use App\Http\Controllers\Api\CandidatoDocumentoController;
use App\Http\Controllers\Api\ContratoController;
use App\Http\Controllers\Api\EmpleadoController;
use App\Http\Controllers\Api\CronogramaDotacionController;
use App\Http\Controllers\Api\PedidoAutomaticoController;
use App\Http\Controllers\Api\PedidoGlobalController;
use App\Http\Controllers\Api\EmpresaController;
use App\Http\Controllers\Api\InventarioDotacionController;
use App\Http\Controllers\Api\RequisicionController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\UserPreferenceController;
use App\Http\Controllers\SsoController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;

// ── Público ──────────────────────────────────────────────────────────────────
Route::get('/health', function () {
    return response()->json(['status' => 'ok', 'app' => config('app.name')]);
});

// Catálogos para el formulario público de registro de candidatos
Route::get('/registro/catalogos', function (Request $request) {
    $negocio = null;
    $estado  = null;

    if ($request->get('token')) {
        $req = DB::table('requisiciones')
            ->leftJoin('proyectos', 'requisiciones.proyecto_id', '=', 'proyectos.id')
            ->where('requisiciones.registro_token', $request->get('token'))
            ->select('proyectos.nombre as proyecto_nombre', 'requisiciones.estado')
            ->first();
        if ($req) {
            $negocio = $req->proyecto_nombre;
            $estado  = $req->estado;
        }
    }

    // Listas de nombres en una sola consulta (ver ListasDeNombres): es el formulario público.
    $nombres = \App\Support\ListasDeNombres::traer([
        'proyectos'        => ['tabla' => 'proyectos', 'filtro' => fn ($q) => $q->where('activo', true)],
        'eps'              => ['tabla' => 'eps'],
        'fondos_pensiones' => ['tabla' => 'fondos_pensiones'],
        'fondos_cesantias' => ['tabla' => 'fondos_cesantias'],
        'estados_civil'    => ['tabla' => 'estados_civil'],
        'tipos_rh'         => ['tabla' => 'tipos_rh'],
    ]);

    return response()->json([
        'ciudades'        => DB::table('ciudades')->select('id', 'nombre')->orderBy('nombre')->get(),
        'proyectos'       => $nombres['proyectos'],
        'eps'             => $nombres['eps'],
        'fondos_pensiones'=> $nombres['fondos_pensiones'],
        'fondos_cesantias'=> $nombres['fondos_cesantias'],
        'estados_civil'   => $nombres['estados_civil'],
        'tipos_rh'        => $nombres['tipos_rh'],
        'negocio'         => $negocio,
        'estado'          => $estado,
        // Empresa de la requisición: la que se muestra en el formulario (S&M o Servimercadeo).
        'empresa'         => \App\Services\EmpresaDelProceso::deToken($request->get('token')),
    ]);
});

// Valida cédula y correo del formulario de registro en el mismo paso en que se escriben
// (sin esperar al envío final). Mismas reglas que /candidatos/registro.
Route::post('/registro/validar-identidad', function (Request $request) {
    $data = $request->validate([
        'documento' => 'nullable|string|max:30',
        'correo'    => 'nullable|string|max:160',
        'celular'   => 'nullable|string|max:30',
    ]);

    return response()->json(['errors' => array_filter([
        'documento' => \App\Services\IdentidadUnica::cedulaDeOtroCandidato($data['documento'] ?? null)
            ?? \App\Services\IdentidadUnica::cedulaDeEmpleadoActivo($data['documento'] ?? null),
        'correo'    => \App\Services\IdentidadUnica::correoDeOtraPersona($data['correo'] ?? null, $data['documento'] ?? null),
        'celular'   => \App\Services\IdentidadUnica::telefonoDeOtraPersona($data['celular'] ?? null, $data['documento'] ?? null),
    ])]);
})->middleware('throttle:30,1');

// Registro público de candidatos desde el formulario externo
Route::post('/candidatos/registro', function (Request $request) {
    $data = $request->validate([
        'documento'        => 'required|string|max:30',
        'nombres'          => 'required|string|max:120',
        'apellidos'        => 'required|string|max:120',
        'edad'             => 'required|integer|min:14|max:80',
        'genero'           => 'nullable|string|max:30',
        'fecha_expedicion' => 'required|date',
        'lugar_expedicion' => 'nullable|string|max:150',
        'ciudad_id'        => 'required|exists:ciudades,id',
        'celular'          => 'required|string|max:15',
        'correo'           => 'required|email|max:160',
        'negocio'          => 'nullable|string|max:120',
        'token'            => 'nullable|string|max:40',
    ]);

    // Cada persona se registra una sola vez, con su propio correo y celular, y sin ser ya un
    // empleado activo.
    if ($msg = \App\Services\IdentidadUnica::cedulaDeOtroCandidato($data['documento'])
        ?? \App\Services\IdentidadUnica::cedulaDeEmpleadoActivo($data['documento'])) {
        throw \Illuminate\Validation\ValidationException::withMessages(['documento' => $msg]);
    }
    if ($msg = \App\Services\IdentidadUnica::correoDeOtraPersona($data['correo'], $data['documento'])) {
        throw \Illuminate\Validation\ValidationException::withMessages(['correo' => $msg]);
    }
    if ($msg = \App\Services\IdentidadUnica::telefonoDeOtraPersona($data['celular'], $data['documento'])) {
        throw \Illuminate\Validation\ValidationException::withMessages(['celular' => $msg]);
    }

    $requisicionId = null;
    $sedeRequisicion = null;
    $fechaIngresoRequisicion = null;
    $ciudadRequisicion = null;
    if (!empty($data['token'])) {
        $req = DB::table('requisiciones')
            ->leftJoin('sedes', 'requisiciones.sede_id', '=', 'sedes.id')
            ->where('requisiciones.registro_token', $data['token'])
            ->select('requisiciones.id', 'requisiciones.estado', 'requisiciones.fecha_ingreso', 'requisiciones.ciudad_id', 'sedes.nombre as sede')
            ->first();
        if ($req) {
            if (in_array($req->estado, ['Completada', 'Cancelada'])) {
                return response()->json(['message' => 'Esta requisición ya no está disponible.'], 409);
            }
            $requisicionId = $req->id;
            // Lugar de trabajo y fecha de ingreso del candidato: los de la requisición.
            $sedeRequisicion = $req->sede;
            $fechaIngresoRequisicion = $req->fecha_ingreso;
            $ciudadRequisicion = $req->ciudad_id;
        }
    }

    $candidato = DB::table('candidatos')->insertGetId([
        'requisicion_id'   => $requisicionId,
        'lugar_trabajo'    => $sedeRequisicion,
        'fecha_programacion_ingreso' => $fechaIngresoRequisicion,
        'nombres'          => strtoupper(trim($data['nombres'] . ' ' . $data['apellidos'])),
        'tipo_documento'   => 'Cédula de Ciudadanía',
        'identificacion'   => $data['documento'],
        'fecha_expedicion' => $data['fecha_expedicion'],
        'lugar_expedicion' => isset($data['lugar_expedicion']) ? mb_strtoupper(trim($data['lugar_expedicion']), 'UTF-8') : null,
        'edad'             => $data['edad'],
        'genero'           => $data['genero'] ?? null,
        // La ciudad que elige el candidato es la de residencia y no se vuelve a tocar. La
        // ciudad donde labora arranca con la de la requisición (o, sin ella, la misma de
        // residencia) y es la que Selección ajusta para el aval.
        'ciudad_residencia_id' => $data['ciudad_id'],
        'ciudad_id'        => $ciudadRequisicion ?? $data['ciudad_id'],
        'celular'          => $data['celular'],
        'correo'           => \App\Services\IdentidadUnica::normalizarCorreo($data['correo']),
        'negocio'          => $data['negocio'] ?? null,
        'fuente'           => 'Fase Inicial',
        'fuente_especifica'=> 'Pendiente de Aval',
        'estado'           => 'Entrevista',
        'fecha_postulacion'=> now()->toDateString(),
        'pruebas'          => false,
        'aval'             => false,
        'created_at'       => now(),
        'updated_at'       => now(),
    ]);

    return response()->json(['id' => $candidato], 201);
});

// Configuración global (tema de color) — lectura pública
Route::get('/settings', [AppSettingController::class, 'index']);

Route::get('/empresas', [EmpresaController::class, 'index']);

Route::get('/catalogos', function () {
    $sedesPorCiudad = DB::table('sedes')
        ->join('ciudades', 'sedes.id_ciudad', '=', 'ciudades.id')
        ->select('ciudades.nombre as ciudad', 'sedes.nombre as sede')
        ->orderBy('ciudades.nombre')
        ->get()
        ->groupBy('ciudad')
        ->map(fn($g) => $g->pluck('sede')->values()->toArray())
        ->toArray();

    $ciudades = array_keys($sedesPorCiudad);

    $merge = fn($base, $extra) => $base->merge($extra)->filter(fn($v) => $v && $v !== '')->unique()->sort()->values();

    // Las listas de nombres en una sola consulta (ver ListasDeNombres). area_empresa no
    // lleva DISTINCT, como antes.
    $hayAreas = \Illuminate\Support\Facades\Schema::hasTable('area_empresa');
    $listas = collect(['cargos' => 'cargos', 'eps' => 'eps', 'arls' => 'arls', 'cajas' => 'cajas_compensacion',
        'pensiones' => 'fondos_pensiones', 'cesantias' => 'fondos_cesantias', 'bancos' => 'bancos',
        'tipos_rh' => 'tipos_rh', 'sedes' => 'sedes', 'anexos_auxilios' => 'anexos_auxilios'])->map(fn ($tabla) => ['tabla' => $tabla, 'distinct' => true])->all();
    if ($hayAreas) {
        $listas['areas_empresa'] = ['tabla' => 'area_empresa'];
    }
    $nombres = \App\Support\ListasDeNombres::traer($listas);
    // Tipos de funcionario/vinculación: distintos exactos (como el unique() de PHP) en una
    // sola consulta; el filtro y el orden finales siguen en PHP ($merge), como antes.
    $tipos = DB::table('users')->selectRaw("? as k, CONVERT(tipo_funcionario USING utf8mb4) COLLATE utf8mb4_bin as v", ['tipos_funcionario'])
        ->whereNotNull('tipo_funcionario')->where('tipo_funcionario', '!=', '')->distinct()
        ->unionAll(DB::table('base_ingresos')->selectRaw("? as k, CONVERT(tipo_vinculacion USING utf8mb4) COLLATE utf8mb4_bin as v", ['tipos_vinculacion'])
            ->whereNotNull('tipo_vinculacion')->where('tipo_vinculacion', '!=', '')->distinct())
        ->get()->groupBy('k')->map(fn ($g) => $g->pluck('v'));
    $lista = fn (string $clave) => $nombres->get($clave, collect());

    return response()->json([
        'cargos'            => $lista('cargos'),
        'eps'               => $lista('eps'),
        'arls'              => $lista('arls'),
        'cajas'             => $lista('cajas'),
        'pensiones'         => $lista('pensiones'),
        'cesantias'         => $lista('cesantias'),
        'bancos'            => $lista('bancos'),
        'tipos_rh'          => $lista('tipos_rh'),
        'sedes'             => $lista('sedes'),
        // Opciones de "Anexo / Auxilio" del contrato (Parámetros > Anexos y Auxilios).
        'anexos_auxilios'   => $lista('anexos_auxilios'),
        'areas_empresa'     => $hayAreas ? $lista('areas_empresa') : [],
        'regionales'        => DB::table('regionales')->select('id', 'nombre')->orderBy('nombre')->get(),
        'empleadores'       => DB::table('empleadores')->select('id', 'nombre', 'tipo')->orderBy('nombre')->get(),
        'ciudades'          => $ciudades,
        'sedes_por_ciudad'  => $sedesPorCiudad,
        'tipos_funcionario' => $merge($tipos->get('tipos_funcionario', collect()), collect([])),
        'tipos_vinculacion' => $merge($tipos->get('tipos_vinculacion', collect()), collect([])),
    ]);
});

// Verifica si existe un usuario con el correo dado (para flujo de login en dos pasos)
Route::post('/check-email', function (Request $request) {
    $request->validate(['email' => 'required|email']);
    // También acepta el correo de AvanzaConoce (ver User::porCorreoDeAcceso)
    $user = \App\Models\User::porCorreoDeAcceso($request->email);
    if (!$user) {
        return response()->json(['exists' => false], 200);
    }
    return response()->json(['exists' => true, 'name' => $user->name], 200);
});

// Recibe usuarios desde AvanzaConoce (autenticado con X-ERP-Secret)
Route::post('/users/desde-avanzaconoce', [UserController::class, 'recibirDeAvanzaconoce']);

// AvanzaConoce solicita un token SSO para redirigir al usuario al ERP
Route::post('/sso/token', [SsoController::class, 'generarToken']);

// ── Protegido (Sanctum) ───────────────────────────────────────────────────────
Route::middleware(['auth:sanctum', 'activo', 'aliado.limitado'])->group(function () {
    // Actualizar configuración global (tema de color)
    Route::post('/settings', [AppSettingController::class, 'update']);

    // Preferencias personales de apariencia por usuario
    Route::get('/user/preferences',  [UserPreferenceController::class, 'show']);
    Route::post('/user/preferences', [UserPreferenceController::class, 'update']);
    // Catálogo simple de personas para asignar (Asignación de Pedidos / Asignación de
    // Inventario): cualquier usuario activo del ERP, sin datos sensibles.
    Route::get('/usuarios-catalogo', function () {
        return response()->json(
            App\Models\User::where('activo', true)
                ->whereNotNull('name')->where('name', '!=', '')
                // El usuario de un aliado empresa no es una persona de la empresa.
                ->where(fn ($q) => $q->whereNull('rol')->orWhere('rol', '!=', 'aliado'))
                ->orderBy('name')
                ->get(['id', 'name', 'cargo'])
        );
    });

    // Usuario en sesión con sus "permisos_denegados" (ver User::datosDeSesion).
    Route::get('/user', fn (Request $r) => $r->user()->datosDeSesion());

    // Admin del ERP crea un usuario → se replica en AvanzaConoce
    Route::post('/users', [UserController::class, 'store'])->middleware('role:admin');

    // Módulo Administrativo: el acceso sale de la matriz del módulo Permisos (lo mismo que
    // ve cada rol en el menú). Contratos también lee empleados. Los contratos y empleados
    // (salarios, datos personales) no se abren a otros módulos aunque los consulten.
    // Cada escritura pide además su acción (":crear", ":editar"...), que el módulo Permisos
    // puede negarle a un rol que sí ve la pestaña.
    Route::middleware('permiso:administrativo.empleados')->group(function () {
        // Candidatos listos para convertirse en empleados (aval=true, sin usuario aún)
        Route::get('empleados/candidatos-listos', [EmpleadoController::class, 'candidatosListos']);
        // Importación masiva de datos personales desde Excel, por cédula (solo rellena
        // campos vacíos, nunca pisa un dato ya existente).
        Route::post('empleados/importar-datos-personales', [EmpleadoController::class, 'importarDatosPersonales'])
            ->middleware('permiso:administrativo.empleados:importar');
        Route::post('empleados', [EmpleadoController::class, 'store'])
            ->middleware('permiso:administrativo.empleados:crear');
        Route::match(['put', 'patch'], 'empleados/{empleado}', [EmpleadoController::class, 'update'])
            ->middleware('permiso:administrativo.empleados:editar');
        Route::delete('empleados/{empleado}', [EmpleadoController::class, 'destroy'])
            ->middleware('permiso:administrativo.empleados:eliminar');
    });
    Route::post('empleados/{empleado}/fotografia', [EmpleadoController::class, 'updateFotografia'])
        ->middleware('permiso:administrativo.empleados:crear,administrativo.empleados:editar,administrativo.admin_contratos.ver_crear_contratos:crear,administrativo.admin_contratos.ver_crear_contratos:editar');
    Route::patch('empleados/{empleado}/tallas', [EmpleadoController::class, 'updateTallas'])
        ->middleware('permiso:administrativo.empleados');
    Route::apiResource('empleados', EmpleadoController::class)->only(['index', 'show'])
        ->middleware('permiso:administrativo.empleados,administrativo.admin_contratos');

    // Escrituras de contratos, cada una con su acción de Ver y Crear Contratos. Seguimiento
    // (Seguros_medicos) también edita el contrato (datos médicos) y no tiene acciones propias.
    // "Importar Excel" crea los contratos nuevos uno por uno con POST /contratos: por eso
    // crear acepta también a quien solo tiene importar.
    Route::post('contratos/importar-datos-faltantes', [ContratoController::class, 'importarDatosFaltantes'])
        ->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:importar');
    Route::post('contratos', [ContratoController::class, 'store'])
        ->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:crear,administrativo.admin_contratos.ver_crear_contratos:importar');
    Route::match(['put', 'patch'], 'contratos/{contrato}', [ContratoController::class, 'update'])
        ->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:editar,administrativo.admin_contratos.Seguros_medicos');
    Route::delete('contratos/{contrato}', [ContratoController::class, 'destroy'])
        ->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:eliminar');
    Route::apiResource('contratos', ContratoController::class)->only(['index', 'show'])
        ->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos,administrativo.admin_contratos.Seguros_medicos');

    // Catálogo de centros de costo (código + nombre), usado para asignar un centro de costo a un contrato.
    // Parametros > Centros de Costos pide el listado completo (incl. inactivos) vía ?all=1.
    Route::get('centros-costo-catalogo', function (Request $request) {
        if ($request->boolean('all')) {
            return response()->json(
                \App\Models\CentroCostoCatalogo::orderBy('ciudad')->orderBy('codigo')->get()
            );
        }

        return response()->json(
            \App\Models\CentroCostoCatalogo::where('activo', true)
                ->orderBy('ciudad')->orderBy('codigo')
                ->get(['id', 'codigo', 'nombre', 'ciudad', 'proyecto'])
        );
    });

    // Crea un centro de costo nuevo en el catálogo
    Route::post('centros-costo-catalogo', function (Request $request) {
        $data = $request->validate([
            'codigo'   => 'required|string|max:30',
            'nombre'   => 'required|string|max:200',
            'ciudad'   => 'nullable|string|max:100',
            'proyecto' => 'nullable|string|max:100',
        ]);

        $existe = \App\Models\CentroCostoCatalogo::where('codigo', $data['codigo'])
            ->where('nombre', $data['nombre'])
            ->where('ciudad', $data['ciudad'] ?? null)
            ->exists();
        if ($existe) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'codigo' => "Ya existe ese centro de costo.",
            ]);
        }

        $data['activo'] = true;
        $centro = \App\Models\CentroCostoCatalogo::create($data);

        return response()->json($centro, 201);
    })->middleware(PermisoDenegado::middleware('crear', 'administrativo.admin_contratos.centros_costos_catalogo', 'parametros.centros_costos.centros_costos_file'));

    // Edita un centro de costo del catálogo (Parametros > Centros de Costos)
    Route::put('centros-costo-catalogo/{centroCosto}', function (Request $request, \App\Models\CentroCostoCatalogo $centroCosto) {
        $data = $request->validate([
            'codigo'   => 'required|string|max:30',
            'nombre'   => 'required|string|max:200',
            'ciudad'   => 'nullable|string|max:100',
            'proyecto' => 'nullable|string|max:100',
            'activo'   => 'boolean',
        ]);

        $existe = \App\Models\CentroCostoCatalogo::where('codigo', $data['codigo'])
            ->where('nombre', $data['nombre'])
            ->where('ciudad', $data['ciudad'] ?? null)
            ->where('id', '!=', $centroCosto->id)
            ->exists();
        if ($existe) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'codigo' => "Ya existe ese centro de costo.",
            ]);
        }

        $centroCosto->update($data);

        return response()->json($centroCosto->fresh());
    })->middleware(PermisoDenegado::middleware('editar', 'administrativo.admin_contratos.centros_costos_catalogo', 'parametros.centros_costos.centros_costos_file'));

    // Elimina un centro de costo del catálogo
    Route::delete('centros-costo-catalogo/{centroCosto}', function (\App\Models\CentroCostoCatalogo $centroCosto) {
        $centroCosto->delete();
        return response()->json(null, 204);
    })->middleware(PermisoDenegado::middleware('eliminar', 'administrativo.admin_contratos.centros_costos_catalogo', 'parametros.centros_costos.centros_costos_file'));

    // Opciones y CRUD de sedes
    Route::get('sedes/options', [App\Http\Controllers\Api\SedeController::class, 'options']);
    Route::apiResource('sedes', App\Http\Controllers\Api\SedeController::class)
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'sedes._modulo.sedes_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'sedes._modulo.sedes_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'sedes._modulo.sedes_file'));

    // Catálogo de empleadores (Parametros > Empleadores)
    // "empleadores" -> "empleador" explícito: el inflector de Laravel no sabe español y por
    // defecto habría generado {empleadore}, que no coincide con el type-hint del controlador.
    Route::apiResource('empleadores', App\Http\Controllers\Api\EmpleadorController::class)
        ->parameters(['empleadores' => 'empleador'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.empleadores.empleadores_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.empleadores.empleadores_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.empleadores.empleadores_file'));

    // Contactos de un empleador (nombre, correo, regional que atiende)
    // Los contactos son parte de editar al empleador.
    Route::post('empleadores/{empleador}/contactos', [App\Http\Controllers\Api\EmpleadorContactoController::class, 'store'])
        ->middleware(PermisoDenegado::middleware('editar', 'parametros.empleadores.empleadores_file'));
    Route::put('empleadores/{empleador}/contactos/{contacto}', [App\Http\Controllers\Api\EmpleadorContactoController::class, 'update'])
        ->middleware(PermisoDenegado::middleware('editar', 'parametros.empleadores.empleadores_file'));
    Route::delete('empleadores/{empleador}/contactos/{contacto}', [App\Http\Controllers\Api\EmpleadorContactoController::class, 'destroy'])
        ->middleware(PermisoDenegado::middleware('editar', 'parametros.empleadores.empleadores_file'));

    // Catálogo de empresas (Parametros > Empresas). El GET público de /empresas
    // (fuera de este grupo, línea ~125) sigue igual para los combos existentes.
    Route::post('empresas', [EmpresaController::class, 'store'])->middleware(PermisoDenegado::middleware('crear', 'parametros.empresas.empresas_file'));
    Route::get('empresas/{empresa}', [EmpresaController::class, 'show']);
    Route::put('empresas/{empresa}', [EmpresaController::class, 'update'])->middleware(PermisoDenegado::middleware('editar', 'parametros.empresas.empresas_file'));
    Route::delete('empresas/{empresa}', [EmpresaController::class, 'destroy'])->middleware(PermisoDenegado::middleware('eliminar', 'parametros.empresas.empresas_file'));

    // Catálogo de regionales (Parametros > Regionales)
    Route::apiResource('regionales', App\Http\Controllers\Api\RegionalController::class)
        ->parameters(['regionales' => 'regional'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.regionales.regionales_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.regionales.regionales_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.regionales.regionales_file'));

    // Parámetros > Anexos y Auxilios: las opciones de "Anexo / Auxilio" del contrato.
    Route::apiResource('anexos-auxilios', App\Http\Controllers\Api\AnexoAuxilioController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->parameters(['anexos-auxilios' => 'anexoAuxilio'])
        ->middleware('permiso:parametros.anexos_auxilios')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.anexos_auxilios.anexos_auxilios_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.anexos_auxilios.anexos_auxilios_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.anexos_auxilios.anexos_auxilios_file'));

    // Catálogo de cargos (Parametros > Cargos): los selects de Contratos, Empleados y Selección.
    Route::apiResource('cargos', App\Http\Controllers\Api\CargoController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->parameters(['cargos' => 'cargo'])
        ->middleware('permiso:parametros.cargos')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.cargos.cargos_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.cargos.cargos_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.cargos.cargos_file'));

    // Catálogo de proyectos (Parametros > Proyectos)
    Route::apiResource('proyectos', App\Http\Controllers\Api\ProyectoController::class)
        ->parameters(['proyectos' => 'proyecto'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.proyectos.proyectos_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.proyectos.proyectos_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.proyectos.proyectos_file'));

    // Catálogo de tipos de producto (Pedidos y Compras > Parametros > Tipo de Producto)
    Route::apiResource('tipos-producto', App\Http\Controllers\Api\TipoProductoController::class)
        ->parameters(['tipos-producto' => 'tipoProducto'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.categoria_producto.tipo_producto_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.categoria_producto.tipo_producto_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.categoria_producto.tipo_producto_file'));

    // Catálogo de categorías de producto (Parametros > Categoría del Producto). Crear una
    // categoría nueva aquí genera automáticamente su propio submódulo en Inventarios.
    Route::apiResource('categorias-producto', App\Http\Controllers\Api\CategoriaProductoController::class)
        ->parameters(['categorias-producto' => 'categoriaProducto'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.categoria_producto.categoria_producto_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.categoria_producto.categoria_producto_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.categoria_producto.categoria_producto_file'));

    // Catálogo de clases de pedido (Pedidos y Compras > Parametros > Clases de Pedidos)
    Route::apiResource('clases-pedido', App\Http\Controllers\Api\ClasePedidoController::class)
        ->parameters(['clases-pedido' => 'clasePedido'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.clases_pedido.clases_pedido_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.clases_pedido.clases_pedido_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.clases_pedido.clases_pedido_file'));

    // Catálogo de conceptos de pedido (Pedidos y Compras > Parametros > Conceptos de Pedidos)
    Route::apiResource('conceptos-pedido', App\Http\Controllers\Api\ConceptoPedidoController::class)
        ->parameters(['conceptos-pedido' => 'conceptoPedido'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.conceptos_pedido.conceptos_pedido_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.conceptos_pedido.conceptos_pedido_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.conceptos_pedido.conceptos_pedido_file'));

    // Catálogo de proveedores (Parametros > Proveedores)
    Route::apiResource('proveedores', App\Http\Controllers\Api\ProveedorController::class)
        ->parameters(['proveedores' => 'proveedor'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.proveedores.proveedores_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.proveedores.proveedores_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.proveedores.proveedores_file'));

    // Catálogo de formas de pago (Parametros > Formas de Pago)
    Route::apiResource('formas-pago', App\Http\Controllers\Api\FormaPagoController::class)
        ->parameters(['formas-pago' => 'formaPago']);

    // Tipos de Parámetro genéricos, creados libremente desde Parametros > Ver y Crear
    // Parametros (igual que Categoría del Producto, pero sin generar submódulos aparte).
    Route::apiResource('tipos-parametro', App\Http\Controllers\Api\TipoParametroController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->parameters(['tipos-parametro' => 'tipoParametro'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros._modulo.ver_y_crear_parametros'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros._modulo.ver_y_crear_parametros'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros._modulo.ver_y_crear_parametros'));

    // Personas de DIRECTV: las que ofrecen los selectores de Parametros (ej. el valor del
    // parámetro Auxiliar) sin mirar cargo ni rol.
    Route::get('personas-directv', fn () => response()->json(App\Services\ProyectoDeEmpleado::personasDirectv()))
        ->middleware('permiso:parametros');

    // Valores dentro de cada Tipo de Parámetro genérico.
    Route::apiResource('valores-parametro', App\Http\Controllers\Api\ValorParametroController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->parameters(['valores-parametro' => 'valorParametro'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros._modulo.ver_y_crear_parametros'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros._modulo.ver_y_crear_parametros'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros._modulo.ver_y_crear_parametros'));

    // Parametros > Operativos > Asignación de Vehículo
    Route::get('vehiculos/tecnicos', [App\Http\Controllers\Api\VehiculoController::class, 'tecnicos']);
    Route::get('vehiculos/{vehiculo}/archivo/{cara}', [App\Http\Controllers\Api\VehiculoController::class, 'descargarArchivo']);
    Route::apiResource('vehiculos', App\Http\Controllers\Api\VehiculoController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'parametros.paramgrupo_operativos.asignacion_vehiculo_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'parametros.paramgrupo_operativos.asignacion_vehiculo_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'parametros.paramgrupo_operativos.asignacion_vehiculo_file'));

    // Parametros > Operativos > Supervisores y Torres (solo para el exporte de Work Orders).
    foreach (['supervisores', 'torres'] as $tipo) {
        $pestana = "parametros.paramgrupo_operativos.{$tipo}_file";
        $c = App\Http\Controllers\Api\AsignacionOperativaController::class;
        Route::middleware("permiso:{$pestana}")->group(function () use ($tipo, $pestana, $c) {
            Route::get("{$tipo}/opciones", [$c, 'opciones'])->defaults('tipo', $tipo);
            Route::get($tipo, [$c, 'index'])->defaults('tipo', $tipo);
            Route::post($tipo, [$c, 'store'])->defaults('tipo', $tipo)->middleware(PermisoDenegado::middleware('crear', $pestana));
            Route::put("{$tipo}/{id}", [$c, 'update'])->defaults('tipo', $tipo)->whereNumber('id')->middleware(PermisoDenegado::middleware('editar', $pestana));
            Route::delete("{$tipo}/{id}", [$c, 'destroy'])->defaults('tipo', $tipo)->whereNumber('id')->middleware(PermisoDenegado::middleware('eliminar', $pestana));
        });
    }

    // Órdenes de Compra (Pedidos y Compras > Compras > Ver y Crear Orden de Compra)
    Route::get('ordenes-compra-pendientes-categoria', [App\Http\Controllers\Api\OrdenCompraController::class, 'pendientesPorCategoria']);
    Route::get('ordenes-compra-items-pendientes', [App\Http\Controllers\Api\OrdenCompraController::class, 'itemsPendientes']);
    Route::get('ordenes-compra/{ordenCompra}/pdf', [App\Http\Controllers\Api\OrdenCompraController::class, 'pdf']);
    Route::get('ordenes-compra/{ordenCompra}/excel-dotacion', [App\Http\Controllers\Api\OrdenCompraController::class, 'excelDotacion']);
    Route::put('ordenes-compra/{ordenCompra}/completar', [App\Http\Controllers\Api\OrdenCompraController::class, 'completar'])
        ->middleware(PermisoDenegado::middleware('crear', 'pedidos_compras.compras.ver_crear_orden_compra'));
    Route::apiResource('ordenes-compra', App\Http\Controllers\Api\OrdenCompraController::class)
        ->parameters(['ordenes-compra' => 'ordenCompra'])
        ->only(['index', 'show', 'store', 'destroy'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'pedidos_compras.compras.ver_crear_orden_compra'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'pedidos_compras.compras.ver_crear_orden_compra'));

    // Inventario por sede de las categorías de producto (Inventarios > Activos/Materiales/Equipos/EPP/Herramientas)
    Route::get('inventario-productos/resumen', [App\Http\Controllers\Api\InventarioProductoController::class, 'resumen']);
    Route::get('inventario-productos/sedes', [App\Http\Controllers\Api\InventarioProductoController::class, 'sedesDisponibles']);
    Route::post('inventario-productos/importar', [App\Http\Controllers\Api\InventarioProductoController::class, 'importar'])
        ->middleware(PermisoDenegado::middleware('importar', 'inventarios.inv_general.inventario_general'));
    Route::apiResource('inventario-productos', App\Http\Controllers\Api\InventarioProductoController::class)
        ->except(['show'])
        ->parameters(['inventario-productos' => 'inventarioProducto']);

    // Asignación de Inventario: custodia de una unidad/cantidad por un empleado.
    Route::apiResource('asignaciones-inventario', App\Http\Controllers\Api\AsignacionInventarioController::class)
        ->only(['index', 'store'])
        ->parameters(['asignaciones-inventario' => 'asignacionInventario'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'inventarios.asignacion_inventario.asignacion_inventario_file'));
    Route::post('asignaciones-inventario/{asignacionInventario}/devolver', [App\Http\Controllers\Api\AsignacionInventarioController::class, 'devolver'])
        ->middleware(PermisoDenegado::middleware('editar', 'inventarios.asignacion_inventario.asignacion_inventario_file', 'inventarios.inventario_empleado.inventario_empleado_file'));
    Route::post('asignaciones-inventario/{asignacionInventario}/acta-entrega', [App\Http\Controllers\Api\AsignacionInventarioController::class, 'actaEntrega']);

    // Work Orders (Operaciones > Work Orders): visor de órdenes de trabajo técnicas,
    // cargadas por importación masiva desde el Excel de origen del proveedor.
    // Ver: técnico directo (solo las suyas, ver WorkOrderController::visibles) y roles superiores
    // con el submódulo; ningún aliado (PermisoDenegado::SOLO_PERSONAL_DIRECTO).
    Route::get('work-orders/resumen', [App\Http\Controllers\Api\WorkOrderController::class, 'resumen'])
        ->middleware('permiso:operaciones.work_orders');
    Route::get('work-orders/auxiliares', [App\Http\Controllers\Api\WorkOrderController::class, 'auxiliares'])
        ->middleware('permiso:operaciones.work_orders');
    Route::post('work-orders/importar', [App\Http\Controllers\Api\WorkOrderController::class, 'importar'])
        ->middleware(PermisoDenegado::middleware('importar', 'operaciones.work_orders.work_orders_file'));
    Route::apiResource('work-orders', App\Http\Controllers\Api\WorkOrderController::class)
        ->only(['index', 'update', 'destroy'])
        ->parameters(['work-orders' => 'workOrder'])
        ->middleware('permiso:operaciones.work_orders')
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'operaciones.work_orders.work_orders_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'operaciones.work_orders.work_orders_file'));

    // Aliados (Operaciones > Aliados): subagentes de Work Orders y sus técnicos indirectos.
    // Antes del apiResource: si no, "proyectos" se tomaría como el id de un aliado.
    Route::get('aliados/proyectos', [App\Http\Controllers\Api\AliadoController::class, 'proyectos']);
    Route::get('aliados/jefes', [App\Http\Controllers\Api\AliadoController::class, 'jefes']);
    Route::get('aliados/modalidades', [App\Http\Controllers\Api\AliadoController::class, 'modalidades']);
    Route::get('aliados/{aliado}/work-orders', [App\Http\Controllers\Api\AliadoController::class, 'workOrders'])
        ->middleware('permiso:operaciones.aliados');
    Route::post('aliados/{aliado}/tecnicos', [App\Http\Controllers\Api\AliadoController::class, 'agregarTecnico'])
        ->middleware(PermisoDenegado::middleware('crear', 'operaciones.aliados.aliados_file'));
    Route::put('aliados/{aliado}/tecnicos/{tecnico}', [App\Http\Controllers\Api\AliadoController::class, 'actualizarTecnico'])
        ->middleware(PermisoDenegado::middleware('editar', 'operaciones.aliados.aliados_file'));
    Route::apiResource('aliados', App\Http\Controllers\Api\AliadoController::class)
        ->middlewareFor(['index', 'show'], 'permiso:operaciones.aliados')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'operaciones.aliados.aliados_file'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'operaciones.aliados.aliados_file'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'operaciones.aliados.aliados_file'));

    // Auxilios (Operaciones > Auxilios): auxilio por productividad de técnicos directos
    // según cantidad de Work Orders finalizadas al mes. Va detrás de un permiso: el admin ve
    // el pago de todos, rol=tecnico solo el suyo sin editar escalas (AuxilioController::reporte)
    // y a los demás roles se les niega (ver 2026_11_03_000001).
    Route::middleware('permiso:operaciones.auxilios.auxilios_file')->group(function () {
        Route::get('auxilios/tramos', [App\Http\Controllers\Api\AuxilioController::class, 'tramos']);
        Route::post('auxilios/tramos', [App\Http\Controllers\Api\AuxilioController::class, 'storeTramo'])
            ->middleware(PermisoDenegado::middleware('editar', 'operaciones.auxilios.auxilios_file'));
        Route::put('auxilios/tramos/{tramo}', [App\Http\Controllers\Api\AuxilioController::class, 'updateTramo'])
            ->middleware(PermisoDenegado::middleware('editar', 'operaciones.auxilios.auxilios_file'));
        Route::delete('auxilios/tramos/{tramo}', [App\Http\Controllers\Api\AuxilioController::class, 'destroyTramo'])
            ->middleware(PermisoDenegado::middleware('editar', 'operaciones.auxilios.auxilios_file'));
        Route::get('auxilios/reporte', [App\Http\Controllers\Api\AuxilioController::class, 'reporte']);
        // "Eliminar" un auxilio es anularlo para esa persona y ese mes; se puede restaurar.
        Route::post('auxilios/anulados', [App\Http\Controllers\Api\AuxilioController::class, 'anular'])
            ->middleware(PermisoDenegado::middleware('eliminar', 'operaciones.auxilios.auxilios_file'));
        Route::delete('auxilios/anulados', [App\Http\Controllers\Api\AuxilioController::class, 'restaurar'])
            ->middleware(PermisoDenegado::middleware('eliminar', 'operaciones.auxilios.auxilios_file'));
    });

    // Módulo Permisos: qué rol ve qué módulo/submódulo. Admin siempre; los demás roles solo
    // si la propia matriz les da "Roles y Permisos" (el resto de usuarios solo recibe lo
    // suyo, ya incluido en /user).
    Route::middleware('permiso:permisos.roles_permisos')->group(function () {
        Route::get('permisos', [App\Http\Controllers\Api\PermisoController::class, 'index']);
        Route::put('permisos', [App\Http\Controllers\Api\PermisoController::class, 'sync'])
            ->middleware(PermisoDenegado::middleware('editar', 'permisos.roles_permisos.permisos_file'));
    });

    // Auditoría del Sistema (Permisos > Auditoría).
    Route::middleware('permiso:permisos.auditoria')->group(function () {
        Route::get('auditoria', [App\Http\Controllers\Api\AuditoriaController::class, 'index']);
        Route::get('auditoria/procesos', [App\Http\Controllers\Api\AuditoriaController::class, 'procesos']);
    });

    // Pedidos de insumos de oficina (Pedidos y Compras > Pedidos > Ver y Crear Pedidos). Un
    // aliado solo ve y toca los suyos (PedidoCompra::visiblesPara).
    // Antes del apiResource: si no, "aliados" se tomaría como el id de un pedido.
    Route::get('pedidos-compra/aliados', [App\Http\Controllers\Api\PedidoCompraController::class, 'aliados']);
    Route::apiResource('pedidos-compra', App\Http\Controllers\Api\PedidoCompraController::class)
        ->parameters(['pedidos-compra' => 'pedidoCompra'])
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'pedidos_compras.pedidos.ver_crear_pedidos'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos', 'pedidos_compras.compras.ver_compras'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'pedidos_compras.pedidos.ver_crear_pedidos'));

    // Asignación de Pedidos: quién queda a cargo de gestionar cada pedido.
    Route::patch('pedidos-compra/{pedidoCompra}/asignar', [App\Http\Controllers\Api\PedidoCompraController::class, 'asignar'])
        ->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.asignacion_pedidos.asignacion_pedidos_file'));

    // Revisión manual de stock/traslado para pedidos de oficina (mismo criterio que
    // Dotación, ahora contra inventario_productos)
    Route::get('pedidos-compra/{pedidoCompra}/stock-revision', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'stockPorPedido']);
    Route::post('pedido-compra-items/{pedidoCompraItem}/stock-local', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'marcarStockLocal'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-compra-items/{pedidoCompraItem}/traslado', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'solicitarTraslado'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-compra-items/{pedidoCompraItem}/enviar-compras', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'enviarACompras'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-compra-items/{pedidoCompraItem}/deshacer-revision', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'deshacerRevision'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    // El Acta de Entrega ya no tiene endpoint propio: se dispara sola al asignar el
    // pedido a alguien en Asignación de Pedidos (ver PedidoCompraController::asignar()).
    // acta-traslado abajo es solo para REENVIAR el acta de un traslado ya aprobado.
    Route::post('pedido-compra-items/{pedidoCompraItem}/acta-traslado', [App\Http\Controllers\Api\RevisionStockPedidoCompraController::class, 'actaTraslado']);

    // Aprobación de Traslado (Inventario General): un traslado pedido en la revisión de
    // stock de arriba queda "Pendiente Aprobación" hasta que se apruebe o rechace aquí;
    // al aprobar recién se mueve el stock de verdad y se manda el Acta de Traslado.
    Route::get('traslados-producto', [App\Http\Controllers\Api\TrasladoProductoController::class, 'index']);
    Route::post('traslados-producto/{trasladoProducto}/aprobar', [App\Http\Controllers\Api\TrasladoProductoController::class, 'aprobar'])
        ->middleware(PermisoDenegado::middleware('editar', 'inventarios.inv_general.aprobacion_traslado_file'));
    Route::post('traslados-producto/{trasladoProducto}/rechazar', [App\Http\Controllers\Api\TrasladoProductoController::class, 'rechazar'])
        ->middleware(PermisoDenegado::middleware('editar', 'inventarios.inv_general.aprobacion_traslado_file'));

    // Revisión manual de stock/traslado para pedidos de Dotación "Enviar a compras"
    // (Pedidos y Compras > Pedidos > Ver y Crear Pedidos, filas que vienen de Dotación)
    Route::put('pedidos-automaticos/{pedidoAutomatico}/recibido-pedidos', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'marcarRecibido'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos', 'pedidos_compras.compras.ver_compras'));
    Route::put('pedidos-automaticos/{pedidoAutomatico}/estado-compra', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'actualizarEstadoCompra'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos', 'pedidos_compras.compras.ver_compras'));
    Route::get('pedidos-automaticos/{pedidoAutomatico}/stock-revision', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'stockPorPedido']);
    Route::post('pedido-automatico-items/{pedidoAutomaticoItem}/stock-local', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'marcarStockLocal'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-automatico-items/{pedidoAutomaticoItem}/traslado', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'solicitarTraslado'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-automatico-items/{pedidoAutomaticoItem}/enviar-compras', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'enviarACompras'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));
    Route::post('pedido-automatico-items/{pedidoAutomaticoItem}/deshacer-revision', [App\Http\Controllers\Api\RevisionStockDotacionController::class, 'deshacerRevision'])->middleware(PermisoDenegado::middleware('editar', 'pedidos_compras.pedidos.ver_crear_pedidos'));

    // Inventario de prendas de dotación
    Route::get('inventario-dotacion/proyectos', [InventarioDotacionController::class, 'proyectosDotacionUsuario']);
    Route::get('inventario-dotacion/sedes', [InventarioDotacionController::class, 'sedesDisponibles']);
    Route::get('inventario-dotacion/resumen', [InventarioDotacionController::class, 'resumen']);
    Route::get('inventario-dotacion/filtros', [InventarioDotacionController::class, 'filtros']);
    Route::get('inventario-dotacion', [InventarioDotacionController::class, 'index']);
    Route::post('inventario-dotacion/bulk', [InventarioDotacionController::class, 'storeBulk'])->middleware(PermisoDenegado::middleware('importar', 'inventarios.dotacion.productos_dotacion'));
    Route::post('inventario-dotacion/import', [InventarioDotacionController::class, 'import'])->middleware(PermisoDenegado::middleware('importar', 'inventarios.dotacion.productos_dotacion'));
    Route::post('inventario-dotacion', [InventarioDotacionController::class, 'store'])->middleware(PermisoDenegado::middleware('crear', 'inventarios.dotacion.productos_dotacion'));
    Route::put('inventario-dotacion/{inventarioDotacion}', [InventarioDotacionController::class, 'update'])->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.productos_dotacion'));
    Route::delete('inventario-dotacion/{inventarioDotacion}', [InventarioDotacionController::class, 'destroy'])->middleware(PermisoDenegado::middleware('eliminar', 'inventarios.dotacion.productos_dotacion'));

    // Pedidos automáticos de dotación
    Route::get('pedidos-automaticos/ultimo-empleado/{empleadoId}', [PedidoAutomaticoController::class, 'ultimoPorEmpleado']);
    Route::post('pedidos-automaticos/{pedidoAutomatico}/devolver', [PedidoAutomaticoController::class, 'devolver'])
        ->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.pedidos_globales'));
    Route::put('pedidos-automaticos/bulk-estado', [PedidoAutomaticoController::class, 'bulkEstado'])
        ->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.pedidos_globales'));
    Route::apiResource('pedidos-automaticos', PedidoAutomaticoController::class)
        ->parameters(['pedidos-automaticos' => 'pedidoAutomatico'])
        ->middlewareFor('store', 'permiso:inventarios.dotacion.pedidos_dotacion:crear,inventarios.dotacion.pedidos_dotacion:importar')
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'inventarios.dotacion.pedidos_dotacion'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'inventarios.dotacion.pedidos_dotacion'));

    // Pedidos globales de dotación
    Route::get('pedidos-globales', [PedidoGlobalController::class, 'index']);
    Route::post('pedidos-globales', [PedidoGlobalController::class, 'store'])->middleware(PermisoDenegado::middleware('crear', 'inventarios.dotacion.pedidos_dotacion'));
    Route::post('pedidos-globales/import', [PedidoGlobalController::class, 'import'])->middleware(PermisoDenegado::middleware('importar', 'inventarios.dotacion.pedidos_globales'));
    Route::put('pedidos-globales/{pedidoGlobal}', [PedidoGlobalController::class, 'update'])->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.pedidos_globales'));
    Route::delete('pedidos-globales/{pedidoGlobal}', [PedidoGlobalController::class, 'destroy'])->middleware(PermisoDenegado::middleware('eliminar', 'inventarios.dotacion.pedidos_globales'));

    // Cronograma de entregas de dotación por proyecto
    Route::get('cronograma-dotacion', [CronogramaDotacionController::class, 'index']);
    Route::post('cronograma-dotacion', [CronogramaDotacionController::class, 'store'])->middleware(PermisoDenegado::middleware('crear', 'inventarios.dotacion.cronograma'));
    Route::put('cronograma-dotacion/{cronogramaDotacion}', [CronogramaDotacionController::class, 'update'])->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.cronograma'));
    Route::patch('cronograma-dotacion/{cronogramaDotacion}/toggle', [CronogramaDotacionController::class, 'toggle'])->middleware(PermisoDenegado::middleware('editar', 'inventarios.dotacion.cronograma'));

    // Selección, candidatos, base de ingresos y documentos de contratación: según la matriz
    // del módulo Permisos. El grupo pide Selección o Administración de Contratos (lo que
    // comparten, como la base de ingresos y los catálogos); cada ruta propia de uno solo de
    // los dos lo pide aparte.
    Route::middleware('permiso:administrativo.seleccion,administrativo.admin_contratos')->group(function () {

    // Sincronizar candidatos avalados y con pruebas a base de ingresos
    Route::post('base-ingresos/sync', [BaseIngresoController::class, 'sync'])
        ->middleware('permiso:administrativo.seleccion.base_ingreso,administrativo.admin_contratos.avales_contratacion');
    // Anular aval: desmarca el aval del candidato y libera la vacante de la requisición
    Route::post('base-ingresos/{baseIngreso}/anular', [BaseIngresoController::class, 'anular'])
        ->middleware(PermisoDenegado::middleware('editar', 'administrativo.admin_contratos.avales_contratacion'));
    // Enviar alerta de ingreso al candidato por correo
    Route::post('base-ingresos/{baseIngreso}/alerta', function (BaseIngreso $baseIngreso) {
        if (!$baseIngreso->correo) {
            return response()->json(['message' => 'El registro no tiene correo electrónico.'], 422);
        }
        try {
            Mail::to($baseIngreso->correo)->send(new AlertaIngresoMail($baseIngreso));
            $baseIngreso->update(['alerta_enviada' => true]);
            Log::info('AlertaIngresoMail enviada correctamente a: ' . $baseIngreso->correo);
            return response()->json(['message' => 'Alerta enviada correctamente.']);
        } catch (\Exception $e) {
            Log::error('AlertaIngresoMail ERROR al enviar a ' . $baseIngreso->correo . ': ' . $e->getMessage());
            return response()->json(['message' => 'Error al enviar: ' . $e->getMessage()], 500);
        }
    })->middleware('permiso:administrativo.admin_contratos.avales_contratacion');
    // Enlace del formulario de registro (mismo token que recibe el candidato por correo),
    // para poder copiarlo y compartirlo manualmente. Solo disponible una vez enviada la alerta.
    Route::get('base-ingresos/{baseIngreso}/alerta-link', function (BaseIngreso $baseIngreso) {
        if (!$baseIngreso->alerta_enviada) {
            return response()->json(['message' => 'Primero debes enviar la alerta de registro.'], 422);
        }
        $token = urlencode(Crypt::encryptString($baseIngreso->documento_identificacion));
        return response()->json(['url' => rtrim(config('app.url'), '/') . '/registro-nuevos-ingresos?token=' . $token]);
    })->middleware('permiso:administrativo.admin_contratos.avales_contratacion');
    // CRUD completo de base de ingresos
    Route::apiResource('base-ingresos', BaseIngresoController::class)
        ->parameters(['base-ingresos' => 'baseIngreso'])
        ->middleware('permiso:administrativo.seleccion.base_ingreso,administrativo.admin_contratos.avales_contratacion')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'administrativo.seleccion.base_ingreso'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'administrativo.seleccion.base_ingreso', 'administrativo.admin_contratos.avales_contratacion'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'administrativo.seleccion.base_ingreso'));

    // Documentos del Empleado: otrosí, certificados, etc. ligados a un seguimiento de RH
    Route::get('documentos-empleado/{documentoEmpleado}/download', [App\Http\Controllers\Api\DocumentoEmpleadoController::class, 'download'])->middleware('permiso:administrativo.admin_contratos.Seguros_medicos');
    Route::apiResource('documentos-empleado', App\Http\Controllers\Api\DocumentoEmpleadoController::class)
        ->only(['index', 'store', 'update', 'destroy'])
        ->parameters(['documentos-empleado' => 'documentoEmpleado'])
        ->middleware('permiso:administrativo.admin_contratos.Seguros_medicos')
        ->middlewareFor('store', PermisoDenegado::middleware('editar', 'administrativo.admin_contratos.Seguros_medicos'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'administrativo.admin_contratos.Seguros_medicos'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('editar', 'administrativo.admin_contratos.Seguros_medicos'));

    // Devuelve nombre_completo y correo del ingreso más reciente para una cédula
    Route::get('documentos-contratacion/employee-info', function (Request $request) {
        $cedula  = $request->query('cedula', '');
        $ingreso = BaseIngreso::where('documento_identificacion', $cedula)->latest()->first();
        return response()->json([
            'nombre' => $ingreso?->nombre_completo ?? '',
            'correo' => $ingreso?->correo          ?? '',
        ]);
    })->middleware('permiso:administrativo.admin_contratos');

    // Devuelve los documentos médicos ya subidos para una cédula, ligados a un evento (fecha de seguimiento)
    Route::get('documentos-contratacion/docs-medicos', function (Request $request) {
        $cedula   = $request->query('cedula', '');
        $evento   = $request->query('evento', '');
        $metaPath = storage_path('app/documentos_contratacion.json');
        $meta     = file_exists($metaPath) ? (json_decode(file_get_contents($metaPath), true) ?: []) : [];
        $archivos = $evento
            ? ($meta[$cedula]['archivos_eventos'][$evento] ?? [])
            : ($meta[$cedula]['archivos'] ?? []);
        $tiposMed = ['examen_ingreso','concepto_medico','examen_periodico','examen_retiro','incapacidad','otro_medico'];
        $result   = [];
        foreach ($tiposMed as $tipo) {
            $result[$tipo] = isset($archivos[$tipo]) ? [
                'uploaded_at'     => $archivos[$tipo]['uploaded_at'] ?? null,
                'nombre_original' => $archivos[$tipo]['nombre_original'] ?? null,
            ] : null;
        }
        // Archivos adicionales con nombre libre ("Agregar archivo"), tipo "extra_*"
        $result['extras'] = collect($archivos)
            ->filter(fn ($a, $tipo) => str_starts_with($tipo, 'extra_'))
            ->map(fn ($a, $tipo) => [
                'tipo'            => $tipo,
                'nombre'          => $a['nombre'] ?? $a['nombre_original'] ?? $tipo,
                'uploaded_at'     => $a['uploaded_at'] ?? null,
                'nombre_original' => $a['nombre_original'] ?? null,
            ])
            ->values();
        return response()->json($result);
    })->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos,administrativo.admin_contratos.Seguros_medicos');

    // Elimina un documento médico específico de una cédula, dentro de un evento (fecha de seguimiento)
    Route::delete('documentos-contratacion/docs-medicos', function (Request $request) {
        $cedula   = $request->input('cedula', '');
        $tipo     = $request->input('tipo', '');
        $evento   = $request->input('evento', '');
        if (!$cedula || !$tipo) return response()->json(['error' => 'Faltan parámetros'], 422);
        $metaPath = storage_path('app/documentos_contratacion.json');
        $meta     = file_exists($metaPath) ? (json_decode(file_get_contents($metaPath), true) ?: []) : [];
        $ref      = $evento ? ($meta[$cedula]['archivos_eventos'][$evento] ?? null) : ($meta[$cedula]['archivos'] ?? null);
        if (isset($ref[$tipo])) {
            $ruta = $ref[$tipo]['ruta'] ?? null;
            if ($ruta) \Illuminate\Support\Facades\Storage::disk('local')->delete($ruta);
            if ($evento) {
                unset($meta[$cedula]['archivos_eventos'][$evento][$tipo]);
            } else {
                unset($meta[$cedula]['archivos'][$tipo]);
            }
            file_put_contents($metaPath, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        }
        return response()->json(null, 204);
    })->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:crear,administrativo.admin_contratos.ver_crear_contratos:editar,administrativo.admin_contratos.Seguros_medicos:editar');

    // Notifica al flujo de Power Automate con los documentos médicos recién subidos, incluyendo
    // el contenido en base64 (llamada server-to-server para evitar CORS)
    Route::post('documentos-contratacion/notificar-seguimiento-medico', function (Request $request) {
        $data = $request->validate([
            'documento'        => 'required|string|max:40',
            'nombres'          => 'nullable|string|max:150',
            'apellidos'        => 'nullable|string|max:150',
            'fechaSeguimiento' => 'nullable|date',
            'evento'           => 'nullable|string|max:20',
            'tipos'            => 'nullable|array',
            'tipos.*'          => 'string',
        ]);

        $flowUrl = config('services.sharepoint.medico_flow_url');
        if (!$flowUrl) return response()->json(null, 204);

        $payload = [
            'documento'        => $data['documento'],
            'nombres'          => $data['nombres'] ?? '',
            'apellidos'        => $data['apellidos'] ?? '',
            'fechaSeguimiento' => $data['fechaSeguimiento'] ?? '',
            'archivos'         => [],
        ];

        $evento = $data['evento'] ?? $data['fechaSeguimiento'] ?? null;
        if ($evento && !empty($data['tipos'])) {
            $metaPath = storage_path('app/documentos_contratacion.json');
            $meta     = file_exists($metaPath) ? (json_decode(file_get_contents($metaPath), true) ?: []) : [];
            $archivosEvento = $meta[$data['documento']]['archivos_eventos'][$evento] ?? [];

            /** @var \Illuminate\Filesystem\FilesystemAdapter $disk */
            $disk = Storage::disk('local');

            foreach ($data['tipos'] as $tipo) {
                $entry = $archivosEvento[$tipo] ?? null;
                if (!$entry || !$disk->exists($entry['ruta'])) continue;

                $payload['archivos'][] = [
                    'nombre'    => $entry['nombre_original'],
                    'tipo'      => $disk->mimeType($entry['ruta']),
                    'contenido' => base64_encode($disk->get($entry['ruta'])),
                ];
            }
        }

        try {
            Http::timeout(30)->asJson()->post($flowUrl, $payload);
        } catch (\Exception $e) {
            Log::warning('No se pudo notificar el flujo de seguimiento médico para documento ' . $data['documento'] . ': ' . $e->getMessage());
        }

        return response()->json(null, 204);
    })->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos:crear,administrativo.admin_contratos.ver_crear_contratos:editar,administrativo.admin_contratos.Seguros_medicos:editar');

    // CRUD completo de requisiciones y candidatos
    Route::apiResource('requisiciones', RequisicionController::class)
        ->parameters(['requisiciones' => 'requisicion'])
        ->middleware('permiso:administrativo.seleccion.proceso_seleccion,administrativo.seleccion.candidatos')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'administrativo.seleccion.proceso_seleccion'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'administrativo.seleccion.proceso_seleccion'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'administrativo.seleccion.proceso_seleccion'));
    Route::get('candidatos/by-doc/{doc}', function ($doc) {
        $c = \App\Models\Candidato::where('identificacion', $doc)->first(['fecha_expedicion']);
        return response()->json($c ? ['fecha_expedicion' => $c->fecha_expedicion] : null);
    });
    Route::apiResource('candidatos', CandidatoController::class)
        ->parameters(['candidatos' => 'candidato'])
        ->middleware('permiso:administrativo.seleccion.candidatos,administrativo.seleccion.base_ingreso')
        ->middlewareFor('store', PermisoDenegado::middleware('crear', 'administrativo.seleccion.candidatos'))
        ->middlewareFor('update', PermisoDenegado::middleware('editar', 'administrativo.seleccion.candidatos'))
        ->middlewareFor('destroy', PermisoDenegado::middleware('eliminar', 'administrativo.seleccion.candidatos'));
    Route::get('candidatos/{candidato}/documentos', [CandidatoDocumentoController::class, 'index'])->middleware('permiso:administrativo.seleccion.candidatos');
    Route::post('candidatos/{candidato}/documentos', [CandidatoDocumentoController::class, 'store'])->middleware(PermisoDenegado::middleware('editar', 'administrativo.seleccion.candidatos'));
    Route::get('candidatos/{candidato}/documentos/{documento}/download', [CandidatoDocumentoController::class, 'download'])->middleware('permiso:administrativo.seleccion.candidatos');
    Route::delete('candidatos/{candidato}/documentos/{documento}', [CandidatoDocumentoController::class, 'destroy'])->middleware(PermisoDenegado::middleware('editar', 'administrativo.seleccion.candidatos'));

    // Catálogos para el módulo de selección (cargos, proyectos, responsables, ciudades)
    Route::get('/seleccion/catalogos', function () {
        return response()->json([
            'cargos'       => DB::table('cargos')->select('id', 'nombre')->orderBy('nombre')->get(),
            'proyectos'    => DB::table('proyectos')->where('activo', true)->orderBy('nombre')
                               ->get(['id', 'nombre'])
                               ->map(fn($p) => ['value' => $p->id, 'label' => $p->nombre])
                               ->values(),
            'responsables' => DB::table('users')
                               ->whereNotNull('name')->where('name', '!=', '')
                               ->where(fn ($q) => $q->whereNull('rol')->orWhere('rol', '!=', 'aliado'))
                               ->orderBy('name')
                               ->get(['name', 'cedula', 'cargo']),
            'ciudades'     => DB::table('ciudades')->select('id', 'nombre')->orderBy('nombre')->get(),
            // Sedes para la requisición: el formulario las filtra por la ciudad de operación.
            'sedes'        => DB::table('sedes')->select('id', 'nombre', 'id_ciudad', 'regional_id')->orderBy('nombre')->get(),
            'regionales'   => DB::table('regionales')->select('id', 'nombre')->orderBy('nombre')->get(),
            'empleadores'  => DB::table('empleadores')->select('id', 'nombre', 'tipo')->orderBy('nombre')->get(),
            'arls'         => DB::table('arls')->select('nombre')->orderBy('nombre')->pluck('nombre'),
            'cajas'        => DB::table('cajas_compensacion')->select('nombre')->orderBy('nombre')->pluck('nombre'),
        ]);
    });

    // Respuestas del formulario de nuevos ingresos
    Route::get('/respuestas-ingresos', function () {
        $respuestas = RespuestaIngreso::orderBy('created_at', 'desc')->get();

        // Los indirectos no cargan documentos de contratación: el listado lo usa para no
        // ofrecerles la carpeta de documentos.
        $tipos = BaseIngreso::tiposVinculacionDe($respuestas->pluck('documento')->all());
        $respuestas->each(fn ($r) => $r->setAttribute('tipo_vinculacion', $tipos[$r->documento] ?? null));

        return response()->json($respuestas);
    })->middleware('permiso:administrativo.admin_contratos.respuestas_formulario');

    // Datos consolidados para pre-cargar el formulario de creación de contrato.
    // Directos: solo aparecen con los 7 documentos obligatorios subidos.
    // Indirectos: basta con haber llenado el formulario de registro (no cargan documentos).
    Route::get('/respuestas-ingresos/datos-contrato', function () {
        $requiredDocs = ['documento_identidad','diploma_bachiller','certificados_estudio','certificados_laborales','certificacion_eps','certificacion_pension','hoja_vida'];
        $metaPath     = storage_path('app/documentos_contratacion.json');
        $meta         = file_exists($metaPath) ? (json_decode(file_get_contents($metaPath), true) ?: []) : [];

        $respuestas = RespuestaIngreso::orderBy('nombres')->get();

        // Solo quien tiene aval vigente (los anulados quedan borrados) y todavía no tiene
        // contrato creado desde ese aval.
        $avales = BaseIngreso::whereIn('documento_identificacion', $respuestas->pluck('documento')->filter()->unique()->values())
            ->orderBy('created_at')->orderBy('id')
            ->get()
            ->keyBy('documento_identificacion');
        $conContrato = BaseIngreso::conContrato($avales->values());

        $respuestas = $respuestas->filter(function ($resp) use ($meta, $requiredDocs, $avales, $conContrato) {
            $aval = $avales->get($resp->documento);
            if (!$aval || ($conContrato[$aval->id] ?? false)) {
                return false;
            }
            if (BaseIngreso::esIndirecta($resp->documento)) {
                return true;
            }
            $subidos = array_keys($meta[$resp->documento]['archivos'] ?? []);
            return count(array_diff($requiredDocs, $subidos)) === 0;
        })->values();

        // Proceso de la requisición → Área Empresa del contrato (catálogo `area_empresa`).
        $areaPorProceso = ['ADMINISTRATIVO' => 'ADMINISTRATIVO', 'COMERCIAL' => 'COMERCIAL', 'OPERATIVO' => 'OPERACIONES'];

        return $respuestas->map(function ($resp) use ($areaPorProceso) {
            // Si la cédula pasó por varias requisiciones, se toma la del aval vigente (la más reciente).
            $candidato = \App\Models\Candidato::with([
                'requisicion.cargo',
                'requisicion.proyecto',
                'requisicion.empresa',
                'requisicion.empleador',
                'empleador',
            ])->where('identificacion', $resp->documento)
                ->orderByDesc('aval')->latest()->first();

            $ingreso = $candidato
                ? \App\Models\BaseIngreso::where('candidato_id', $candidato->id)->latest()->first()
                : null;

            $req = $candidato?->requisicion;

            // Sede: la del aval (editable en Avales); si no, la de la requisición; si la
            // requisición es antigua y no la tiene, la única sede de su ciudad que atiende su
            // proyecto. La regional sale de esa sede.
            $sede = null;
            if ($ingreso?->lugar_trabajo) {
                $sede = DB::table('sedes')->where('nombre', $ingreso->lugar_trabajo)->first(['nombre', 'regional_id'])
                    ?? (object) ['nombre' => $ingreso->lugar_trabajo, 'regional_id' => null];
            } elseif ($req?->sede_id) {
                $sede = DB::table('sedes')->where('id', $req->sede_id)->first(['nombre', 'regional_id']);
            } elseif ($req?->ciudad_id && $req?->proyecto_id) {
                $sedesReq = DB::table('sedes')
                    ->where('id_ciudad', $req->ciudad_id)
                    ->where(fn ($q) => $q->where('proyecto_id', $req->proyecto_id)
                        ->orWhereIn('id', DB::table('proyecto_sede')->where('proyecto_id', $req->proyecto_id)->select('sede_id')))
                    ->get(['nombre', 'regional_id']);
                $sede = $sedesReq->count() === 1 ? $sedesReq->first() : null;
            }

            $fechaIngreso = $ingreso?->fecha_programacion_ingreso ?? $req?->fecha_ingreso;

            return [
                'documento'                => $resp->documento,
                'nombres'                  => $resp->nombres,
                'apellidos'                => $resp->apellidos,
                'correo'                   => $resp->correo,
                // Seguridad social desde respuesta
                'lps_afiliado'             => $resp->eps,
                'fondo_pensiones'          => $resp->afp,
                'fondo_cesantias'          => $resp->fondo_cesantias,
                'ciudad'                   => $resp->ciudad,
                // Datos laborales desde candidato
                'tipo_vinculacion'         => $ingreso?->tipo_vinculacion ?: $candidato?->tipo_vinculacion,
                'arl'                      => $candidato?->arl,
                'caja_compensacion'        => $candidato?->caja_compensacion,
                'salario'                  => $candidato?->salario_basico,
                'auxilio_transporte_legal' => $candidato?->auxilio_transporte,
                'otrosi_variable'          => $candidato?->otrosi_variable,
                'auxilio_rodamiento'       => $candidato?->auxilio_rodamiento,
                'auxilio_comunicacion'     => $candidato?->auxilio_comunicacion,
                'auxilio_alimentacion'     => $candidato?->auxilio_alimentacion,
                // Desde requisición (vía candidato)
                'cargo'                    => $req?->cargo?->nombre,
                'empresa'                  => $req?->empresa?->nombre,
                'cliente_proyecto'         => $req?->proyecto?->nombre,
                'empleador'                => $ingreso?->empleador ?: $candidato?->empleadorNombre(),
                'jefe_inmediato'           => $ingreso?->lider_inmediato ?: $req?->responsable,
                'area_empresa'             => $areaPorProceso[mb_strtoupper((string) $req?->proceso)] ?? null,
                'requisicion'              => $req?->nro_identificacion_proceso,
                'fotografia'               => $resp->fotografia ?: $candidato?->fotografia,
                // Desde base de ingresos (aval), con respaldo en la requisición
                'sede'                     => $sede?->nombre,
                'regional_id'              => $req?->regional_id ?: $sede?->regional_id,
                'fecha_ingreso'            => $fechaIngreso
                    ? \Carbon\Carbon::parse($fechaIngreso)->format('Y-m-d')
                    : null,
            ];
        });
    })->middleware('permiso:administrativo.admin_contratos.ver_crear_contratos');

    // Documentos de contratación por candidato (admin)
    Route::get('/documentos-contratacion/{documento}', function ($documento) {
        $metaPath = storage_path('app/documentos_contratacion.json');
        if (!file_exists($metaPath)) return response()->json(null);
        $meta = json_decode(file_get_contents($metaPath), true) ?: [];
        return response()->json($meta[$documento] ?? null);
    })->middleware('permiso:administrativo.admin_contratos.respuestas_formulario');

    Route::get('/documentos-contratacion/{documento}/{tipo}/download', function ($documento, $tipo, Request $request) {
        $metaPath = storage_path('app/documentos_contratacion.json');
        abort_unless(file_exists($metaPath), 404);
        $meta    = json_decode(file_get_contents($metaPath), true) ?: [];
        $archivo = $meta[$documento]['archivos'][$tipo] ?? null;
        abort_unless($archivo, 404);
        abort_unless(Storage::disk('local')->exists($archivo['ruta']), 404);
        $filePath = Storage::disk('local')->path($archivo['ruta']);
        if ($request->boolean('inline')) {
            return response()->file($filePath, [
                'Content-Disposition' => 'inline; filename="' . $archivo['nombre_original'] . '"',
            ]);
        }
        return response()->download($filePath, $archivo['nombre_original']);
    })->middleware('permiso:administrativo.admin_contratos.respuestas_formulario');

    Route::delete('/documentos-contratacion/{documento}/{tipo}', function ($documento, $tipo) {
        $metaPath = storage_path('app/documentos_contratacion.json');
        if (!file_exists($metaPath)) return response()->json(['message' => 'No encontrado.'], 404);
        $meta = json_decode(file_get_contents($metaPath), true) ?: [];
        if (!isset($meta[$documento]['archivos'][$tipo])) {
            return response()->json(['message' => 'Documento no encontrado.'], 404);
        }
        Storage::disk('local')->delete($meta[$documento]['archivos'][$tipo]['ruta']);
        unset($meta[$documento]['archivos'][$tipo]);
        file_put_contents($metaPath, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        return response()->json(null, 204);
    })->middleware(PermisoDenegado::middleware('eliminar', 'administrativo.admin_contratos.respuestas_formulario'));

    Route::delete('/respuestas-ingresos/{id}', function ($id) {
        $respuesta = RespuestaIngreso::find($id);
        if (!$respuesta) {
            return response()->json(['message' => 'Respuesta no encontrada.'], 404);
        }
        $respuesta->delete();
        return response()->json(null, 204);
    })->middleware(PermisoDenegado::middleware('eliminar', 'administrativo.admin_contratos.respuestas_formulario'));

    }); // fin Selección / Administración de Contratos
});

// Resuelve el token cifrado del link de carga de documentos
Route::get('/carga-documentos/resolve-token', function (Request $request) {
    try {
        $documento = Crypt::decryptString(urldecode($request->query('token', '')));
        $ingreso   = BaseIngreso::where('documento_identificacion', $documento)->latest()->first();
        return response()->json([
            'documento' => $documento,
            'nombre'    => $ingreso?->nombre_completo ?? '',
            'correo'    => $ingreso?->correo ?? '',
            'empresa'   => \App\Services\EmpresaDelProceso::deCedula($documento),
        ]);
    } catch (\Exception) {
        return response()->json(['error' => 'Token inválido.'], 400);
    }
});

// Carga pública de documentos de contratación (candidato sube sus propios archivos)
Route::post('/documentos-contratacion/upload', function (Request $request) {
    $request->validate([
        'documento' => 'required|string|max:40',
        'tipo'      => 'required|string|max:120',
        'archivo'   => 'required|file|max:10240',
        'evento'    => 'nullable|string|max:20',
        'nombre'    => 'nullable|string|max:150',
    ]);

    $documento = $request->input('documento');
    $tipo      = $request->input('tipo');
    $evento    = $request->input('evento');
    $file      = $request->file('archivo');
    $ext       = $file->getClientOriginalExtension() ?: 'pdf';
    $dirSafe   = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $documento);
    $tipSafe   = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $tipo);
    $dir       = $evento
        ? "documentos_contratacion/{$dirSafe}/eventos/" . preg_replace('/[^a-zA-Z0-9_\-]/', '_', $evento)
        : "documentos_contratacion/{$dirSafe}";
    $path      = $file->storeAs($dir, "{$tipSafe}.{$ext}", 'local');

    $metaPath = storage_path('app/documentos_contratacion.json');
    $meta     = file_exists($metaPath) ? (json_decode(file_get_contents($metaPath), true) ?: []) : [];

    if (!isset($meta[$documento])) {
        $meta[$documento] = ['documento' => $documento, 'archivos' => [], 'created_at' => now()->toDateTimeString()];
    }
    $archivo = [
        'ruta'            => $path,
        'nombre_original' => $file->getClientOriginalName(),
        'uploaded_at'     => now()->toDateTimeString(),
    ];
    if ($request->filled('nombre')) {
        $archivo['nombre'] = $request->input('nombre');
    }
    if ($evento) {
        $meta[$documento]['archivos_eventos'][$evento][$tipo] = $archivo;
    } else {
        $meta[$documento]['archivos'][$tipo] = $archivo;
    }
    $meta[$documento]['updated_at'] = now()->toDateTimeString();

    file_put_contents($metaPath, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    // Enviar correo de completado cuando todos los documentos obligatorios estén subidos (solo una vez)
    $requiredDocs = ['documento_identidad','diploma_bachiller','certificados_estudio','certificados_laborales','certificacion_eps','certificacion_pension','hoja_vida'];
    $uploaded     = array_keys($meta[$documento]['archivos'] ?? []);
    $allDone      = count(array_diff($requiredDocs, $uploaded)) === 0;

    if ($allDone && empty($meta[$documento]['email_completado_enviado'])) {
        $ingreso = BaseIngreso::where('documento_identificacion', $documento)->latest()->first();
        if ($ingreso && $ingreso->correo) {
            try {
                $primerNombre = explode(' ', trim($ingreso->nombre_completo))[0] ?? $ingreso->nombre_completo;
                Mail::to($ingreso->correo)->send(new DocumentosCompletadosMail($primerNombre, $documento));
                $meta[$documento]['email_completado_enviado'] = true;
                file_put_contents($metaPath, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
            } catch (\Exception $e) {
                Log::error('Error enviando correo de documentos completados: ' . $e->getMessage());
            }
        }
    }

    return response()->json(['message' => 'Documento subido correctamente.'], 201);
});

// Prefill público del formulario de registro usando token (cédula cifrada)
Route::get('/registro-nuevos-ingresos/prefill', function (Request $request) {
    try {
        $cedula  = Crypt::decryptString(urldecode($request->query('token', '')));
        $ingreso = BaseIngreso::where('documento_identificacion', $cedula)->latest()->first();
        if (!$ingreso) return response()->json(null, 404);

        $partes    = preg_split('/\s+/', trim($ingreso->nombre_completo ?? ''), 2);
        $nombres   = $partes[0] ?? '';
        $apellidos = $partes[1] ?? '';

        return response()->json([
            'documento' => $ingreso->documento_identificacion,
            'nombres'   => $nombres,
            'apellidos' => $apellidos,
            'correo'    => $ingreso->correo ?? '',
            'celular'   => $ingreso->telefono ?? '',
            // "Ciudad de Residencia" del formulario: la que registró el candidato, nunca
            // la ciudad donde labora (base_ingresos.ciudad).
            'ciudad'    => mb_strtoupper(
                $ingreso->ciudad_residencia
                    ?? \App\Models\Candidato::with('ciudadResidencia')->find($ingreso->candidato_id)?->ciudadResidencia?->nombre
                    ?? '',
                'UTF-8'
            ),
            'empresa'   => \App\Services\EmpresaDelProceso::deCedula($cedula),
        ]);
    } catch (\Exception) {
        return response()->json(null, 400);
    }
});

// Registro público de nuevos ingresos
Route::post('/registro-nuevos-ingresos/submit', function (Request $request) {
    $data = $request->validate([
        'documento'               => 'required|string|max:40',
        'nombres'                 => 'required|string|max:200',
        'apellidos'               => 'required|string|max:200',
        'fecha_nacimiento'        => 'required|date',
        'lugar_nacimiento'        => 'required|string|max:200',
        'estado_civil'            => 'required|string|max:50',
        'numero_hijos'            => 'required|string|max:10',
        'rh'                      => 'required|string|max:10',
        'nivel_escolaridad'       => 'required|string|max:100',
        'profesion'               => 'required|string|max:150',
        'ciudad'                  => 'required|string|max:150',
        'barrio'                  => 'required|string|max:150',
        'direccion'               => 'required|string|max:250',
        'estrato'                 => 'required|string|max:10',
        'correo'                  => 'required|email|max:180',
        'celular'                 => 'required|string|max:30',
        'emergencia_nombre'       => 'required|string|max:200',
        'emergencia_telefono'     => 'required|string|max:30',
        'emergencia_parentesco'   => 'required|string|max:100',
        'eps'                     => 'required|string|max:150',
        'afp'                     => 'required|string|max:150',
        'fondo_cesantias'         => 'required|string|max:150',
        'talla_camisa'            => 'required|string|max:20',
        'talla_pantalon'          => 'required|string|max:20',
        'talla_zapatos'           => 'required|string|max:20',
        'fotografia'              => 'nullable|image|max:5120',
    ]);

    // El correo y el celular no pueden ser de otra persona (reenviar el formulario con la
    // misma cédula sí).
    if ($msg = \App\Services\IdentidadUnica::correoDeOtraPersona($data['correo'], $data['documento'])) {
        throw \Illuminate\Validation\ValidationException::withMessages(['correo' => $msg]);
    }
    if ($msg = \App\Services\IdentidadUnica::telefonoDeOtraPersona($data['celular'], $data['documento'])) {
        throw \Illuminate\Validation\ValidationException::withMessages(['celular' => $msg]);
    }

    if ($request->hasFile('fotografia')) {
        $data['fotografia'] = $request->file('fotografia')->store('respuestas-ingreso/fotos', 'public');
    } else {
        unset($data['fotografia']);
    }

    RespuestaIngreso::updateOrCreate(
        ['documento' => $data['documento']],
        $data
    );

    // Solo los directos cargan documentos de contratación; los indirectos quedan listos para
    // contrato con este formulario (ver /respuestas-ingresos/datos-contrato).
    if (!BaseIngreso::esIndirecta($data['documento'])) {
        try {
            Mail::to($data['correo'])->send(
                new CargaDocumentosMail($data['nombres'] . ' ' . $data['apellidos'], $data['documento'])
            );
        } catch (\Exception $e) {
            Log::error('Error enviando correo de carga de documentos: ' . $e->getMessage());
        }
    }

    return response()->json(['message' => 'Información registrada con éxito.'], 201);
});
