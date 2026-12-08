"""Prepara el archivo que lee server/scripts/cargar-historico-management.ts a partir del Excel del histórico de pagos de management (2024 y 2025).

Uso: python3 server/scripts/historico-management-desde-excel.py <excel.xlsx> <archivo.json>

El Excel es el que se armó con Sergio a partir de los dos de Monday: la hoja «Asignar proyectos» (a qué proyecto del Hub va cada proyecto del Excel; los que no
tienen proyecto se quedan fuera) y la hoja «Detalle» (qué se le pagó a cada persona en cada proyecto, sin IVA). Dos proyectos del Excel que se ligaron al mismo
proyecto del Hub salen sumados. El archivo que sale trae nombres y montos reales: NO se guarda en el repositorio.
"""
import openpyxl, json, sys, warnings
from collections import OrderedDict
warnings.filterwarnings("ignore")
ruta, salida = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(ruta, data_only=True)

asignar = OrderedDict()
ws = wb["Asignar proyectos"]
for r in range(2, ws.max_row + 1):
    v = [c.value for c in ws[r]]
    if v[1] is None: continue
    asignar[(v[0], v[1])] = {"hub": (v[6] or "").strip(), "presupuesto": v[3] or 0, "parte": v[7] if v[7] is not None else 1}

detalle = {}
d = wb["Detalle"]
for r in range(2, d.max_row + 1):
    v = [c.value for c in d[r]]
    if not v[0]: continue
    detalle.setdefault((v[0], v[1]), []).append({"persona": v[4], "tipo": v[5], "monto": v[9] or 0})

repartos = OrderedDict()
problemas = []
for (anio, excel), a in asignar.items():
    if not a["hub"]:
        continue  # sin proyecto en el Hub: se queda fuera
    if abs(a["parte"] - 1) > 1e-9:
        problemas.append(f"{anio} {excel}: parte distinta de 100 % (no soportado en esta carga)"); continue
    clave = a["hub"]
    rep = repartos.setdefault(clave, {"proyectoHub": clave, "origen": [], "presupuesto": 0, "personas": OrderedDict()})
    rep["origen"].append(f"{anio} {excel}")
    rep["presupuesto"] = round(rep["presupuesto"] + a["presupuesto"], 2)
    for fila in detalle.get((anio, excel), []):
        if fila["tipo"] == "Sin asignar":
            continue
        externo = fila["tipo"] == "Externa"
        p = rep["personas"].setdefault(fila["persona"], {"nombre": fila["persona"], "externo": externo, "monto": 0})
        if p["externo"] != externo: problemas.append(f"{fila['persona']}: aparece como usuario y como externa")
        p["monto"] = round(p["monto"] + fila["monto"], 2)

salida_json = {"repartos": [{**r, "personas": list(r["personas"].values())} for r in repartos.values()]}
json.dump(salida_json, open(salida, "w"), ensure_ascii=False, indent=1)
print("proyectos del Hub en el archivo:", len(salida_json["repartos"]))
print("problemas:", problemas or "ninguno")
