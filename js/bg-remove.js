/* Cuts the background out of a member's photo, in this browser. Nothing is sent
   anywhere. The model (about 5 MB) and its engine load the first time it's needed. */
(function () {
  "use strict";
  var DIR = "/vendor/bgremove/", SIZE = 320, session = null;
  function script(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = src; s.onload = ok;
      s.onerror = function () { no(new Error("Couldn't load " + src)); };
      document.head.appendChild(s);
    });
  }
  function ready() {
    if (!session) {
      session = script(DIR + "ort.wasm.min.js").then(function () {
        window.ort.env.wasm.numThreads = 1;
        window.ort.env.wasm.wasmPaths = DIR;
        return window.ort.InferenceSession.create(DIR + "u2netp.onnx");
      });
      session.catch(function () { session = null; }); // so the next try starts again
    }
    return session;
  }
  // canvas in, canvas out (same size, see-through background)
  window.removeBackground = function (src) {
    return ready().then(function (s) {
      var c = document.createElement("canvas"); c.width = c.height = SIZE;
      var x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(src, 0, 0, SIZE, SIZE);
      var d = x.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, max = 1, i;
      for (i = 0; i < n * 4; i++) if (i % 4 !== 3 && d[i] > max) max = d[i];
      var t = new Float32Array(n * 3), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
      for (i = 0; i < n; i++) for (var k = 0; k < 3; k++) t[k * n + i] = (d[i * 4 + k] / max - mean[k]) / std[k];
      var feed = {}; feed[s.inputNames[0]] = new window.ort.Tensor("float32", t, [1, 3, SIZE, SIZE]);
      return s.run(feed).then(function (out) {
        var y = out[s.outputNames[0]].data, lo = Infinity, hi = -Infinity, kept = 0;
        for (i = 0; i < n; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; }
        var m = x.createImageData(SIZE, SIZE);
        for (i = 0; i < n; i++) {
          // Trim the faint haze around the person, keep soft edges for hair.
          var a = Math.min(1, Math.max(0, ((y[i] - lo) / (hi - lo || 1) - 0.1) / 0.8));
          m.data[i * 4 + 3] = Math.round(a * 255); if (a > 0.5) kept++;
        }
        if (kept < n * 0.05) throw new Error("Nobody found in the photo");
        x.putImageData(m, 0, 0);
        var r = document.createElement("canvas"); r.width = src.width; r.height = src.height;
        var rx = r.getContext("2d");
        rx.imageSmoothingQuality = "high";
        rx.drawImage(c, 0, 0, r.width, r.height);
        rx.globalCompositeOperation = "source-in";
        rx.drawImage(src, 0, 0);
        return r;
      });
    });
  };
})();
