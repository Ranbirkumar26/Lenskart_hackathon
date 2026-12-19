# Offline printed label reader

This module proposes a code for staff to inspect when a barcode cannot be decoded. Use one horizontal line of dark, separated uppercase letters and numbers on a light background. Crop tightly enough to exclude the barcode, graphics and other text. Supported punctuation includes the hyphen, underscore, plus and full stop. A draft must be confirmed by a person before the station compares the label to the order.

## Training data and scope

The script generates fresh synthetic stock codes in memory. No customer, employee, clinical or proprietary order data is used. The generated format is three letters, a hyphen, one letter and three digits, one separator and three letters. The classifier works character by character and does not look up the expected SKU. New lengths and layouts can behave differently.

Pillow renders the labels in regular and bold weights of DejaVu Sans, DejaVu Sans Mono, Liberation Sans, Liberation Mono, Noto Sans and Noto Sans Mono from the local system. Evaluation includes a separate Open Sans family unseen during fitting. Fonts are not redistributed here. The generator varies size, spacing, rotation up to 1.2 degrees, blur, ink, paper brightness, noise and illumination gradients. Sources are listed in `train.py`. No external dataset download or cloud service is required.

The browser and training pipeline share a grayscale thresholding and character segmentation implementation. A 12 by 16 ink coverage map plus three shape and position features feed a learned 80-unit ReLU layer and a 40-way classifier. The browser loads a JSON export of the trained weights. It returns the lowest per-character softmax score. This value is uncalibrated. A high score can still be wrong, particularly for similar shapes such as O and 0. Touching characters, reflections, rotated labels and multiple lines can cause incomplete or incorrect drafts.

## Reproduce

Use Python 3.12, NumPy 2.3.5, Pillow 13.0.0, scikit-learn 1.8.0 and Node 20 or newer. Install the TrueType fonts listed in the script at the indicated paths. Set `OCR_FONT_DIR` to override the default system font root. Tesseract CLI with English language data is optional for the reference comparison.

From the repository root run the following commands.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python ocr/train.py
node --test tests/ocr.test.js
```

Training replaces `ocr/weights.json` and `ocr/metrics.json`. Update the journey service worker cache version when deploying changed weights. System font versions and numerical libraries can affect the results.

## Reading the test report

In `metrics.json`, `exact` counts complete exact matches on fresh codes. Null predictions and segmentation failures count as misses. `offered` counts predictions at or above the 0.75 draft threshold and `offered_exact` counts correct drafts in that subset. The optional Tesseract comparison uses the installed English CLI with single-line mode and a character whitelist. It differs from the app's default Tesseract.js settings.

All measurements use synthetic images. For a real pilot, separately collect permissioned, anonymized crops from actual printers and cameras. Hold out entire devices and locations for independent evaluation, and measure both exact matches and wrong drafts shown to staff.

### Included checkpoint

The shipped model is 175,497 bytes. The training program rendered 1,800 labels and accepted 1,782 with the expected number of character regions. It provided 21,384 character examples to the fitting procedure, which includes internal early stopping. Test labels were generated separately and excluded duplicates of training strings.

| Synthetic test set | Exact whole codes | Tesseract CLI 5.5.0 | Exact among drafts scoring at least 0.75 |
| --- | ---: | ---: | ---: |
| New codes in training fonts | 108/120 | 102/120 | 87/87 |
| New codes in held-out fonts | 98/120 | 108/120 | 85/92 |
| Combined | 206/240 | 210/240 | 172/179 |

At this threshold 61 of 240 inputs would use the fallback. Seven incorrect drafts cleared the threshold. The stronger standalone Tesseract result on unseen fonts and observed O versus 0 errors are reasons to keep confirmation mandatory. The standalone benchmark compares each recognizer separately.

With the local development server running on port 3000 and Python Playwright and Chromium installed, run `python tests/ocr_browser.py` to test the shipped model with three rendered labels and a blank control after disconnecting the browser from the network.


## Combined browser benchmark

Run `python tests/ocr_pipeline.py` with the web server running and the training dependencies installed. In offline Chromium, the printed-label path used 179 drafts from the trained reader (172 exact) and 61 from Tesseract.js (47 exact). In total 219 of 240 synthetic codes were exact (91.25%). This includes 110 of 120 in familiar fonts and 109 of 120 in held-out fonts. The input is a cropped synthetic single-line image after barcode failure. The benchmark excludes camera capture, the barcode stage and manual corrections. It does not establish accuracy on real factory photos.
