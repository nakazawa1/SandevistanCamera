// classic workerで起動し、SDKが同梱WASMをimportScriptsで読めるようにする。
let segmenter, labels, copyPersonMask;
self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      const common = await import('./segmentation-common.js');
      copyPersonMask = common.copyPersonMask;
      const { createSegmenter } = common;
      segmenter = await createSegmenter(true); labels = segmenter.getLabels();
      self.postMessage({ type: 'ready', labels });
    } catch (error) { self.postMessage({ type: 'error', message: error.message }); }
  } else if (data.type === 'frame') {
    try {
      if (!segmenter) throw new Error('認識エンジンが未初期化です。');
      const start = performance.now();
      // callback内でコピーし、SDK所有のマスクを外へ持ち出さない。
      segmenter.segmentForVideo(data.bitmap, data.time, result => {
        const mask = copyPersonMask(result, labels);
        self.postMessage({ type: 'mask', id: data.id, time: data.time, ms: performance.now() - start, ...mask }, [mask.alpha.buffer]);
      });
    } catch (error) { self.postMessage({ type: 'frame-error', id: data.id, message: error.message }); }
    finally { data.bitmap?.close(); }
  }
};
