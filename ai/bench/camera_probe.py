"""Finds out what the shelf camera can do from this PC, before anything is designed around it.

    pip install opencv-python
    python camera_probe.py            # camera 0
    python camera_probe.py --camera 1 --save probe

It asks the camera for 1920x1080 at 30 frames per second and reports what it really gives,
measures the frame rate, then tries each control the plan needs (pan, tilt, zoom, focus,
exposure) and says whether the camera accepted it and whether the value reads back. With
--save it also keeps a photo before and after each move, so a person can see whether the
picture changed. Nothing here needs the model.
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
import time


def spread(values: list[float]) -> dict[str, float]:
    """Smallest, middle and largest of the measured values."""
    if not values:
        return {"min": 0.0, "median": 0.0, "max": 0.0}
    ordered = sorted(values)
    return {"min": ordered[0], "median": ordered[len(ordered) // 2], "max": ordered[-1]}


def describe_control(name: str, before: float, accepted: bool, after: float, restored: bool) -> dict:
    """One line of the report for one control."""
    moved = accepted and after != before
    if not accepted:
        verdict = "not supported from the PC"
    elif moved:
        verdict = "works, and the value reads back (exact moves look possible)"
    else:
        verdict = "accepted but the value did not change (relative moves only, or ignored)"
    return {"control": name, "before": before, "accepted": accepted, "after": after, "restored": restored, "verdict": verdict}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--camera", type=int, default=0, help="camera number, 0 is the first")
    parser.add_argument("--save", default="", help="folder for before and after photos")
    args = parser.parse_args()

    try:
        import cv2
    except ImportError:
        print("OpenCV is missing. Install it with: pip install opencv-python")
        return 2

    backend = cv2.CAP_DSHOW if platform.system() == "Windows" else cv2.CAP_ANY
    camera = cv2.VideoCapture(args.camera, backend)
    if not camera.isOpened():
        print(f"Camera {args.camera} did not open. Is it plugged in, and is another app using it?")
        return 1

    def save(label: str) -> None:
        if not args.save:
            return
        import os

        os.makedirs(args.save, exist_ok=True)
        for _ in range(5):  # let the picture settle after a move
            camera.read()
        ok, frame = camera.read()
        if ok:
            cv2.imwrite(os.path.join(args.save, f"{label}.jpg"), frame)

    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 1920)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 1080)
    # Measured on the BCC950 (2026-12-11): without MJPG the camera gives 1080p at 5 frames per
    # second, and MJPG only takes effect when it is set after the resolution.
    camera.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
    camera.set(cv2.CAP_PROP_FPS, 30)
    report: dict = {
        "camera": args.camera,
        "system": platform.platform(),
        "opencv": cv2.__version__,
        "width": int(camera.get(cv2.CAP_PROP_FRAME_WIDTH)),
        "height": int(camera.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        "reportedFps": camera.get(cv2.CAP_PROP_FPS),
    }

    gaps: list[float] = []
    last = time.perf_counter()
    frames = 0
    for _ in range(90):
        ok, _frame = camera.read()
        now = time.perf_counter()
        if ok:
            frames += 1
            gaps.append(now - last)
        last = now
    usable = gaps[10:]  # the first frames include the camera starting up
    report["framesRead"] = frames
    report["measuredFps"] = round(len(usable) / sum(usable), 1) if usable and sum(usable) > 0 else 0.0
    report["frameGapMs"] = {k: round(v * 1000, 1) for k, v in spread(usable).items()}
    save("start")

    # name, OpenCV property, how far to nudge it
    controls = [
        ("pan", cv2.CAP_PROP_PAN, 10),
        ("tilt", cv2.CAP_PROP_TILT, 10),
        ("zoom", cv2.CAP_PROP_ZOOM, 20),
        ("focus", cv2.CAP_PROP_FOCUS, 20),
        ("exposure", cv2.CAP_PROP_EXPOSURE, 1),
    ]
    report["controls"] = []
    for name, prop, step in controls:
        before = camera.get(prop)
        accepted = bool(camera.set(prop, before + step))
        time.sleep(1.5)
        after = camera.get(prop)
        save(f"{name}-moved")
        restored = bool(camera.set(prop, before))
        time.sleep(1.5)
        report["controls"].append(describe_control(name, before, accepted, after, restored))

    report["autofocusOff"] = bool(camera.set(cv2.CAP_PROP_AUTOFOCUS, 0))
    report["autofocusReadsBack"] = camera.get(cv2.CAP_PROP_AUTOFOCUS)
    camera.set(cv2.CAP_PROP_AUTOFOCUS, 1)
    camera.release()

    print(json.dumps(report, indent=2))
    print("\nIn words:")
    print(f"- Picture: {report['width']}x{report['height']}, {report['measuredFps']} frames per second measured.")
    for line in report["controls"]:
        print(f"- {line['control']}: {line['verdict']}")
    print(f"- Autofocus can be turned off: {'yes' if report['autofocusOff'] else 'no'}")
    if args.save:
        print(f"- Photos saved in {args.save}: compare start.jpg with each *-moved.jpg to see whether the picture really changed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
