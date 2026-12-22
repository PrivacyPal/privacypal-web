#!/usr/bin/env python3
"""The two lane photos for the shared chrome: Protect Your Business and Protect Your Family.

The Product menu, the mobile menu and the footer (all injected by
assets/v3.js) show PrivacyPal's two sides, Protect Your Business and Protect Your Family, each under
one wide photo band. Both bands come from photos already on the homepage, cut
wide and given the shared homepage grade:

  lane-business   the young professional at the sunny window desk
                  (the "life-business" slot: Mizuno K on Pexels, photo 12911762)
  lane-consumer   the mother and daughter doing homework
                  (the "families" slot: study-together.jpg, a stand-in)

Writes 800x288 WebP and progressive JPEG (2x for the 400x144 band) into
assets/lanes/. The photos, their clean-up and their grades live in
home_common.py, so a slot that gets a final photo updates here too.

Usage (from the repo root):
  python3 scripts/home/home_lanes.py                    both lanes
  python3 scripts/home/home_lanes.py --out /some/dir    preview elsewhere
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from home_common import GRADES, REPO, fit, grade, prepare, save  # noqa: E402

SIZE = (800, 288)

# lane: (pipeline slot, crop box in the prepared photo's pixels)
LANES = {
    # prepare() mirrors life-business (1600x2400): she sits right of centre,
    # facing the label side; the band runs from her hair to her shoulders.
    "lane-business": ("life-business", (300, 730, 1600, 1198)),
    # study-together (1400x789): both faces, the girl left and her mother right.
    "lane-consumer": ("families", (60, 110, 1400, 592)),
}


def main(argv=None):
    import argparse

    p = argparse.ArgumentParser(description="Build the Protect Your Business and Protect Your Family lane photos.")
    p.add_argument("--root", default=REPO)
    p.add_argument("--out", default=None, help="output folder (default: <root>/assets/lanes)")
    a = p.parse_args(argv)
    root = os.path.abspath(a.root)
    out = os.path.abspath(a.out) if a.out else os.path.join(root, "assets", "lanes")
    for name, (slot, box) in LANES.items():
        img = prepare(slot, root)
        save(grade(fit(img, box, SIZE), **GRADES[slot]), out, name, q_webp=72)


if __name__ == "__main__":
    main()
