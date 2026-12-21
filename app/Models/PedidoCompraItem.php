<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PedidoCompraItem extends Model
{
    protected $table = 'pedido_compra_items';

    protected $fillable = [
        'pedido_compra_id',
        'producto',
        'genero',
        'talla',
        'tipo_producto_id',
        'cantidad',
        'estado_revision',
        'observacion',
        'seriales',
        'orden_compra_id',
    ];

    /** Categoría de tipos_producto cuyos productos se piden con género y talla. */
    public const CATEGORIA_DOTACION = 'Dotación';

    /**
     * Tallas por género para pedir dotación. Las de mujer son las del inventario de dotación
     * ("10 (M)"); N/A es para lo que no tiene talla (carnet, gorra). Igual en PedidosCrud.jsx.
     */
    public const TALLAS_POR_GENERO = [
        'Masculino' => ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'],
        'Femenino'  => ['6 (XS)', '8 (S)', '10 (M)', '12 (L)', '14 (XL)', '16 (2XL)', '18 (3XL)', '20 (4XL)'],
        'N/A'       => ['N/A'],
    ];

    /** "Jean · Femenino · T:10 (M)", o solo el nombre si el producto no lleva talla. */
    public function descripcion(): string
    {
        $nombre = $this->tipoProducto?->nombre ?? $this->producto;

        return $this->talla ? "{$nombre} · {$this->genero} · T:{$this->talla}" : $nombre;
    }

    public function pedido()
    {
        return $this->belongsTo(PedidoCompra::class, 'pedido_compra_id');
    }

    public function tipoProducto()
    {
        return $this->belongsTo(TipoProducto::class);
    }

    public function ordenCompra()
    {
        return $this->belongsTo(OrdenCompra::class);
    }
}
