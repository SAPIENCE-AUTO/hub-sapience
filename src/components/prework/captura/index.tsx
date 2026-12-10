// El componente de captura de cada tipo de paso del catálogo (src/lib/prework/tipos.ts). PreworkMisionPage elige por `paso.tipo`.
import type { Paso, RespuestaPaso } from '@/lib/prework/tipos';
import { Escala } from './Escala';
import { Foto } from './Foto';
import { Opciones } from './Opciones';
import { Ordenar } from './Ordenar';
import { Texto } from './Texto';
import { Video } from './Video';
import { Voz } from './Voz';

export function Captura({ paso, valor, onChange, error, token }: { paso: Paso; valor: RespuestaPaso | undefined; onChange: (v: RespuestaPaso | undefined) => void; error?: string; token: string }) {
  switch (paso.tipo) {
    case 'foto': return <Foto paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'voz': return <Voz paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'video': return <Video paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'texto': return <Texto paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'escala': return <Escala paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'opciones': return <Opciones paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
    case 'ordenar': return <Ordenar paso={paso} valor={valor} onChange={onChange} error={error} token={token} />;
  }
}
