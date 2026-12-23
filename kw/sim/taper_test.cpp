// The TAPER cycle: runs the real modeTurn() cut out of h5.ino (see taper_test.sh) on simple stepper stubs.
// Checks that no pass ever cuts below the taper, that the last one is on it, also with PAUSE and a feed change half way.
// "From a bar" (steps): the material is simulated, no pass may take more than the depth per pass and no stairs may stay.
#include <cmath>
#include <climits>
#include <cstdio>
#include <algorithm>
#include <vector>
using std::min; using std::max;
enum { MODE_TURN = 4, MODE_FACE = 5, MODE_THREAD = 7, MODE_CONE = 3 };
#define ENCODER_STEPS_FLOAT 1200.0
#define SAFE_DISTANCE_DU 5000
struct Axis { long pos, leftStop, rightStop, origin; double motorSteps, screwPitch; bool movingManually; long speedMax, speedManualMove, posGlobal; };
Axis z = {0, 0, 0, 0, 800, 50000, false, 0, 0, 0}, x = {0, 0, 0, 0, 800, 12500, false, 0, 0, 0};
int mode = MODE_CONE, turnPasses = 4, opSubIndex = 0, starts = 1, opDuprSign = 1;
long opIndex = 0, dupr = 2000, spindle = 0, spindleOrigin = 0, spindlePosSync = 0, spindlePosGlobal = 0, spindlePosAvg = 0, startOffset = 0, auxSafeDistance = 0;
bool auxForward = true, opIndexAdvanceFlag = false, hold = false, running = false;
float coneRatio = 0.1f;
bool kwCycleHold() { return hold; }
bool threadOut = false, ended = false;
bool kwThreadLeaving(bool done = false) { bool on = threadOut; if (done) threadOut = false; return on; }
void kwCycleEnd() { ended = true; }
bool kwUiActive() { return true; }
long finishDu = 1000;
float kwPassLeft(int pass, int passes, long depthDu, float) {   // the same as in kw_glue.h
  if (pass <= 0) return 1;
  if (pass >= passes) return 0;
  if (mode == MODE_THREAD) return pow(1.0 - (double) pass / passes, 1.25);
  if (finishDu > 0 && depthDu > 2 * finishDu) return 1 - pass / (float) (passes - 1) * (1 - finishDu / (float) depthDu);
  return 1 - pass / (float) passes;
}
long kwPlungeSpeed(Axis*);
bool steps = false, stalled = false;
int kwRoughPasses(int passes, long depthDu) { return !steps ? 0 : max(0, passes - (finishDu > 0 && depthDu > 2 * finishDu ? 2 : 1)); }   // the same as in kw_glue.h
bool kwThreadStalled() { return stalled; }
bool kwPassRedo() { return false; }
long stepsToDu(Axis* a, long st) { return lround(st * a->screwPitch / a->motorSteps); }
void setIsOnFromLoop(bool on) { running = on; }
void beep() {}
void mark(Axis* a) { a->leftStop -= a->pos; a->rightStop -= a->pos; a->origin += a->pos; a->pos = 0; }
void markOrigin() { mark(&z); mark(&x); spindleOrigin = spindle; spindlePosAvg = 0; }
long spindleModulo(long v) { return v % 1200; }
long posFromSpindle(Axis* a, long s, bool stops) {
  long p = lround(s * a->motorSteps / a->screwPitch / ENCODER_STEPS_FLOAT * dupr);
  if (stops) p = min(a->leftStop, max(a->rightStop, p));
  return p;
}
long spindleFromPos(Axis* a, long p) { return lround(p * a->screwPitch * ENCODER_STEPS_FLOAT / a->motorSteps / dupr); }
void step(Axis* a, long to) { if (to != a->pos) a->pos += to > a->pos ? 1 : -1; }
void stepToFinal(Axis* a, long to) { step(a, to); }
void stepToContinuous(Axis* a, long to) { step(a, to); }
long kwPlungeSpeed(Axis* a) { return 1; }
#include "modeturn.inc"

static double dia() { return -2 * (x.pos + x.origin) * x.screwPitch / x.motorSteps / 10000; }
static double zmm() { return (z.pos + z.origin) * z.screwPitch / z.motorSteps / 10000; }
static long xs(double d) { return lround(-d / 2 * 10000 * x.motorSteps / x.screwPitch); }
static long zs(double v) { return lround(v * 10000 * z.motorSteps / z.screwPitch); }

static int run(const char* name, int m, bool ext, double ratio, double z0, double z1, double d0, double d1, long feed, int trick) {
  mode = m; auxForward = ext; coneRatio = ratio; dupr = feed; opDuprSign = feed > 0 ? 1 : -1; opIndex = opSubIndex = 0; hold = false; running = true;
  spindle = spindleOrigin = spindlePosAvg = 0;
  z.origin = x.origin = 0; z.rightStop = zs(z0); z.leftStop = zs(z1); z.pos = zs(z0 - 3);
  x.pos = xs(ext ? d0 + 4 : d0 - 4); long a = xs(d0), b = xs(d1); x.rightStop = min(a, b); x.leftStop = max(a, b);
  double worst = 0, reach = -1e9, last = 0; long n = 0, heldAt = -1; bool tricked = false;
  auto want = [&](double zz) { double d = m == MODE_CONE ? d1 + (ext ? 1 : -1) * ratio * (zz - z0) : d1; return ext ? min(d, d0) : max(d, d0); };
  while (running && n++ < 40000000) {
    if (heldAt < 0) { spindle++; spindlePosAvg = spindle - spindleOrigin; }
    if (heldAt >= 0 && n - heldAt > 5000) { hold = false; heldAt = -1; }
    modeTurn(&z, &x);
    if (opSubIndex == 2 || hold) {
      double e = (dia() - want(zmm())) * (ext ? -1 : 1);       // > 0: cut too deep
      worst = max(worst, e);
      if (opIndex == turnPasses) { reach = max(reach, feed > 0 ? zmm() : -zmm()); last = max(last, fabs(dia() - want(zmm()))); }
      if (trick && !tricked && opSubIndex == 2 && opIndex == turnPasses && zmm() > (z0 + min(z1, z0 + (d0 - d1) / ratio * (ext ? 1 : -1))) / 2) { tricked = true; if (trick == 1) { hold = true; heldAt = n; } else { dupr = feed / 2; markOrigin(); } }
    }
  }
  bool out = m == MODE_CONE && (ext ? d1 + ratio * (z1 - z0) > d0 : d1 - ratio * (z1 - z0) < d0);
  double end = m != MODE_CONE ? (feed > 0 ? z1 : -z0) : out ? z0 + fabs(d0 - d1) / ratio : z1;
  bool ok = !running && worst < 0.02 && last < 0.03 && fabs(reach - end) < 0.06 && (!trick || tricked);
  printf("%-4s %s: too deep %.4f, last pass off %.4f, ends at %.3f (expected %.3f)\n", ok ? "ok" : "FAIL", name, worst, last, reach, end);
  return !ok;
}

// taper from a bar with the material in it: radius left at every 0.01 mm of Z
static int rough(bool ext, double ratio, double z0, double z1, double d0, double d1, int passes, long allowance, int pauses) {
  mode = MODE_CONE; auxForward = ext; coneRatio = ratio; dupr = 2000; opDuprSign = 1; opIndex = opSubIndex = 0; hold = false; running = true; turnPasses = passes; finishDu = allowance; steps = true;
  spindle = spindleOrigin = spindlePosAvg = 0;
  z.origin = x.origin = 0; z.rightStop = zs(z0); z.leftStop = zs(z1); z.pos = zs(z0 - 2); x.pos = xs(ext ? d0 + 4 : d0 - 4);
  long a = xs(d0), b = xs(d1); x.rightStop = min(a, b); x.leftStop = max(a, b);
  double depth = fabs(d0 - d1) / 2, fin = allowance / 10000.0, f = depth > 2 * fin ? fin : 0, ap = f > 0 && passes > 1 ? (depth - f) / (passes - 1) : depth / passes, sg = ext ? 1 : -1;
  auto want = [&](double q) { double d = d1 + sg * ratio * (q - z0); return ext ? min(d, d0) : max(d, d0); };
  std::vector<double> bar((size_t) ((z1 - z0) * 100) + 2, d0 / 2);
  double most = 0, deep = 0, prevZ = zmm(); long n = 0, heldAt = -1, held = 0; int lastOp = 0; std::vector<double> before = bar;
  while (running && n++ < 60000000) {
    if (heldAt < 0) { spindle++; spindlePosAvg = spindle - spindleOrigin; }
    if (heldAt >= 0 && n - heldAt > 3000) { hold = false; heldAt = -1; }
    if (opIndex != lastOp) { lastOp = opIndex; before = bar; held = 0; }
    modeTurn(&z, &x);
    if (pauses && opSubIndex == 2 && !hold && held < pauses && zmm() > z0 + (held + 1) * 0.7) { hold = true; heldAt = n; held++; }
    double r = dia() / 2, q = zmm();
    int i = (int) floor((q - z0) * 100 + 0.5);
    if (i >= 0 && i < (int) bar.size() && r * sg < bar[i] * sg) { most = max(most, (before[i] - r) * sg); bar[i] = r; }
    deep = max(deep, (want(q) / 2 - r) * sg * (q >= z0 - 0.005 && q <= z1 ? 1 : 0));
    prevZ = q;
  }
  double left = 0; int last = (int) bar.size() - 4;
  for (int i = 1; i < last; i++) left = max(left, fabs(bar[i] - want(z0 + i / 100.0) / 2));
  bool ok = !running && most < ap + 0.02 && deep < 0.012 && left < 0.025;
  printf("%-4s from a bar, %s, ratio %.4f, Z %.0f..%.0f, Ø %.2f > %.2f, %d passes, allowance %.2f%s: deepest %.3f (allowed %.3f), below the taper %.4f, left on it %.4f\n", ok ? "ok" : "FAIL", ext ? "outside" : "inside", ratio, z0, z1, d0, d1, passes, fin, pauses ? ", PAUSE" : "", most, ap, deep, left);
  finishDu = 1000; turnPasses = 4; steps = false;
  return !ok;
}

int main() {
  int bad = 0;
  for (int t = 0; t < 3; t++) {
    const char* w[3] = {"", ", PAUSE half way", ", feed change half way"};
    char n[96];
    auto go = [&](const char* s, bool ext, double r, double z0, double z1, double d0, double d1) { snprintf(n, sizeof(n), "%s%s", s, w[t]); bad += run(n, MODE_CONE, ext, r, z0, z1, d0, d1, 2000, t); };
    go("middle of a 1:10 taper, Z 10..30", true, 0.1, 10, 30, 30, 20);
    go("point, 1:10 from Ø 0", true, 0.1, 0, 30, 20, 0);
    go("chamfer 30 deg runs out", true, 2 * tan(30 * M_PI / 180), 0, 20, 30, 24);
    go("Morse 2 socket", false, 0.04995, 0, 40, 14, 17.78);
  }
  bad += run("plain TURN, a taper left in memory", MODE_TURN, true, 0.1, 0, 20, 30, 24, 2000, 0);
  bad += run("plain TURN away from the chuck", MODE_TURN, true, 0.1, 0, 20, 30, 24, -2000, 0);
  for (int ext = 0; ext < 2; ext++) for (int pauses = 0; pauses < 3; pauses += 2) for (long fin : {0L, 1000L, 2000L}) for (int n : {1, 2, 3, 6}) {
    auto t = [&](double ratio, double z0, double z1, double depth) { bad += rough(ext, ratio, z0, z1, ext ? 30 : 12, ext ? 30 - depth : 12 + depth, n, fin, pauses); };
    t(0.5, 0, 20, 8);                          // runs out at the bar before end Z
    t(0.04995, 12, 40, 6);                     // Morse, starts inside the bar, ends at end Z
    t(2, 5, 15, 5);                            // 45 degrees
    t(0.1, 0, 10, 0.15);                       // less than two allowances
  }
  puts(bad ? "TAPER FAILED" : "taper OK");
  return bad;
}
