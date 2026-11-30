#!/usr/bin/env bash
# Compila o NBIS (NIST, domínio público) para WebAssembly e gera
# supabase/functions/_shared/nbis/nbis.mjs — um ES module com o .wasm embutido
# (SINGLE_FILE), importado pela Edge Function `biometria` e, por import
# dinâmico, pelas telas de biometria do app.
#
# Não roda no build do app nem no deploy: o .mjs gerado é versionado. Rode de
# novo só para trocar a versão do NBIS ou do Emscripten, ou mudar a ponte.c.
#
# Requisitos: emcc no PATH (Emscripten 3.1.74), curl, unzip, sha256sum.
#   Linux/WSL:  source ~/emsdk/emsdk_env.sh && ferramentas/nbis-wasm/build.sh
#   Docker:     docker run --rm -v "$PWD":/src -w /src emscripten/emsdk:3.1.74 \
#                 ferramentas/nbis-wasm/build.sh
set -euo pipefail

NBIS_URL="https://nigos.nist.gov/nist/nbis/nbis_v5_0_0.zip"
NBIS_SHA256="0adf8ab0f6b0e4208de50ca00ba21d3d77112ecd66288757ddfed21f6bee92c3"

AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
SAIDA="$RAIZ/supabase/functions/_shared/nbis"
TRAB="${NBIS_TRAB:-$(mktemp -d)}"

mkdir -p "$TRAB" "$SAIDA"
ZIP="$TRAB/nbis_v5_0_0.zip"
if [ ! -f "$ZIP" ]; then
  echo "Baixando NBIS 5.0.0…"
  curl -sSL --fail -o "$ZIP" "$NBIS_URL"
fi
echo "$NBIS_SHA256  $ZIP" | sha256sum -c -
[ -d "$TRAB/Rel_5.0.0" ] || unzip -q -o "$ZIP" -d "$TRAB"
N="$TRAB/Rel_5.0.0"

# an2k.h vem de um modelo que o setup.sh do NBIS preenche; só o diretório de
# dados em tempo de execução muda, e não usamos arquivos.
GERADOS="$TRAB/gerados"
mkdir -p "$GERADOS"
sed 's,SED_INSTALL_DATA_DIR_STRING,/nbis,' < "$N/an2k/include/an2k.h.src" > "$GERADOS/an2k.h"

# Fontes: mindtct (minúcias), bozorth3 (comparação), nfiq (qualidade) e o que
# eles chamam — rede neural do pcasys (runmlp2) e utilitários do commonnbis.
# Fora: to_type9.c (grava registro ANSI/NIST tipo 9, exige a biblioteca an2k).
MINDTCT=()
for f in "$N"/mindtct/src/lib/mindtct/*.c; do
  case "$(basename "$f")" in to_type9.c) ;; *) MINDTCT+=("$f") ;; esac
done
FONTES=(
  "${MINDTCT[@]}"
  "$N"/bozorth3/src/lib/bozorth3/*.c
  "$N"/nfiq/src/lib/nfiq/*.c
  "$N"/pcasys/src/lib/mlp/runmlp.c
  "$N"/pcasys/src/lib/mlp/mlpcla.c
  "$N"/pcasys/src/lib/mlp/acs.c
  "$N"/commonnbis/src/lib/cblas/sgemv.c
  "$N"/commonnbis/src/lib/cblas/lsame.c
  "$N"/commonnbis/src/lib/cblas/xerbla.c
  "$N"/commonnbis/src/lib/util/*.c
  "$N"/imgtools/src/lib/image/imgboost.c
  "$AQUI/ponte.c"
)

INCLUDES=("-I$GERADOS")
for d in "$N"/*/include; do INCLUDES+=("-I$d"); done

# O NBIS é C antigo: declarações implícitas e `int` implícito, que o clang
# atual trata como erro. -std=gnu89 aceita como o gcc da época.
CFLAGS=(-O3 -DNDEBUG -std=gnu89 -w -D__NBISLE__)

EXPORTS='["_malloc","_free","_sisten_nbis_extrair","_sisten_nbis_comparar","_sisten_nbis_preparar_probe","_sisten_nbis_comparar_com_probe","_sisten_nbis_nfiq"]'

echo "Compilando…"
emcc "${CFLAGS[@]}" "${INCLUDES[@]}" "${FONTES[@]}" \
  -o "$SAIDA/nbis.mjs" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=criarNbis \
  -sSINGLE_FILE=1 -sENVIRONMENT=web,worker \
  -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1 \
  -sINITIAL_MEMORY=67108864 -sSTACK_SIZE=4194304 \
  -sERROR_ON_UNDEFINED_SYMBOLS=1 \
  -sEXPORTED_FUNCTIONS="$EXPORTS" \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","HEAPF32"]'

# Cabeçalho de origem (o arquivo é gerado; não editar à mão).
{
  echo "// GERADO por ferramentas/nbis-wasm/build.sh — não editar."
  echo "// NBIS 5.0.0 (NIST, domínio público) sha256 $NBIS_SHA256"
  echo "// Emscripten $(emcc --version | head -1 | sed 's/.*) //')"
  cat "$SAIDA/nbis.mjs"
} > "$SAIDA/nbis.mjs.tmp" && mv "$SAIDA/nbis.mjs.tmp" "$SAIDA/nbis.mjs"

ls -la "$SAIDA/nbis.mjs"
echo "OK"
