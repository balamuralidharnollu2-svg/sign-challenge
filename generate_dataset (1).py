# generate_dataset.py — v3.0
# Captures MediaPipe landmarks from webcam and saves to CSV for training.
# Supports ASL and ISL modes. Includes data augmentation for better accuracy.
# Usage:  python generate_dataset.py --mode ISL --samples 200
# ─────────────────────────────────────────────────────────────────────────────

import cv2
import mediapipe as mp
import numpy as np
import csv
import os
import argparse
import time
import random
import math
from pathlib import Path

# ── Args ──────────────────────────────────────────────────────────────────────
parser = argparse.ArgumentParser(description='Sign Language Dataset Generator')
parser.add_argument('--mode',    default='ASL', choices=['ASL','ISL'],
                    help='Sign language mode (default: ASL)')
parser.add_argument('--samples', type=int, default=150,
                    help='Samples per letter (default: 150)')
parser.add_argument('--output',  default='dataset.csv',
                    help='Output CSV file (default: dataset.csv)')
parser.add_argument('--augment', type=int, default=3,
                    help='Augmentation factor per sample (default: 3)')
parser.add_argument('--countdown', type=int, default=3,
                    help='Countdown seconds before capture (default: 3)')
args = parser.parse_args()

# ── Label sets ────────────────────────────────────────────────────────────────
ASL_LETTERS = list('ABCDEFGHIKLMNOPQRSTUVWXY')  # no J/Z (motion)
ISL_LETTERS = list('ABCDEFGHIJKLMNOPQRSTUVWXYZ')  # ISL has static J and Z

LETTERS = ISL_LETTERS if args.mode == 'ISL' else ASL_LETTERS

print(f"Mode: {args.mode}  |  Letters: {len(LETTERS)}  |  Samples/letter: {args.samples}")
print(f"Augmentation: ×{args.augment}  |  Output: {args.output}")

# ── MediaPipe setup ───────────────────────────────────────────────────────────
mp_hands   = mp.solutions.hands
mp_drawing = mp.solutions.drawing_utils

hands = mp_hands.Hands(
    static_image_mode      = False,
    max_num_hands          = 1,
    min_detection_confidence = 0.7,
    min_tracking_confidence  = 0.6
)

# ── Feature extraction ────────────────────────────────────────────────────────
def normalize_landmarks(landmarks):
    """Translate to wrist origin, scale by wrist-to-mid-MCP distance."""
    lm   = landmarks.landmark
    wrist = lm[0]
    ref   = lm[9]
    scale = math.sqrt((ref.x-wrist.x)**2 + (ref.y-wrist.y)**2 + (ref.z-wrist.z)**2) or 1
    feat  = []
    for p in lm:
        feat += [(p.x-wrist.x)/scale, (p.y-wrist.y)/scale, (p.z-wrist.z)/scale]
    return feat  # 63 values

def compute_angle_features(landmarks):
    """5 bend angles — one per finger."""
    lm = landmarks.landmark
    fingers = [(4,3,2),(8,7,6),(12,11,10),(16,15,14),(20,19,18)]
    angles  = []
    for tip, pip, mcp in fingers:
        a, b, c = lm[tip], lm[pip], lm[mcp]
        v1 = np.array([a.x-b.x, a.y-b.y])
        v2 = np.array([c.x-b.x, c.y-b.y])
        cos_a = np.dot(v1,v2) / (np.linalg.norm(v1)*np.linalg.norm(v2) + 1e-8)
        angles.append(float(np.arccos(np.clip(cos_a,-1,1)) / math.pi))
    return angles  # 5 values

def extract_features(landmarks):
    return normalize_landmarks(landmarks) + compute_angle_features(landmarks)  # 68 values

# ── Augmentation ──────────────────────────────────────────────────────────────
def augment_features(feat, n=3):
    """Returns n augmented copies of feature vector with small perturbations."""
    copies = []
    base   = np.array(feat, dtype=np.float32)
    for _ in range(n):
        noise = np.random.normal(0, 0.012, base.shape).astype(np.float32)
        scale = random.uniform(0.92, 1.08)
        aug   = base * scale + noise
        copies.append(aug.tolist())
    return copies

# ── CSV writer ────────────────────────────────────────────────────────────────
output_path = Path(args.output)
file_exists = output_path.exists()

csvfile = open(args.output, 'a', newline='')
writer  = csv.writer(csvfile)
if not file_exists:
    header = [f'f{i}' for i in range(68)] + ['label']
    writer.writerow(header)

# ── Camera ────────────────────────────────────────────────────────────────────
cap = cv2.VideoCapture(0)
if not cap.isOpened():
    print("ERROR: Cannot open webcam."); exit(1)

cap.set(cv2.CAP_PROP_FRAME_WIDTH,  640)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

total_written = 0

# ── Main loop ─────────────────────────────────────────────────────────────────
for letter_idx, letter in enumerate(LETTERS):
    print(f"\n[{letter_idx+1}/{len(LETTERS)}] Letter: {letter}  ({args.mode})")
    print(f"  Position your hand for '{letter}' and press SPACE to start.")

    # Wait for user ready
    while True:
        ret, frame = cap.read()
        if not ret: break
        frame = cv2.flip(frame, 1)
        cv2.putText(frame, f"[{args.mode}] Ready for: {letter}", (20,40),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0,200,255), 3)
        cv2.putText(frame, "Press SPACE to start  |  Q to quit", (20,80),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (200,200,200), 1)
        cv2.imshow('Dataset Generator', frame)
        k = cv2.waitKey(1) & 0xFF
        if k == ord(' '): break
        if k == ord('q'): cap.release(); csvfile.close(); cv2.destroyAllWindows(); exit(0)

    # Countdown
    for cd in range(args.countdown, 0, -1):
        ret, frame = cap.read()
        if not ret: break
        frame = cv2.flip(frame, 1)
        cv2.putText(frame, str(cd), (300, 260),
                    cv2.FONT_HERSHEY_SIMPLEX, 5, (0,255,100), 8)
        cv2.imshow('Dataset Generator', frame)
        cv2.waitKey(1000)

    # Capture samples
    count      = 0
    start_time = time.time()

    while count < args.samples:
        ret, frame = cap.read()
        if not ret: break
        frame = cv2.flip(frame, 1)
        rgb   = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        res   = hands.process(rgb)

        if res.multi_hand_landmarks:
            lm = res.multi_hand_landmarks[0]
            mp_drawing.draw_landmarks(frame, lm, mp_hands.HAND_CONNECTIONS)

            feat = extract_features(lm)
            writer.writerow(feat + [letter])

            # Augmented copies
            for aug in augment_features(feat, args.augment):
                writer.writerow(aug + [letter])

            count += 1
            total_written += (1 + args.augment)

        # Progress bar
        pct  = count / args.samples
        bw   = 300
        bh   = 20
        bx, by = 20, 420
        cv2.rectangle(frame, (bx,by), (bx+bw,by+bh), (60,60,60), -1)
        cv2.rectangle(frame, (bx,by), (bx+int(bw*pct),by+bh), (0,220,80), -1)
        cv2.putText(frame, f"{letter}: {count}/{args.samples}", (bx, by-8),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255,255,255), 1)
        cv2.putText(frame, f"Total rows: {total_written}", (20, 460),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (180,180,180), 1)
        cv2.putText(frame, f"Mode: {args.mode}", (500, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7,
                    (0,140,255) if args.mode=='ISL' else (255,120,0), 2)
        cv2.imshow('Dataset Generator', frame)

        if cv2.waitKey(1) & 0xFF == ord('q'):
            cap.release(); csvfile.close(); cv2.destroyAllWindows(); exit(0)

    print(f"  ✓ {count} samples × {1+args.augment} = {count*(1+args.augment)} rows saved.")

cap.release()
csvfile.close()
cv2.destroyAllWindows()

print(f"\n✅ Done!  Total rows written: {total_written}")
print(f"   Output: {args.output}")
print(f"\n💡 Next steps:")
print(f"   1. python train_model.py --data {args.output} --mode {args.mode}")
print(f"   2. Copy model_asl.json to your project root.")