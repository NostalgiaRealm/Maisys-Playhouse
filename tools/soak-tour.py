#!/usr/bin/env python3
# Usage: python3 tools/soak-tour.py <hours> <out.json> [seed]   then: node tools/run-headless.mjs --quiet --fresh x --seconds <hours*3600> --script <out.json> --stats 3600
# Generates a long scripted tour for tools/run-headless.mjs --script: every activity in turn, random play
# inside it, back to the Foyer with the House button; the level changes after each round of seven.
import json, random, sys
hours = float(sys.argv[1]); out = sys.argv[2]
random.seed(int(sys.argv[3]) if len(sys.argv) > 3 else 5)
ACT = [(225,160),(415,160),(225,245),(320,245),(415,245),(225,330),(415,330)]   # GIN WIN HID MES TRA DRA OUT
LV = [163, 247, 332]
ev = []
def click(t, x, y):
    ev.extend([{'t': t-60, 'type': 'move', 'x': x, 'y': y}, {'t': t, 'type': 'down', 'x': x, 'y': y, 'button': 0}, {'t': t+90, 'type': 'up', 'x': x, 'y': y, 'button': 0}])
def drag(t, x, y, x2, y2):
    ev.extend([{'t': t-60, 'type': 'move', 'x': x, 'y': y}, {'t': t, 'type': 'down', 'x': x, 'y': y, 'button': 0}])
    for k in range(1, 9): ev.append({'t': t+k*40, 'type': 'move', 'x': x+(x2-x)*k//8, 'y': y+(y2-y)*k//8})
    ev.append({'t': t+400, 'type': 'up', 'x': x2, 'y': y2, 'button': 0})
def pt():
    while True:
        x, y = random.randint(10, 630), random.randint(10, 470)
        if y > 105 or 110 < x < 530: return x, y
t = 22000; click(t, 320, 330); t += 12000          # house door -> Foyer
end = hours * 3600 * 1000
rnd = 0
while t < end:
    click(t, 592, 45); t += 12000; click(t, 383, LV[rnd % 3]); t += 12000   # Panda -> level
    for a in ACT:
        click(t, 45, 45); t += 7000; click(t, *a); t += 8000                 # Easel -> activity
        stop = t + random.randint(100, 180) * 1000
        while t < stop:
            x, y = pt()
            if random.random() < 0.3: drag(t, x, y, *pt())
            else: click(t, x, y)
            t += 1500
        click(t, 45, 45); t += 12000                                         # House -> Foyer
    rnd += 1
json.dump(sorted(ev, key=lambda e: e['t']), open(out, 'w'))
print(len(ev), 'events,', round(t/1000), 's')
