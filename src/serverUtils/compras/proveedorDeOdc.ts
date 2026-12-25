// E4: el proveedor de una ODC, buscado en el catálogo por su nombre exacto (o un solo parecido).
// La regla vive en src/lib/compras/odcReglas.ts (elegirProveedor); aquí solo se trae el catálogo.
import { Suppliers } from '../../../server/compat';
import { elegirProveedor } from '../../lib/compras/odcReglas';

export async function buscarProveedorDeOdc(nombreOdc: string | null | undefined) {
  const { records } = await Suppliers.findAll({
    fields: ['supplierName', 'email', 'contactName', 'accessToken', 'portalPassword'],
    limit: 10000,
  });
  return elegirProveedor(nombreOdc, records);
}
