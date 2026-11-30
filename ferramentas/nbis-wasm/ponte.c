/*
 * Ponte SISTEN ↔ NBIS (NIST Biometric Image Software 5.0.0, domínio público).
 *
 * Expõe ao WebAssembly só o que a assinatura biométrica precisa, sem arquivos
 * nem stdout: a imagem entra como buffer de cinza 8 bits e as minúcias saem
 * como inteiros (x, y, θ, q) no formato "NIST internal" que o bozorth3 espera
 * — o mesmo que o executável `mindtct` grava em .xyt sem a opção -m1.
 *
 *   sisten_nbis_extrair   mindtct  → minúcias
 *   sisten_nbis_comparar  bozorth3 → escore (≥ ~40 costuma ser o mesmo dedo)
 *   sisten_nbis_nfiq      nfiq     → 1 (ótima) … 5 (inútil)
 *
 * Para 1:N: sisten_nbis_preparar_probe uma vez e
 * sisten_nbis_comparar_com_probe para cada dedo da galeria.
 */
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <emscripten/emscripten.h>

#include <lfs.h>
#include <nfiq.h>
#include <bozorth.h>
#include <imgboost.h>

/* Globais que o executável bozorth3 define e a biblioteca usa (bozorth.h). */
int m1_xyt = 0; /* minúcias em "NIST internal", não M1 */
int max_minutiae = DEFAULT_BOZORTH_MINUTIAE;
int min_computable_minutiae = MIN_COMPUTABLE_BOZORTH_MINUTIAE;
int verbose_main = 0;
int verbose_load = 0;
int verbose_bozorth = 0;
int verbose_threshold = 0;
FILE *errorfp = NULL;

static void garantir_errorfp(void) {
  if (errorfp == NULL) errorfp = stderr;
}

/* Copia o buffer de entrada: o mindtct/nfiq podem escrever nele. */
static unsigned char *copiar(const unsigned char *src, int n) {
  unsigned char *dst = (unsigned char *)malloc((size_t)n);
  if (dst) memcpy(dst, src, (size_t)n);
  return dst;
}

/*
 * Extrai as minúcias. `realce` ≠ 0 estica o histograma antes (como o -b do
 * mindtct). `saida` recebe 4 inteiros por minúcia (x, y, θ, q) até
 * `max` minúcias. Devolve quantas foram encontradas (pode ser > max: só as
 * primeiras `max` são escritas) ou um código negativo de erro do NBIS.
 */
EMSCRIPTEN_KEEPALIVE
int sisten_nbis_extrair(const unsigned char *cinza, int w, int h, int ppi,
                        int realce, int *saida, int max) {
  MINUTIAE *minutiae = NULL;
  int *quality_map = NULL, *direction_map = NULL, *low_contrast_map = NULL;
  int *low_flow_map = NULL, *high_curve_map = NULL;
  int map_w, map_h, bw, bh, bd, ret, i, n;
  unsigned char *bdata = NULL;
  double ppmm = (ppi > 0 ? ppi : DEFAULT_PPI) / (double)MM_PER_INCH;
  unsigned char *idata;

  idata = copiar(cinza, w * h);
  if (!idata) return -1001;
  /* Mesmo realce da opção -b do executável mindtct. */
  if (realce) trim_histtails_contrast_boost(idata, w, h);

  ret = get_minutiae(&minutiae, &quality_map, &direction_map,
                     &low_contrast_map, &low_flow_map, &high_curve_map,
                     &map_w, &map_h, &bdata, &bw, &bh, &bd,
                     idata, w, h, 8, ppmm, &lfsparms_V2);
  free(idata);
  if (ret) return ret < 0 ? ret : -ret;

  n = minutiae->num;
  for (i = 0; i < n && i < max; i++) {
    int ox, oy, ot;
    MINUTIA *m = minutiae->list[i];
    lfs2nist_minutia_XYT(&ox, &oy, &ot, m, bw, bh);
    saida[i * 4 + 0] = ox;
    saida[i * 4 + 1] = oy;
    saida[i * 4 + 2] = ot;
    saida[i * 4 + 3] = sround(m->reliability * 100.0);
  }

  free_minutiae(minutiae);
  free(quality_map);
  free(direction_map);
  free(low_contrast_map);
  free(low_flow_map);
  free(high_curve_map);
  free(bdata);
  return n;
}

/* Monta a estrutura podada do bozorth3 (as 150 minúcias de maior qualidade). */
static struct xyt_struct *montar(const int *xytq, int n) {
  struct xytq_struct *q;
  struct xyt_struct *s;
  int i;
  if (n > MAX_FILE_MINUTIAE) n = MAX_FILE_MINUTIAE;
  q = (struct xytq_struct *)malloc(sizeof(struct xytq_struct));
  if (!q) return NULL;
  q->nrows = n;
  for (i = 0; i < n; i++) {
    q->xcol[i] = xytq[i * 4 + 0];
    q->ycol[i] = xytq[i * 4 + 1];
    q->thetacol[i] = xytq[i * 4 + 2];
    q->qualitycol[i] = xytq[i * 4 + 3];
  }
  s = bz_prune(q, 0);
  free(q);
  return s;
}

/* Comparação 1:1. Devolve o escore (0 se alguma tiver minúcias de menos). */
EMSCRIPTEN_KEEPALIVE
int sisten_nbis_comparar(const int *a, int na, const int *b, int nb) {
  struct xyt_struct *pa, *pb;
  int escore = 0;
  garantir_errorfp();
  if (na < min_computable_minutiae || nb < min_computable_minutiae) return 0;
  pa = montar(a, na);
  pb = montar(b, nb);
  if (pa && pb) escore = bozorth_main(pa, pb);
  free(pa);
  free(pb);
  return escore;
}

/* 1:N — a probe fica preparada nas tabelas globais do bozorth3. */
static struct xyt_struct *probe_atual = NULL;
static int probe_len = 0;

EMSCRIPTEN_KEEPALIVE
int sisten_nbis_preparar_probe(const int *a, int na) {
  garantir_errorfp();
  free(probe_atual);
  probe_atual = NULL;
  probe_len = 0;
  if (na < min_computable_minutiae) return 0;
  probe_atual = montar(a, na);
  if (!probe_atual) return -1;
  probe_len = bozorth_probe_init(probe_atual);
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int sisten_nbis_comparar_com_probe(const int *b, int nb) {
  struct xyt_struct *pb;
  int escore = 0;
  if (!probe_atual || nb < min_computable_minutiae) return 0;
  pb = montar(b, nb);
  if (pb) escore = bozorth_to_gallery(probe_len, probe_atual, pb);
  free(pb);
  return escore;
}

/* NFIQ 1: devolve 1..5 e grava a confiança da rede neural em *conf. */
EMSCRIPTEN_KEEPALIVE
int sisten_nbis_nfiq(const unsigned char *cinza, int w, int h, int ppi,
                     float *conf) {
  int nfiq = 0, optflag = 0, ret;
  float c = 0.0f;
  unsigned char *idata = copiar(cinza, w * h);
  if (!idata) return -1001;
  ret = comp_nfiq(&nfiq, &c, idata, w, h, 8, ppi > 0 ? ppi : DEFAULT_PPI,
                  &optflag);
  free(idata);
  if (ret < 0) return ret;
  if (conf) *conf = c;
  return nfiq;
}
