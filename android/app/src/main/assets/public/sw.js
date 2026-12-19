/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "22205ce3fbebd3e7e6c429f0032e1829"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8cd0f2cb76adb310b4945cb782975afc"
  }, {
    "url": "pwa-192x192.png",
    "revision": "3f2a78318101597f37afbf4617967dd3"
  }, {
    "url": "index.html",
    "revision": "ab2c15c99db9673c9c1c7a0bd51a03d8"
  }, {
    "url": "icon.svg",
    "revision": "8e28010387069da24fd094672488bc0c"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "d9437ab476d3e6cbb8e8f6f6cfe3f850"
  }, {
    "url": "models/tiny_face_detector_model.bin",
    "revision": "2e48b20953b0c59df47459d0319843a0"
  }, {
    "url": "models/tiny_face_detector_model-weights_manifest.json",
    "revision": "862f9faaeb421d87a569666df52b84d2"
  }, {
    "url": "models/face_recognition_model.bin",
    "revision": "b3de953de785a39831af6c0cbff5e4f9"
  }, {
    "url": "models/face_recognition_model-weights_manifest.json",
    "revision": "1b056fd5dd4ddc1b83edc726a32c973e"
  }, {
    "url": "models/face_landmark_68_model.bin",
    "revision": "124304f06e07fcf928290ff776e96141"
  }, {
    "url": "models/face_landmark_68_model-weights_manifest.json",
    "revision": "5d083f3f330b61925025ec8d81361db7"
  }, {
    "url": "assets/user-minus-DDy6UX6V.js",
    "revision": null
  }, {
    "url": "assets/undo-2-DEBo25yE.js",
    "revision": null
  }, {
    "url": "assets/share-2-MJ3UC058.js",
    "revision": null
  }, {
    "url": "assets/save-6LqR_i83.js",
    "revision": null
  }, {
    "url": "assets/refresh-cw-DsnPEzpl.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BCmAlDOR.js",
    "revision": null
  }, {
    "url": "assets/pen-line-CXCpfKCn.js",
    "revision": null
  }, {
    "url": "assets/pdfGradesParser-Yfwi4OFe.js",
    "revision": null
  }, {
    "url": "assets/index.es-b4Tqco6K.js",
    "revision": null
  }, {
    "url": "assets/index-DVpOQSE5.js",
    "revision": null
  }, {
    "url": "assets/index-CfeY6mrJ.css",
    "revision": null
  }, {
    "url": "assets/html2canvas-NQYs10Rf.js",
    "revision": null
  }, {
    "url": "assets/file-text-DCAnOcFL.js",
    "revision": null
  }, {
    "url": "assets/cloud-upload-B0ybcl_P.js",
    "revision": null
  }, {
    "url": "assets/chevron-right-BeFLezeZ.js",
    "revision": null
  }, {
    "url": "assets/barcodePdfExport-DAGCHPM1.js",
    "revision": null
  }, {
    "url": "assets/arrow-up-right-D8gGVMcf.js",
    "revision": null
  }, {
    "url": "assets/StudentsBarcodeView-ctcF1MnR.js",
    "revision": null
  }, {
    "url": "assets/SettingsView-BM19Ta2Z.js",
    "revision": null
  }, {
    "url": "assets/SecretActivityLogView-ytM61kOt.js",
    "revision": null
  }, {
    "url": "assets/ScannerAttendanceView-CFJaSY6V.js",
    "revision": null
  }, {
    "url": "assets/ResultsAnalysisView-D34PYzpF.js",
    "revision": null
  }, {
    "url": "assets/NotificationsView-DtxVzvnH.js",
    "revision": null
  }, {
    "url": "assets/GradesView-C5awiKjc.js",
    "revision": null
  }, {
    "url": "assets/FingerprintAttendanceView-BwfAbbhE.js",
    "revision": null
  }, {
    "url": "assets/FaceAttendanceView-_FZV0WK6.js",
    "revision": null
  }, {
    "url": "assets/CameraBarcodeScanner-DmCJ5gMp.js",
    "revision": null
  }, {
    "url": "assets/AwlyaaPortalView-CwUdxrF0.js",
    "revision": null
  }, {
    "url": "assets/App-BXBQZuWX.js",
    "revision": null
  }, {
    "url": "assets/AcademicYearsView-BewM6DmJ.js",
    "revision": null
  }, {
    "url": "assets/aistudio/Eleve.xls__3__536f7b47.html",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "d9437ab476d3e6cbb8e8f6f6cfe3f850"
  }, {
    "url": "icon.svg",
    "revision": "8e28010387069da24fd094672488bc0c"
  }, {
    "url": "pwa-192x192.png",
    "revision": "3f2a78318101597f37afbf4617967dd3"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8cd0f2cb76adb310b4945cb782975afc"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "22205ce3fbebd3e7e6c429f0032e1829"
  }, {
    "url": "manifest.webmanifest",
    "revision": "0abe802dd789acc5c51fde51cc81c8f0"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/\/models\/.*/i, new workbox.CacheFirst({
    "cacheName": "face-models-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 20,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
