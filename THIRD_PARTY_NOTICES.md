# Third-party notices

## MediaPipe Tasks Vision

- Package: `@mediapipe/tasks-vision`, version `1.2.3`
- Copyright: The MediaPipe Authors
- License: Apache License 2.0 (`vendor/mediapipe/LICENSE`)
- Source: https://github.com/google-ai-edge/mediapipe
- Package: https://www.npmjs.com/package/@mediapipe/tasks-vision
- Vendored files: `vision_bundle.mjs`, `wasm/*`
- Modification (2026-11-27): The metrics logger's `flush()` in the vendored `vision_bundle.mjs` is replaced with a queue clear and success callback. This prevents SDK usage metrics from being transmitted. Inference and WASM files are unchanged. `scripts/disable-sdk-metrics.mjs` reproduces this change for the pinned version and fails if the expected code structure differs. The upstream npm package in `node_modules` remains unmodified.

## MediaPipe Selfie Segmenter

- Model: `image_segmenter/selfie_segmenter/float16/1`
- Provider: Google / MediaPipe
- Source: https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite
- Documentation: https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter
- Model card: https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Selfie%20Segmentation.pdf
- Project license: Apache License 2.0. Preserve the supplied license and source notices when redistributing.

## Development tools

`@playwright/test` is used only for local automated QA; its runtime is not loaded by the camera app. npm dependency licenses are retained in `node_modules` when installed. A Google test photograph may be downloaded to `.qa/person.jpg` for private validation; it is excluded from Git and is not an application asset.

UI icons and the synthetic demo are original code in this project. No official anime images or logos are included.
