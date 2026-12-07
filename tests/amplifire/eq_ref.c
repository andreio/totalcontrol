/* eq_ref.c - the pedal's equalisers from the firmware's C twins, for tests/amplifire/eq.test.ts.
 * Built and run by eq_ref.mjs (which says how); the test itself reads eq_ref.json only.
 *
 * It takes in ~/projects/amplifire-nam's ref/fx_cab/fx_cab.c whole, and with it
 * ref/fx_eq/fx_eq.c: the engine of the pre-EQ, the post-EQ and the cabinet's EQ with their
 * tables of bands, on the shared designs of ref/common/fxlib_eq.c. A case sets a block's
 * parameters as the control plane does, lets the block design and glide until it is at rest,
 * and prints the response of the cascade the signal then runs through, from its coefficient
 * words as they are (32-bit floats), in doubles.
 *
 * Commands on stdin, one a line:
 *   f HZ ...            the frequencies of every response that follows
 *   eq pre|post|cab     a block, every band flat
 *   p ID RAW STEP       its parameter ID: the raw value and the schema's step
 *   run                 prints the block's response: "db ..." in dB
 *   svf TYPE HZ Q DB    one section of the plain design (fxlib_eq_svf; TYPE is FXLIB_EQ_...)
 *                       added to a cascade of its own (the amp's tone section)
 *   tone                prints that cascade's response and empties it
 */
#include <complex.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "fx_cab.c"

#define MAXF 256
static double freqs[MAXF];
static int nf;

/* One section's transfer function at z, from the recurrence of fxlib_svf_tick itself
 * (ref/common/fxlib_filt.h), whatever gk, gd and g are:
 *   H = m0 + gd (m1 (z + 1)(z - 1) + m2 g (z + 1)^2) / ((z - 1)^2 + 2 gd gk (z - 1) + 2 gd g (z + 1)) */
static double complex section(const fxlib_svf_coef_t *c, double complex z)
{
    double complex q = z - 1.0, p = z + 1.0;
    double gk = c->gk, gd = c->gd, g = c->g;
    double complex num = gd * ((double)c->m1 * p * q + (double)c->m2 * g * p * p);
    double complex den = q * q + 2.0 * gd * gk * q + 2.0 * gd * g * p;

    return (double)c->m0 + num / den;
}

static void print(const fxlib_svf_coef_t *c, int n)
{
    printf("db");
    for (int i = 0; i < nf; i++) {
        double w = 2.0 * M_PI * freqs[i] / 48000.0;
        double complex z = cexp(I * w), h = 1.0;
        for (int s = 0; s < n; s++)
            h *= section(&c[s], z);
        printf(" %.6f", 20.0 * log10(cabs(h)));
    }
    printf("\n");
}

int main(void)
{
    static fx_eq_t e;
    static fxlib_svf_coef_t tone[16];
    char line[4096], id[64];
    int have = 0, nt = 0;

    while (fgets(line, sizeof line, stdin)) {
        if (line[0] == 'f' && line[1] == ' ') {
            char *s = line + 2, *end;
            for (nf = 0; nf < MAXF; nf++) {
                double v = strtod(s, &end);
                if (end == s) break;
                freqs[nf] = v;
                s = end;
            }
        } else if (!strncmp(line, "eq ", 3)) {
            if (!strncmp(line + 3, "pre", 3)) fx_preeq_init(&e);
            else if (!strncmp(line + 3, "post", 4)) fx_posteq_init(&e);
            else if (!strncmp(line + 3, "cab", 3)) fx_cab_eq_init(&e);
            else { fprintf(stderr, "no such block: %s", line); return 1; }
            have = 1;
        } else if (line[0] == 'p' && line[1] == ' ') {
            int raw, p;
            double step;
            if (!have || sscanf(line + 2, "%63s %d %lf", id, &raw, &step) != 3 || (p = place(&e, id)) < 0) {
                fprintf(stderr, "not a parameter of the block: %s", line);
                return 1;
            }
            e.val[p] = raw;
            e.scale[p] = (float)step;
        } else if (!strncmp(line, "run", 3)) {
            long calls = 0;
            for (int p = 0; p < e.np; p++)
                fx_eq_ctl(&e, p);
            do {                                /* the block asks to be called until it is at rest */
                e.touched = 0;
                fx_eq_ctl(&e, 0);
            } while (e.touched && ++calls < 1000000);
            if (e.touched) { fprintf(stderr, "the block does not come to rest\n"); return 1; }
            print(e.cf, e.n);
        } else if (!strncmp(line, "svf ", 4)) {
            int type;
            double f, q, db;
            if (sscanf(line + 4, "%d %lf %lf %lf", &type, &f, &q, &db) != 4 || nt >= 16) return 1;
            fxlib_eq_svf(&tone[nt++], type, (float)f, (float)q, (float)db);
        } else if (!strncmp(line, "tone", 4)) {
            print(tone, nt);
            nt = 0;
        }
    }
    return 0;
}
