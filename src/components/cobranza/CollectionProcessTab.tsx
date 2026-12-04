import FacturasDelDeal from './FacturasDelDeal';

interface Props {
  projectCode: string;
}

// Pestaña Cobranza de un proyecto: las facturas cuelgan de un deal, así que muestra la facturación del deal al que pertenece el proyecto
// (el asignado y, si no, el vinculado); las facturas etiquetadas con este proyecto traen su código, y las nuevas arrancan etiquetadas con él.
export default function CollectionProcessTab({ projectCode }: Props) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto p-6">
        <FacturasDelDeal projectCode={projectCode} />
      </div>
    </div>
  );
}
